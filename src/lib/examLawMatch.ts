import { detectExamCategories, thaiDigitsToArabic, UNCATEGORIZED_CATEGORY } from '@/utils/examParser';

/**
 * จับคู่ "มาตราที่ข้อสอบอ้าง" กับ "กฎหมายเล่มหนึ่งในห้องสมุด"
 *
 * relatedSections ของข้อสอบเก็บ { law?: ป้ายย่อ, section: เลขมาตราอารบิก } ตอนนำเข้า
 * - มีป้ายกฎหมาย → เทียบกับหมวดของเล่ม
 * - ไม่มีป้าย (ตรวจจากข้อความรอบๆ ไม่พบ) → ใช้หมวดของข้อสอบข้อนั้นแทน
 */

const LABEL_TO_CATEGORY: Record<string, string> = {
  'ป.พ.พ.': 'ประมวลกฎหมายแพ่งและพาณิชย์',
  'ป.อ.': 'ประมวลกฎหมายอาญา',
  'ป.วิ.พ.': 'ประมวลกฎหมายวิธีพิจารณาความแพ่ง',
  'ป.วิ.อ.': 'ประมวลกฎหมายวิธีพิจารณาความอาญา',
  'พ.ร.บ.ล้มละลาย': 'พระราชบัญญัติล้มละลาย พ.ศ. 2483',
  'รัฐธรรมนูญ': 'รัฐธรรมนูญแห่งราชอาณาจักรไทย',
  'พระธรรมนูญศาลยุติธรรม': 'พระธรรมนูญศาลยุติธรรม',
};

/** หมวดข้อสอบที่ตรงกับชื่อกฎหมายเล่มนี้ (ว่าง = ไม่รู้จักกฎหมายนี้) */
export function categoriesForLawName(lawName: string | undefined | null, allCategories: readonly string[]): string[] {
  if (!lawName) return [];
  return detectExamCategories(lawName, allCategories).filter(c => c !== UNCATEGORIZED_CATEGORY);
}

export interface RelatedSectionRef { law?: string; section: string }

/** เลขมาตราแบบอารบิกที่ใช้เทียบ (ตัดคำว่า "มาตรา" และช่องว่าง) */
export function normalizeSectionKey(raw: string): string {
  return thaiDigitsToArabic(raw).replace(/^มาตรา\s*/, '').replace(/\s+/g, '').trim();
}

/** เลขมาตราธรรมดา (420, 90/12) เท่านั้น — มาตรามีคำต่อท้าย (ทวิ/ตรี) ข้อมูลข้อสอบเก็บไม่แยก จึงไม่นับ */
export function isPlainSectionKey(key: string): boolean {
  return /^\d+(\/\d+)?$/.test(key);
}

export function refMatchesBook(ref: RelatedSectionRef, questionCategory: string, bookCategories: string[]): boolean {
  if (bookCategories.length === 0) return false;
  const cat = ref.law ? LABEL_TO_CATEGORY[ref.law] : questionCategory;
  return Boolean(cat) && bookCategories.includes(cat as string);
}

export function parseRelatedSections(json: string | null | undefined): RelatedSectionRef[] {
  try {
    const arr = JSON.parse(json || '[]');
    return Array.isArray(arr) ? arr.filter(r => r && typeof r.section === 'string') : [];
  } catch {
    return [];
  }
}
