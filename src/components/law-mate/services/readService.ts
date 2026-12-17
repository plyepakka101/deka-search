// "ติ๊กว่าอ่านแล้ว" ต่อมาตรา: เก็บในเครื่องนี้ (localStorage) แยกจากโน้ต/ที่คั่น
// รูปแบบ: { [sectionId]: เวลาที่ติ๊ก (ms) }  โดย sectionId = `${bookId}-${เลขมาตรา}`
const READ_KEY = 'law-mate-read-v1';

let cache: Record<string, number> | null = null;
const listeners = new Set<() => void>();
let version = 0;

function load(): Record<string, number> {
  if (cache) return cache;
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(READ_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : {};
    cache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    cache = {};
  }
  return cache as Record<string, number>;
}

function emit() {
  version++;
  listeners.forEach(l => l());
}

export const isSectionRead = (id: string): boolean => Boolean(load()[id]);

export const toggleSectionRead = (id: string): boolean => {
  const map = { ...load() };
  const nowRead = !map[id];
  if (nowRead) map[id] = Date.now();
  else delete map[id];
  cache = map;
  try { localStorage.setItem(READ_KEY, JSON.stringify(map)); } catch {}
  emit();
  return nowRead;
};

/** จำนวนมาตราที่อ่านแล้วของเล่มนั้น */
export const getBookReadCount = (bookId: string): number => {
  const prefix = `${bookId}-`;
  let n = 0;
  for (const id in load()) if (id.startsWith(prefix)) n++;
  return n;
};

export const subscribeRead = (cb: () => void) => {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === READ_KEY) { cache = null; emit(); }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};

/** ค่าที่เปลี่ยนทุกครั้งที่ข้อมูลอ่านแล้วเปลี่ยน (ใช้กับ useSyncExternalStore) */
export const getReadVersion = () => version;
