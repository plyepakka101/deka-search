import { LawSection, UserNote, BackupData, AppSettings, LawBook, ExportOptions, MemorizationDeck, MemorizationItem, MemorizationStats } from '../types';
import { parseLaws } from './lawParser';
import { thaiToArabic } from '../utils/textUtils';
import { sortSectionsAscending, compareSectionNumbers } from '@/utils/sectionSort';

// -----------------------------------------------------------------------------
// ข้อมูลกฎหมาย: โหลด/แคช "รายเล่ม"
//  - รายชื่อเล่ม (meta, ไม่มีเนื้อหา) โหลดเร็วและแคชไว้ใน IndexedDB
//  - เนื้อหาแต่ละเล่มโหลดเมื่อผู้ใช้เลือกเล่มนั้น (หรือเมื่อมีหน้าที่ต้องใช้ทุกเล่ม เช่น ท่องจำ)
//  - แคชแต่ละเล่มแยกคีย์ใน IndexedDB (เก็บผลที่แยกมาตราแล้ว) และเทียบเวอร์ชันด้วย updatedAt
//    จึงอัปเดตเฉพาะเล่มที่เปลี่ยน
//  - เปิดจากแคชทันที แล้วตรวจกับเซิร์ฟเวอร์เบื้องหลัง
// -----------------------------------------------------------------------------
let cachedBooks: LawBook[] = []; // meta เท่านั้น (ไม่มี content)
const loadedBooks = new Map<string, LawSection[]>(); // bookId -> มาตราที่แยกแล้ว
const loadedVersions = new Map<string, string>(); // bookId -> เวอร์ชัน (updatedAt) ที่โหลดอยู่
const bookCounts = new Map<string, number>(); // bookId -> จำนวนมาตรา (รู้เมื่อเคยโหลดเล่มนั้น)
const loadingBooks = new Map<string, Promise<void>>();
const failedBooks = new Set<string>(); // เล่มที่โหลดไม่สำเร็จ (เช่น ออฟไลน์และยังไม่เคยดาวน์โหลด)
let initPromise: Promise<void> | null = null;
let isRevalidating = false;
let lawsEpoch = 0; // เพิ่มค่าเมื่อข้อมูลเล่มเปลี่ยน เพื่อล้างผล memo ของ getLaws

const IDB_NAME = 'thai_law_mate_cache';
const IDB_STORE = 'laws_store';
const IDB_META_KEY = 'meta_v1';
const IDB_COUNTS_KEY = 'counts_v1';
const IDB_BOOK_PREFIX = 'book_v1:';

interface CachedBookEntry { version: string; laws: LawSection[] }

const bookVersion = (b: { updatedAt?: string | Date; lastUpdated?: string | null }): string =>
  String(b.updatedAt ?? b.lastUpdated ?? '');

// ---------- IndexedDB (เปิดการเชื่อมต่อครั้งเดียว) ----------
let dbPromise: Promise<IDBDatabase | null> | null = null;
function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(IDB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(keys: string[]): Promise<void> {
  const db = await openDb();
  if (!db || keys.length === 0) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      keys.forEach(k => store.delete(k));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ---------- สถานะในหน่วยความจำ ----------
const emitUpdated = () => {
  lawsEpoch++;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('laws-data-updated'));
  }
};

function persistCounts() {
  void idbPut(IDB_COUNTS_KEY, Object.fromEntries(bookCounts));
}

function setBookLaws(id: string, version: string, laws: LawSection[]) {
  loadedBooks.set(id, laws);
  loadedVersions.set(id, version);
  bookCounts.set(id, laws.length);
  persistCounts();
}

export const clearLawsCache = async (): Promise<void> => {
  cachedBooks = [];
  loadedBooks.clear();
  loadedVersions.clear();
  bookCounts.clear();
  loadingBooks.clear();
  initPromise = null;
  lawsEpoch++;
  await idbClearAll();
  // แจ้งแท็บอื่นให้ตรวจข้อมูลใหม่
  try {
    const channel = new BroadcastChannel('thai_law_mate_sync');
    channel.postMessage('reload_laws');
    channel.close();
  } catch {}
};

// ---------- ดึงข้อมูลจากเซิร์ฟเวอร์ ----------
async function fetchMeta(): Promise<LawBook[] | null> {
  try {
    const res = await fetch(`/api/laws/books?_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const books: LawBook[] = await res.json();
    if (!Array.isArray(books)) return null;
    cachedBooks = books;
    void idbPut(IDB_META_KEY, books);
    return books;
  } catch {
    return null;
  }
}

async function fetchAndStoreBook(id: string, version: string): Promise<boolean> {
  try {
    // ใส่ v=เวอร์ชัน → URL เปลี่ยนเมื่อเนื้อหาเปลี่ยน เบราว์เซอร์/CDN แคชได้ยาว
    const res = await fetch(`/api/laws/books/${encodeURIComponent(id)}?v=${encodeURIComponent(version)}`);
    if (!res.ok) { failedBooks.add(id); return false; }
    const book = await res.json();
    const laws = parseLaws(book.content || '', book.id, book.name);
    const v = bookVersion(book) || version;
    setBookLaws(id, v, laws);
    failedBooks.delete(id);
    await idbPut(IDB_BOOK_PREFIX + id, { version: v, laws } satisfies CachedBookEntry);
    return true;
  } catch (err) {
    failedBooks.add(id);
    if (typeof navigator === 'undefined' || navigator.onLine !== false) console.error('Failed to fetch law book', id, err);
    return false;
  }
}

/** โหลดเนื้อหาเฉพาะเล่มที่ระบุ (ใช้แคชก่อน ถ้าเวอร์ชันตรงกับเซิร์ฟเวอร์) */
export const ensureBookLoaded = (id: string, force = false): Promise<void> => {
  const meta = cachedBooks.find(b => b.id === id);
  const wanted = meta ? bookVersion(meta) : '';
  if (!force && loadedBooks.has(id) && (!wanted || loadedVersions.get(id) === wanted)) {
    return Promise.resolve();
  }
  const existing = loadingBooks.get(id);
  if (existing) return existing;

  const task = (async () => {
    if (!force && !loadedBooks.has(id)) {
      const entry = await idbGet<CachedBookEntry>(IDB_BOOK_PREFIX + id);
      if (entry && Array.isArray(entry.laws) && (!wanted || entry.version === wanted)) {
        setBookLaws(id, entry.version, entry.laws);
        emitUpdated();
        return;
      }
    }
    if (await fetchAndStoreBook(id, wanted)) emitUpdated();
    else if (!loadedBooks.has(id)) emitUpdated(); // แจ้งหน้าจอว่าโหลดไม่สำเร็จ (จะได้เลิกหมุน)
  })().finally(() => {
    loadingBooks.delete(id);
  });
  loadingBooks.set(id, task);
  return task;
};

/** โหลดทุกเล่ม (สำหรับหน้าที่ต้องรู้จักทุกมาตรา เช่น ท่องจำ / บุ๊กมาร์ก) */
export const ensureAllBooksLoaded = async (): Promise<void> => {
  await Promise.all(cachedBooks.map(b => ensureBookLoaded(b.id)));
};

export const isBookLoaded = (id: string): boolean => loadedBooks.has(id);

/** เล่มนี้โหลดไม่สำเร็จ (ไม่มีแคชและติดต่อเซิร์ฟเวอร์ไม่ได้) */
export const didBookLoadFail = (id: string): boolean => failedBooks.has(id) && !loadedBooks.has(id);

/** ลองโหลดเล่มใหม่ (หลังกลับมาออนไลน์) */
export const retryBook = (id: string): Promise<void> => {
  failedBooks.delete(id);
  return ensureBookLoaded(id, true);
};

export interface OfflineStatus { total: number; cached: number; sections: number }

/** จำนวนเล่มที่ดาวน์โหลดเก็บไว้ในเครื่องแล้ว (ใช้ได้ตอนออฟไลน์) */
export const getOfflineStatus = (): OfflineStatus => {
  let cached = 0;
  let sections = 0;
  for (const b of cachedBooks) {
    const n = bookCounts.get(b.id);
    if (n !== undefined && !failedBooks.has(b.id)) { cached++; sections += n; }
  }
  return { total: cachedBooks.length, cached, sections };
};

/**
 * ดาวน์โหลดทุกเล่มเก็บไว้ในเครื่อง (ใช้ออฟไลน์) — เล่มที่เก็บไว้แล้วและเวอร์ชันตรงกับเซิร์ฟเวอร์จะไม่โหลดซ้ำ
 * คืนจำนวนเล่มที่ล้มเหลว
 */
export const downloadAllBooks = async (
  onProgress?: (done: number, total: number) => void
): Promise<{ failed: number; total: number }> => {
  const meta = await fetchMeta();
  const books = meta ?? cachedBooks;
  const total = books.length;
  let done = 0;
  let failed = 0;
  onProgress?.(0, total);
  const queue = [...books];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      failedBooks.delete(b.id);
      await ensureBookLoaded(b.id);
      if (!loadedBooks.has(b.id)) failed++;
      done++;
      onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, total) }, worker));
  emitUpdated();
  return { failed, total };
};

/** ขอให้เบราว์เซอร์เก็บข้อมูลถาวร (ลดโอกาสโดนลบอัตโนมัติ โดยเฉพาะ iPad/iPhone) */
export const requestPersistentStorage = async (): Promise<boolean> => {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
};

/** จำนวนมาตราของเล่ม (undefined = ยังไม่เคยโหลดเล่มนี้) */
export const getBookSectionCount = (id: string): number | undefined => bookCounts.get(id);

/** ตรวจกับเซิร์ฟเวอร์เบื้องหลัง: อัปเดตเฉพาะเล่มที่ถูกแก้ไข และลบเล่มที่ไม่มีแล้ว */
async function checkServerUpdates(onUpdate?: () => void): Promise<void> {
  if (isRevalidating || typeof window === 'undefined') return;
  isRevalidating = true;
  try {
    const serverBooks = await fetchMeta();
    if (!serverBooks) return;

    const serverIds = new Set(serverBooks.map(b => b.id));
    const staleKeys: string[] = [];
    for (const id of Array.from(loadedBooks.keys())) {
      if (!serverIds.has(id)) {
        loadedBooks.delete(id);
        loadedVersions.delete(id);
        bookCounts.delete(id);
        staleKeys.push(IDB_BOOK_PREFIX + id);
      }
    }
    if (staleKeys.length) {
      await idbDelete(staleKeys);
      persistCounts();
    }

    const outdated = serverBooks.filter(b => loadedBooks.has(b.id) && loadedVersions.get(b.id) !== bookVersion(b));
    await Promise.all(outdated.map(b => fetchAndStoreBook(b.id, bookVersion(b))));
    // meta อาจเปลี่ยน (ชื่อ ลิงก์ ฯลฯ) จึงแจ้งอัปเดตเสมอ
    emitUpdated();
    if (onUpdate) onUpdate();
  } catch {
    // ออฟไลน์/เครือข่ายมีปัญหา ใช้ข้อมูลที่มีอยู่
  } finally {
    isRevalidating = false;
  }
}

// ซิงค์ข้ามแท็บ: แท็บอื่นบอกว่ามีการอัปเดต → ตรวจกับเซิร์ฟเวอร์ใหม่
if (typeof window !== 'undefined') {
  try {
    const channel = new BroadcastChannel('thai_law_mate_sync');
    channel.onmessage = (event) => {
      if (event.data === 'reload_laws') {
        void checkServerUpdates();
      }
    };
  } catch {
    // BroadcastChannel unsupported, fallback gracefully
  }
}

/**
 * เตรียมรายชื่อเล่ม: เปิดจากแคชทันที (ไม่ต้องรอเครือข่าย) แล้วตรวจอัปเดตเบื้องหลัง
 * ไม่ได้โหลดเนื้อหาทุกเล่ม — ใช้ ensureBookLoaded(id) / ensureAllBooksLoaded() เมื่อต้องการเนื้อหา
 */
export const initLawsData = async (forceRefresh?: boolean, onUpdate?: () => void) => {
  if (forceRefresh) {
    const reload = Array.from(loadedBooks.keys());
    cachedBooks = [];
    loadedBooks.clear();
    loadedVersions.clear();
    initPromise = null;
    await idbClearAll();
    lawsEpoch++;
    const metaList = await fetchMeta();
    if (metaList) await Promise.all(reload.filter(id => metaList.some(b => b.id === id)).map(id => ensureBookLoaded(id, true)));
    emitUpdated();
    if (onUpdate) onUpdate();
    return;
  }

  if (cachedBooks.length > 0) {
    void checkServerUpdates(onUpdate);
    return;
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    void idbDelete(['parsed_laws_v5']); // แคชก้อนใหญ่รุ่นเก่า (ทุกเล่มรวมกัน) ไม่ใช้แล้ว
    const [meta, counts] = await Promise.all([
      idbGet<LawBook[]>(IDB_META_KEY),
      idbGet<Record<string, number>>(IDB_COUNTS_KEY),
    ]);
    if (counts) Object.entries(counts).forEach(([k, v]) => { if (!bookCounts.has(k)) bookCounts.set(k, v); });

    if (meta && Array.isArray(meta) && meta.length > 0) {
      cachedBooks = meta;
      emitUpdated();
      if (onUpdate) onUpdate();
      void checkServerUpdates(onUpdate); // เบื้องหลัง ไม่รอ
      return;
    }
    // ครั้งแรก/ไม่มีแคช: ต้องรอรายชื่อเล่ม (เล็กมาก ไม่มีเนื้อหา)
    await fetchMeta();
    emitUpdated();
    if (onUpdate) onUpdate();
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
};

export const getBooks = (): LawBook[] => cachedBooks;

export const getOriginalLaw = (id: string): LawSection | undefined => {
  for (const laws of loadedBooks.values()) {
    const found = laws.find(l => l.id === id);
    if (found) return found;
  }
  return undefined;
};

const CUSTOM_LAWS_KEY = 'thai_law_mate_custom_laws';
const CUSTOM_BOOKS_KEY = 'thai_law_mate_custom_books';
const NOTES_KEY = 'thai_law_mate_notes';
const SETTINGS_KEY = 'thai_law_mate_settings';
const MEMO_DECKS_KEY = 'thai_law_mate_memo_decks';
const MEMO_ITEMS_KEY = 'thai_law_mate_memo_items';
const MEMO_STATS_KEY = 'thai_law_mate_memo_stats';
const DEKA_BOOKMARKS_KEY = 'deka_bookmarks';

let lawsMemo: { epoch: number; custom: string | null; result: LawSection[] } | null = null;

export const getLaws = (): LawSection[] => {
  if (typeof window === 'undefined') return [];

  // อ่านเฉพาะสตริงจาก localStorage (ถูก) แล้วเทียบ: ไม่เปลี่ยน + ข้อมูลเล่มไม่เปลี่ยน → ใช้ผลเดิม (อ้างอิงเดิม)
  const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
  if (lawsMemo && lawsMemo.epoch === lawsEpoch && lawsMemo.custom === storedCustom) {
    return lawsMemo.result;
  }

  let customLaws: LawSection[] = [];
  try { customLaws = storedCustom ? JSON.parse(storedCustom) : []; } catch { customLaws = []; }

  const lawMap = new Map<string, LawSection>();
  loadedBooks.forEach(laws => laws.forEach(law => lawMap.set(law.id, law)));
  customLaws.forEach(law => lawMap.set(law.id, law));

  const bookIndex = new Map<string, number>(cachedBooks.map((b, i) => [b.id, i]));
  const rank = (id?: string) => (id !== undefined && bookIndex.has(id) ? (bookIndex.get(id) as number) : 99);

  const result = Array.from(lawMap.values()).sort((a, b) => {
    const idxA = rank(a.bookId);
    const idxB = rank(b.bookId);
    if (idxA !== idxB) return idxA - idxB;
    if (a.isCustom && !a.bookId) return 1;
    if (b.isCustom && !b.bookId) return -1;
    return compareSectionNumbers(a.sectionNumber, b.sectionNumber);
  });

  lawsMemo = { epoch: lawsEpoch, custom: storedCustom, result };
  return result;
};

export const saveCustomLaw = (law: LawSection | Omit<LawSection, 'id'>) => {
  if (typeof window === 'undefined') return law as LawSection;
  const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
  let customLaws: LawSection[] = storedCustom ? JSON.parse(storedCustom) : [];
  
  let newLaw: LawSection;
  const normalizedSection = thaiToArabic(law.sectionNumber);
  
  let existingId = 'id' in law ? law.id : undefined;
  
  if (!existingId && law.bookId && law.bookId !== 'custom') {
      const targetId = `${law.bookId}-${normalizedSection.replace(/\//g, '-').replace(/\s+/g, '-')}`;
      const builtIn = getOriginalLaw(targetId);
      if (builtIn) {
          existingId = builtIn.id;
      } else {
          existingId = targetId;
      }
  }

  if (existingId) {
    newLaw = { 
        ...law, 
        sectionNumber: normalizedSection,
        id: existingId, 
        isCustom: true 
    }; 
    const index = customLaws.findIndex(l => l.id === existingId);
    if (index >= 0) {
      customLaws[index] = newLaw;
    } else {
      customLaws.push(newLaw);
    }
  } else {
    newLaw = {
      ...law,
      sectionNumber: normalizedSection, 
      id: `custom-${Date.now()}`,
      category: law.category || 'กฎหมายเพิ่มเติม',
      isCustom: true,
      bookId: law.bookId || 'custom' 
    };
    customLaws.push(newLaw);
  }
  
  localStorage.setItem(CUSTOM_LAWS_KEY, JSON.stringify(customLaws));
  return newLaw;
};

export const restoreOriginalLaw = (id: string) => {
    if (typeof window === 'undefined') return;
    const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
    if(!storedCustom) return;
    const customLaws: LawSection[] = JSON.parse(storedCustom);
    const updated = customLaws.filter(l => l.id !== id);
    localStorage.setItem(CUSTOM_LAWS_KEY, JSON.stringify(updated));
}

export const getNotes = (): Record<string, UserNote> => {
  if (typeof window === 'undefined') return {};
  const stored = localStorage.getItem(NOTES_KEY);
  return stored ? JSON.parse(stored) : {};
};

export const saveNote = (note: UserNote, lawInfo?: { sectionNumber?: string; bookId?: string; title?: string }) => {
  if (typeof window === 'undefined') return {};
  const notes = getNotes();
  
  const hasText = Boolean(note.text && note.text.trim().length > 0);
  const hasHighlight = Boolean(note.isHighlighted);
  const hasTextHighlights = Boolean(note.textHighlights && note.textHighlights.length > 0);
  const hasLinkedDekas = Boolean(note.linkedDekaIds && note.linkedDekaIds.length > 0);

  if (!hasText && !hasHighlight && !hasTextHighlights && !hasLinkedDekas) {
    delete notes[note.sectionId];
  } else {
    notes[note.sectionId] = note;
  }
  localStorage.setItem(NOTES_KEY, JSON.stringify(notes));

  // Sync to server (Admin: saves to Turso DB, General User: saved to local device)
  try {
    fetch('/api/laws/important-sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sectionId: note.sectionId,
        bookId: lawInfo?.bookId,
        sectionNumber: lawInfo?.sectionNumber,
        title: lawInfo?.title,
        note: note.text,
        isHighlighted: hasHighlight,
        linkedDekaIds: note.linkedDekaIds || [],
        textHighlights: note.textHighlights || [],
        action: (hasText || hasHighlight || hasTextHighlights || hasLinkedDekas) ? 'upsert' : 'delete'
      })
    }).catch(() => {});
  } catch (e) {
    // Offline ok
  }

  return notes;
};

export const syncAdminImportantSections = async () => {
  if (typeof window === 'undefined') return;
  try {
    const res = await fetch('/api/laws/important-sections', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.isAdmin && Array.isArray(data.sections)) {
        const notes = getNotes();
        let changed = false;
        for (const sec of data.sections) {
          const existing = notes[sec.id];
          if (!existing) {
            notes[sec.id] = {
              sectionId: sec.id,
              text: sec.note || '',
              updatedAt: Date.now(),
              isHighlighted: Boolean(sec.isHighlighted),
              linkedDekaIds: sec.linkedDekaIds || [],
              textHighlights: sec.textHighlights || []
            };
            changed = true;
          } else {
            let noteChanged = false;
            if (sec.isHighlighted !== undefined && existing.isHighlighted !== sec.isHighlighted) {
              existing.isHighlighted = sec.isHighlighted;
              noteChanged = true;
            }
            if (sec.note && existing.text !== sec.note) {
              existing.text = sec.note;
              noteChanged = true;
            }
            if (Array.isArray(sec.linkedDekaIds) && sec.linkedDekaIds.length > 0) {
              const currentDekas = existing.linkedDekaIds || [];
              const mergedDekas = Array.from(new Set([...currentDekas, ...sec.linkedDekaIds]));
              if (mergedDekas.length !== currentDekas.length) {
                existing.linkedDekaIds = mergedDekas;
                noteChanged = true;
              }
            }
            if (Array.isArray(sec.textHighlights) && sec.textHighlights.length > 0) {
              existing.textHighlights = sec.textHighlights;
              noteChanged = true;
            }
            if (noteChanged) {
              changed = true;
            }
          }
        }
        if (changed) {
          localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
          window.dispatchEvent(new CustomEvent('laws-notes-updated'));
        }
      }
    }
  } catch (e) {
    // Offline ok
  }
};

export const deleteCustomLaw = (id: string) => {
    restoreOriginalLaw(id);
}

const EXAM_ATTEMPTS_KEY = 'deka_exam_attempts';
const EXAM_REVIEWS_KEY = 'deka_exam_reviews';

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  includeNotes: true,
  includeCustomLaws: true,
  includeMemorization: true,
  includeBookmarks: true,
  includeExamHistory: true,
  includeSettings: true,
};

export const exportData = (options: Partial<ExportOptions> = DEFAULT_EXPORT_OPTIONS): string => {
  const opts: ExportOptions = { ...DEFAULT_EXPORT_OPTIONS, ...options };
  
  const backup: BackupData = {
    version: 2,
    timestamp: Date.now(),
  };

  if (opts.includeNotes) {
    backup.notes = getNotes();
  }

  if (opts.includeCustomLaws && typeof window !== 'undefined') {
    const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
    backup.customLaws = storedCustom ? JSON.parse(storedCustom) : [];

    const storedCustomBooks = localStorage.getItem(CUSTOM_BOOKS_KEY);
    if (storedCustomBooks) {
      backup.customBooks = JSON.parse(storedCustomBooks);
    }
  }

  if (opts.includeMemorization && typeof window !== 'undefined') {
    const decks = localStorage.getItem(MEMO_DECKS_KEY);
    const items = localStorage.getItem(MEMO_ITEMS_KEY);
    const stats = localStorage.getItem(MEMO_STATS_KEY);
    if (decks) backup.memoDecks = JSON.parse(decks);
    if (items) backup.memoItems = JSON.parse(items);
    if (stats) backup.memoStats = JSON.parse(stats);
  }

  if (opts.includeBookmarks && typeof window !== 'undefined') {
    const bookmarks = localStorage.getItem(DEKA_BOOKMARKS_KEY);
    if (bookmarks) backup.bookmarks = JSON.parse(bookmarks);
  }

  if (opts.includeExamHistory && typeof window !== 'undefined') {
    const attempts = localStorage.getItem(EXAM_ATTEMPTS_KEY);
    const reviews = localStorage.getItem(EXAM_REVIEWS_KEY);
    if (attempts) backup.examAttempts = JSON.parse(attempts);
    if (reviews) backup.examReviews = JSON.parse(reviews);
  }

  if (opts.includeSettings) {
    backup.settings = getSettings();
  }

  return JSON.stringify(backup, null, 2);
};

export interface ImportSummary {
  notesCount: number;
  starredCount: number;
  linkedDekaCount: number;
  customLawsCount: number;
  customBooksCount: number;
  memoDecksCount: number;
  memoItemsCount: number;
  bookmarksCount: number;
  examAttemptsCount: number;
  examReviewsCount: number;
  hasSettings: boolean;
}

export const inspectBackupData = (jsonString: string): { valid: boolean; summary?: ImportSummary; error?: string } => {
  try {
    const data: BackupData = JSON.parse(jsonString);
    if (typeof data !== 'object' || data === null) {
      return { valid: false, error: 'รูปแบบไฟล์ไม่ถูกต้อง' };
    }

    let notesCount = 0;
    let starredCount = 0;
    let linkedDekaCount = 0;
    if (data.notes && typeof data.notes === 'object') {
      notesCount = Object.keys(data.notes).length;
      Object.values(data.notes).forEach(n => {
        if (n.isHighlighted) starredCount++;
        if (n.linkedDekaIds && n.linkedDekaIds.length > 0) linkedDekaCount += n.linkedDekaIds.length;
      });
    }

    const summary: ImportSummary = {
      notesCount,
      starredCount,
      linkedDekaCount,
      customLawsCount: Array.isArray(data.customLaws) ? data.customLaws.length : 0,
      customBooksCount: Array.isArray(data.customBooks) ? data.customBooks.length : 0,
      memoDecksCount: Array.isArray(data.memoDecks) ? data.memoDecks.length : 0,
      memoItemsCount: Array.isArray(data.memoItems) ? data.memoItems.length : 0,
      bookmarksCount: Array.isArray(data.bookmarks) ? data.bookmarks.length : 0,
      examAttemptsCount: Array.isArray(data.examAttempts) ? data.examAttempts.length : 0,
      examReviewsCount: Array.isArray(data.examReviews) ? data.examReviews.length : 0,
      hasSettings: Boolean(data.settings)
    };

    return { valid: true, summary };
  } catch (e) {
    return { valid: false, error: 'ไม่สามารถอ่านไฟล์ JSON ได้' };
  }
};

export const importData = (jsonString: string): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    const data: BackupData = JSON.parse(jsonString);
    if (typeof data !== 'object' || data === null) {
      console.error("Invalid backup format");
      return false;
    }

    // 1. Restore Notes & Highlights & Starred & Linked Deka
    if (data.notes && typeof data.notes === 'object') {
      const existing = getNotes();
      const merged = { ...existing, ...data.notes };
      localStorage.setItem(NOTES_KEY, JSON.stringify(merged));
    }

    // 2. Restore Custom Laws & Custom Books
    if (Array.isArray(data.customLaws)) {
      const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
      const existingCustom: LawSection[] = storedCustom ? JSON.parse(storedCustom) : [];
      const lawMap = new Map<string, LawSection>();
      existingCustom.forEach(l => lawMap.set(l.id, l));
      data.customLaws.forEach(l => lawMap.set(l.id, l));
      localStorage.setItem(CUSTOM_LAWS_KEY, JSON.stringify(Array.from(lawMap.values())));
    }

    if (Array.isArray(data.customBooks)) {
      localStorage.setItem(CUSTOM_BOOKS_KEY, JSON.stringify(data.customBooks));
    }

    // 3. Restore Memorization Decks & Items & Stats
    if (Array.isArray(data.memoDecks)) {
      localStorage.setItem(MEMO_DECKS_KEY, JSON.stringify(data.memoDecks));
    }

    if (Array.isArray(data.memoItems)) {
      const storedItems = localStorage.getItem(MEMO_ITEMS_KEY);
      const existingItems: MemorizationItem[] = storedItems ? JSON.parse(storedItems) : [];
      const itemMap = new Map<string, MemorizationItem>();
      existingItems.forEach(i => itemMap.set(i.id, i));
      data.memoItems.forEach(i => itemMap.set(i.id, i));
      const sorted = sortSectionsAscending(Array.from(itemMap.values()), i => i.sectionNumber || i.title, i => i.bookId);
      localStorage.setItem(MEMO_ITEMS_KEY, JSON.stringify(sorted));
    }

    if (data.memoStats) {
      localStorage.setItem(MEMO_STATS_KEY, JSON.stringify(data.memoStats));
    }

    // 4. Restore Deka Bookmarks
    if (Array.isArray(data.bookmarks)) {
      const storedBookmarks = localStorage.getItem(DEKA_BOOKMARKS_KEY);
      const existingBookmarks: any[] = storedBookmarks ? JSON.parse(storedBookmarks) : [];
      const bookmarkMap = new Map<string, any>();
      existingBookmarks.forEach(b => bookmarkMap.set(b.id, b));
      data.bookmarks.forEach(b => bookmarkMap.set(b.id, b));
      localStorage.setItem(DEKA_BOOKMARKS_KEY, JSON.stringify(Array.from(bookmarkMap.values())));
    }

    // 5. Restore Exam Attempts & Reviews
    if (Array.isArray(data.examAttempts)) {
      const storedAttempts = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      const existingAttempts: any[] = storedAttempts ? JSON.parse(storedAttempts) : [];
      const attemptMap = new Map<string, any>();
      existingAttempts.forEach(a => attemptMap.set(a.id, a));
      data.examAttempts.forEach(a => attemptMap.set(a.id, a));
      localStorage.setItem(EXAM_ATTEMPTS_KEY, JSON.stringify(Array.from(attemptMap.values())));
    }

    if (Array.isArray(data.examReviews)) {
      const storedReviews = localStorage.getItem(EXAM_REVIEWS_KEY);
      const existingReviews: any[] = storedReviews ? JSON.parse(storedReviews) : [];
      const reviewMap = new Map<string, any>();
      existingReviews.forEach(r => reviewMap.set(r.questionId, r));
      data.examReviews.forEach(r => reviewMap.set(r.questionId, r));
      localStorage.setItem(EXAM_REVIEWS_KEY, JSON.stringify(Array.from(reviewMap.values())));
    }

    // 6. Restore Settings
    if (data.settings && typeof data.settings === 'object') {
      saveSettings(data.settings);
    }

    return true;
  } catch (e) {
    console.error("Import failed:", e);
    return false;
  }
};

export const resetData = (options?: { resetNotes?: boolean; resetLaws?: boolean; resetMemo?: boolean; resetBookmarks?: boolean; resetExamHistory?: boolean; resetSettings?: boolean }) => {
  if (typeof window === 'undefined') return;
  const opts = options || { resetNotes: true, resetLaws: true, resetMemo: true, resetBookmarks: true, resetExamHistory: true, resetSettings: true };
  if (opts.resetNotes) localStorage.removeItem(NOTES_KEY);
  if (opts.resetLaws) {
    localStorage.removeItem(CUSTOM_LAWS_KEY);
    localStorage.removeItem(CUSTOM_BOOKS_KEY);
  }
  if (opts.resetMemo) {
    localStorage.removeItem(MEMO_DECKS_KEY);
    localStorage.removeItem(MEMO_ITEMS_KEY);
    localStorage.removeItem(MEMO_STATS_KEY);
  }
  if (opts.resetBookmarks) localStorage.removeItem(DEKA_BOOKMARKS_KEY);
  if (opts.resetExamHistory) {
    localStorage.removeItem(EXAM_ATTEMPTS_KEY);
    localStorage.removeItem(EXAM_REVIEWS_KEY);
  }
  if (opts.resetSettings) localStorage.removeItem(SETTINGS_KEY);
};

export const getSettings = (): AppSettings => {
  if (typeof window === 'undefined')
    return {
      darkMode: false,
      fontSize: 2,
      fontStyle: 'modern',
      lineHeight: 1.8,
      voiceURI: '',
      speakingRate: 1.0,
      ttsProvider: 'google',
    };
  const stored = localStorage.getItem(SETTINGS_KEY);
  if (stored) {
    const parsed = JSON.parse(stored);
    if (!parsed.ttsProvider) parsed.ttsProvider = 'google';
    return parsed;
  }
  return {
    darkMode: false,
    fontSize: 2,
    fontStyle: 'modern',
    lineHeight: 1.8,
    voiceURI: '',
    speakingRate: 1.0,
    ttsProvider: 'google',
  };
};

export const saveSettings = (settings: AppSettings) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
};
