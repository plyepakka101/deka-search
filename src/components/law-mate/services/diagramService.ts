import { LawSectionDiagram, normalizeDiagramSectionNumber } from '@/lib/lawDiagram';

// Per-book in-memory cache + in-flight deduplication for LawSectionDiagram
const bookDiagramsCache = new Map<string, Record<string, LawSectionDiagram>>();
const loadingBooks = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((fn) => fn());
}

export function subscribeDiagrams(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDiagramsVersion(): number {
  return version;
}

export function ensureBookDiagramsLoaded(bookId?: string): Promise<void> {
  if (!bookId || typeof window === 'undefined') return Promise.resolve();
  if (bookDiagramsCache.has(bookId)) return Promise.resolve();
  const inFlight = loadingBooks.get(bookId);
  if (inFlight) return inFlight;

  const p = fetch(`/api/laws/diagrams?bookId=${encodeURIComponent(bookId)}`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const map: Record<string, LawSectionDiagram> = {};
      if (json?.diagrams && typeof json.diagrams === 'object') {
        for (const [secKey, diag] of Object.entries(json.diagrams)) {
          const normKey = normalizeDiagramSectionNumber(secKey);
          if (normKey && diag) {
            map[normKey] = diag as LawSectionDiagram;
          }
        }
      }
      bookDiagramsCache.set(bookId, map);
      notify();
    })
    .catch((err) => {
      console.warn('[diagramService] failed to load diagrams for book:', bookId, err);
      // Cache empty map on error so we don't spam requests on every scroll
      bookDiagramsCache.set(bookId, {});
    })
    .finally(() => {
      loadingBooks.delete(bookId);
    });

  loadingBooks.set(bookId, p);
  return p;
}

export function getSectionDiagram(
  bookId: string | undefined,
  sectionNumber: string
): LawSectionDiagram | null {
  if (!bookId) return null;
  const bookMap = bookDiagramsCache.get(bookId);
  if (!bookMap) return null;
  const norm = normalizeDiagramSectionNumber(sectionNumber);
  return bookMap[norm] || null;
}

export function isBookDiagramsLoaded(bookId?: string): boolean {
  if (!bookId) return true;
  return bookDiagramsCache.has(bookId);
}

export function clearDiagramCache(bookId?: string) {
  if (bookId) {
    bookDiagramsCache.delete(bookId);
  } else {
    bookDiagramsCache.clear();
  }
  notify();
}
