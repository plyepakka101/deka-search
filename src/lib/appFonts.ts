// ตัวเลือกฟอนต์ของทั้งแอป (ค่าที่เลือกเก็บใน localStorage ของเครื่องนั้น)
export interface AppFontOption {
  id: string;
  label: string;
  note: string;
  /** ชื่อ family บน Google Fonts (ไม่มี = ไม่ต้องโหลดเพิ่ม) */
  google?: string;
  /** ค่า font-family สำหรับหน้าตัวอย่าง/ตั้งค่า CSS variable */
  stack: string;
}

const FALLBACK = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif";

export const APP_FONT_STORAGE_KEY = 'preferred-font-family';
export const DEFAULT_APP_FONT_ID = 'noto-sans-thai';
export const APP_FONT_LINK_ID = 'app-font-link';
export const APP_FONT_PREVIEW_LINK_ID = 'app-font-preview-link';

export const APP_FONTS: AppFontOption[] = [
  { id: 'noto-sans-thai', label: 'Noto Sans Thai', note: 'ค่าเริ่มต้น อ่านง่าย เรียบ', stack: `'Noto Sans Thai', 'Inter', ${FALLBACK}` },
  { id: 'sarabun', label: 'Sarabun (สารบรรณ)', note: 'แบบหัวกลม คล้ายเอกสารราชการ อ่านสบาย', google: 'Sarabun', stack: `'Sarabun', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'ibm-plex-sans-thai', label: 'IBM Plex Sans Thai', note: 'ชัดเจน ตัวเล็กก็อ่านง่าย', google: 'IBM Plex Sans Thai', stack: `'IBM Plex Sans Thai', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'prompt', label: 'Prompt', note: 'ทันสมัย ตัวหนาชัด', google: 'Prompt', stack: `'Prompt', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'kanit', label: 'Kanit', note: 'ตัวโปร่ง เหลี่ยมมน', google: 'Kanit', stack: `'Kanit', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'bai-jamjuree', label: 'Bai Jamjuree', note: 'เหลี่ยมมน อ่านสบาย', google: 'Bai Jamjuree', stack: `'Bai Jamjuree', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'mitr', label: 'Mitr', note: 'ตัวอ้วน เด่นชัด', google: 'Mitr', stack: `'Mitr', 'Noto Sans Thai', ${FALLBACK}` },
  { id: 'noto-serif-thai', label: 'Noto Serif Thai', note: 'มีหัว แบบหนังสือ/ตำรา', google: 'Noto Serif Thai', stack: `'Noto Serif Thai', 'Noto Sans Thai', Georgia, serif` },
  { id: 'system', label: 'ฟอนต์ของระบบ', note: 'ใช้ฟอนต์ที่มากับเครื่อง (โหลดเร็วสุด)', stack: FALLBACK },
];

export function getAppFont(id: string | null | undefined): AppFontOption {
  return APP_FONTS.find(f => f.id === id) ?? APP_FONTS[0];
}

const googleHref = (families: string[]) =>
  'https://fonts.googleapis.com/css2?' +
  families.map(f => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@300;400;500;600;700`).join('&') +
  '&display=swap';

function setLink(id: string, href: string | null) {
  let el = document.getElementById(id) as HTMLLinkElement | null;
  if (!href) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('link');
    el.id = id;
    el.rel = 'stylesheet';
    document.head.appendChild(el);
  }
  if (el.href !== href) el.href = href;
}

/** ใช้ฟอนต์กับทั้งแอป: ตั้ง CSS variable --app-font และโหลดฟอนต์ที่เลือกเมื่อจำเป็น */
export function applyAppFont(id: string | null | undefined) {
  if (typeof document === 'undefined') return;
  const font = getAppFont(id);
  document.documentElement.style.setProperty('--app-font', font.stack);
  setLink(APP_FONT_LINK_ID, font.google ? googleHref([font.google]) : null);
}

export function saveAppFont(id: string) {
  try { localStorage.setItem(APP_FONT_STORAGE_KEY, id); } catch {}
  applyAppFont(id);
}

export function loadSavedAppFontId(): string {
  try { return getAppFont(localStorage.getItem(APP_FONT_STORAGE_KEY)).id; } catch { return DEFAULT_APP_FONT_ID; }
}

/** โหลดฟอนต์ทั้งหมดเพื่อแสดงตัวอย่างในหน้าตั้งค่า */
export function loadFontPreviews() {
  if (typeof document === 'undefined') return;
  const fams = APP_FONTS.filter(f => f.google).map(f => f.google as string);
  setLink(APP_FONT_PREVIEW_LINK_ID, googleHref(fams));
}
