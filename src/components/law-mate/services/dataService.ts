import { LawSection, UserNote, BackupData, AppSettings, LawBook, ExportOptions, MemorizationDeck, MemorizationItem, MemorizationStats } from '../types';
import { parseLaws } from './lawParser';
import { thaiToArabic } from '../utils/textUtils';
import { sortSectionsAscending, compareSectionNumbers } from '@/utils/sectionSort';

let cachedBooks: LawBook[] = [];
let cachedLaws: LawSection[] = [];
let initPromise: Promise<void> | null = null;
let isRevalidating = false;

const IDB_NAME = 'thai_law_mate_cache';
const IDB_STORE = 'laws_store';
const IDB_KEY = 'parsed_laws_v5';

// Cross-tab synchronization
if (typeof window !== 'undefined') {
  try {
    const channel = new BroadcastChannel('thai_law_mate_sync');
    channel.onmessage = (event) => {
      if (event.data === 'reload_laws') {
        fetchFullLawsAndCache(undefined, true);
      }
    };
  } catch {
    // BroadcastChannel unsupported, fallback gracefully
  }
}

async function getFromIndexedDB(): Promise<{ books: LawBook[]; laws: LawSection[] } | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = (e: any) => {
        const db = e.target.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const getReq = store.get(IDB_KEY);
        getReq.onsuccess = () => resolve(getReq.result || null);
        getReq.onerror = () => resolve(null);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveToIndexedDB(data: { books: LawBook[]; laws: LawSection[] }): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onsuccess = (e: any) => {
        const db = e.target.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(data, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export const clearLawsCache = async (): Promise<void> => {
  cachedBooks = [];
  cachedLaws = [];
  initPromise = null;
  if (typeof window !== 'undefined' && 'indexedDB' in window) {
    await new Promise<void>((resolve) => {
      try {
        const request = indexedDB.open(IDB_NAME, 1);
        request.onsuccess = (e: any) => {
          const db = e.target.result;
          if (db.objectStoreNames.contains(IDB_STORE)) {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            store.delete(IDB_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          } else {
            resolve();
          }
        };
        request.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('laws-data-updated'));
    try {
      const channel = new BroadcastChannel('thai_law_mate_sync');
      channel.postMessage('reload_laws');
      channel.close();
    } catch {}
  }
};

async function fetchFullLawsAndCache(onUpdate?: () => void, bypassCache = false): Promise<void> {
  try {
    // Reuse the browser's short-lived HTTP cache on normal startup. Explicit refreshes
    // and detected server changes bypass it so users can still request fresh laws.
    const url = bypassCache
      ? `/api/laws/books?includeContent=true&nocache=true&_t=${Date.now()}`
      : '/api/laws/books?includeContent=true';
    const res = await fetch(url, bypassCache ? { cache: 'no-store' } : { cache: 'default' });
    if (!res.ok) return;
    const books = await res.json();
    cachedBooks = books;
    cachedLaws = books.flatMap((book: any) => parseLaws(book.content, book.id, book.name));
    await saveToIndexedDB({ books: cachedBooks, laws: cachedLaws });
    if (onUpdate) onUpdate();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('laws-data-updated'));
    }
  } catch (err) {
    console.error('Failed to fetch full laws:', err);
  }
}

async function checkServerUpdates(onUpdate?: () => void): Promise<void> {
  if (isRevalidating || typeof window === 'undefined') return;
  isRevalidating = true;
  try {
    const metaRes = await fetch(`/api/laws/books?_t=${Date.now()}`, { cache: 'no-store' });
    if (!metaRes.ok) return;
    const serverBooks: Array<{ id: string; name: string; updatedAt?: string; lastUpdated?: string }> = await metaRes.json();
    
    // Check if books count or IDs or updatedAt/lastUpdated changed
    let hasChanges = false;
    if (serverBooks.length !== cachedBooks.length) {
      hasChanges = true;
    } else {
      const cachedMap = new Map(cachedBooks.map(b => [b.id, b]));
      for (const sb of serverBooks) {
        const cb = cachedMap.get(sb.id);
        if (!cb || cb.name !== sb.name || cb.lastUpdated !== sb.lastUpdated || (sb.updatedAt && (cb as any).updatedAt !== sb.updatedAt)) {
          hasChanges = true;
          break;
        }
      }
    }

    if (hasChanges) {
      await fetchFullLawsAndCache(onUpdate, true);
    }
  } catch {
    // Offline or network error, keep current data
  } finally {
    isRevalidating = false;
  }
}

export const initLawsData = async (forceRefresh?: boolean, onUpdate?: () => void) => {
  if (forceRefresh) {
    cachedBooks = [];
    cachedLaws = [];
    initPromise = null;
  }

  // If already loaded in memory and not forcing refresh, still run background check
  if (!forceRefresh && cachedBooks.length > 0 && cachedLaws.length > 0) {
    checkServerUpdates(onUpdate);
    return;
  }

  if (initPromise) return initPromise;

  initPromise = (async () => {
    let hasLoadedFromCache = false;

    // 1. Try reading instantly from IndexedDB cache (0ms latency for smooth experience)
    if (!forceRefresh) {
      const idbCached = await getFromIndexedDB();
      if (idbCached && Array.isArray(idbCached.books) && Array.isArray(idbCached.laws) && idbCached.laws.length > 0) {
        cachedBooks = idbCached.books;
        cachedLaws = idbCached.laws;
        hasLoadedFromCache = true;
        if (onUpdate) onUpdate();
      }
    }

    // 2. If nothing was cached yet, fetch immediately
    if (!hasLoadedFromCache) {
      await fetchFullLawsAndCache(onUpdate, Boolean(forceRefresh));
      return;
    }

    // 3. Stale-While-Revalidate: check server in background and update if new laws were added/edited
    checkServerUpdates(onUpdate);
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
};

const CUSTOM_LAWS_KEY = 'thai_law_mate_custom_laws';
const CUSTOM_BOOKS_KEY = 'thai_law_mate_custom_books';
const NOTES_KEY = 'thai_law_mate_notes';
const SETTINGS_KEY = 'thai_law_mate_settings';
const MEMO_DECKS_KEY = 'thai_law_mate_memo_decks';
const MEMO_ITEMS_KEY = 'thai_law_mate_memo_items';
const MEMO_STATS_KEY = 'thai_law_mate_memo_stats';
const DEKA_BOOKMARKS_KEY = 'deka_bookmarks';

export const getBooks = (): LawBook[] => cachedBooks;

export const getOriginalLaw = (id: string): LawSection | undefined => {
  return cachedLaws.find(l => l.id === id);
};

export const getLaws = (): LawSection[] => {
  if (typeof window === 'undefined') return [];
  
  const storedCustom = localStorage.getItem(CUSTOM_LAWS_KEY);
  const customLaws: LawSection[] = storedCustom ? JSON.parse(storedCustom) : [];
  
  const lawMap = new Map<string, LawSection>();
  
  cachedLaws.forEach(law => lawMap.set(law.id, law));
  customLaws.forEach(law => lawMap.set(law.id, law));

  const allLaws = Array.from(lawMap.values());

  // Resolve each book's order once instead of scanning the books array for
  // every comparison performed by Array.sort (O(n log n * books) -> O(books + n log n)).
  const bookOrder = new Map(cachedBooks.map((book, index) => [book.id, index]));
  return allLaws.sort((a, b) => {
      const bookIndexA = bookOrder.get(a.bookId || '');
      const bookIndexB = bookOrder.get(b.bookId || '');
      
      const idxA = bookIndexA === undefined ? 99 : bookIndexA;
      const idxB = bookIndexB === undefined ? 99 : bookIndexB;

      if (idxA !== idxB) {
          return idxA - idxB;
      }
      
      if (a.isCustom && !a.bookId) return 1;
      if (b.isCustom && !b.bookId) return -1;

      return compareSectionNumbers(a.sectionNumber, b.sectionNumber);
  });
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
      const builtIn = cachedLaws.find(l => l.id === targetId);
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
