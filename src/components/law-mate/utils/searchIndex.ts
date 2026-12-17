import { LawSection } from '../types';
import { normalizeSearchQuery } from './textUtils';

/**
 * ดัชนีค้นหา: ทำ normalize (เลขไทย→อาราบิก, ตัวพิมพ์เล็ก, ตัดช่องว่าง) ของแต่ละมาตรา "ครั้งเดียว"
 * แล้วเก็บไว้ตามอ็อบเจ็กต์มาตรา (WeakMap) — ตอนพิมพ์ค้นหาจึงเหลือแค่ includes()
 * เมื่อมาตราถูกแทนที่ (โหลดเล่มใหม่/แก้ไข) อ็อบเจ็กต์ใหม่จะถูกทำดัชนีเองอัตโนมัติ
 */
interface Entry { num: string; content: string; category: string }

const index = new WeakMap<LawSection, Entry>();

function entryOf(law: LawSection): Entry {
  let e = index.get(law);
  if (!e) {
    e = {
      num: normalizeSearchQuery(law.sectionNumber),
      content: normalizeSearchQuery(law.content),
      category: law.category ? normalizeSearchQuery(law.category) : '',
    };
    index.set(law, e);
  }
  return e;
}

/** ค้นหาในเลขมาตรา เนื้อหา และหมวด (เหมือนพฤติกรรมเดิม) */
export function searchLaws(laws: LawSection[], rawQuery: string): LawSection[] {
  const q = normalizeSearchQuery(rawQuery);
  if (!q) return laws;
  const out: LawSection[] = [];
  for (const law of laws) {
    const e = entryOf(law);
    if (e.num.includes(q) || e.content.includes(q) || e.category.includes(q)) out.push(law);
  }
  return out;
}
