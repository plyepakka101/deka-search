import { LawSection } from '../types';

/**
 * คำนิยามอัตโนมัติ: ดึงจากบรรทัดรูปแบบ  (1) “คำ” หมายความว่า …  ในมาตรานิยามของเล่มเดียวกัน
 * ใช้ขีดเส้นประใต้คำนั้นในมาตราอื่นๆ ของเล่ม และกดดูความหมายได้
 */
export interface GlossaryEntry {
  term: string;
  definition: string;
  /** มาตราที่นิยามไว้ เช่น "1 (4)" */
  source: string;
  sectionId: string;
}

export interface Glossary {
  entries: Map<string, GlossaryEntry>;
  /** regex รวมทุกคำ (ยาวสุดก่อน) — null ถ้าไม่มีนิยาม */
  regex: RegExp | null;
}

const QUOTE_OPEN = '[“"‘\'「『]';
const QUOTE_CLOSE = '[”"’\'」』]';
// (๔) “เคหสถาน” หมายความว่า ... | “เคหสถาน” หมายความรวมถึง ...
const DEF_LINE = new RegExp(
  `^\\s*(?:\\(?\\s*([๐-๙0-9]{1,3})\\s*\\)?\\s*)?${QUOTE_OPEN}([^”"’'」』]{2,40})${QUOTE_CLOSE}\\s*(หมายความ(?:ว่า|รวมถึง)?|ได้แก่)\\s*(.*)$`,
);

const MIN_TERM_LENGTH = 3;
const MAX_DEFINITION_LENGTH = 400;

export function buildGlossary(bookLaws: LawSection[]): Glossary {
  const entries = new Map<string, GlossaryEntry>();

  for (const law of bookLaws) {
    if (!law.content) continue;
    const lines = law.content.split('\n');
    // เฉพาะมาตราที่มีรูปแบบนิยามอย่างน้อย 1 บรรทัด
    for (let i = 0; i < lines.length; i++) {
      const m = DEF_LINE.exec(lines[i]);
      if (!m) continue;
      const term = m[2].trim();
      if (term.length < MIN_TERM_LENGTH || entries.has(term)) continue;

      // คำนิยามอาจต่อไปอีกหลายบรรทัดจนถึงข้อถัดไป
      let def = `${m[3]} ${m[4]}`.trim();
      for (let j = i + 1; j < lines.length && !DEF_LINE.test(lines[j]) && !/^\s*\(\s*[๐-๙0-9]{1,3}\s*\)/.test(lines[j]); j++) {
        def += ' ' + lines[j].trim();
        if (def.length > MAX_DEFINITION_LENGTH) break;
      }
      if (def.length > MAX_DEFINITION_LENGTH) def = def.slice(0, MAX_DEFINITION_LENGTH).trimEnd() + '…';

      entries.set(term, {
        term,
        definition: def,
        source: m[1] ? `${law.sectionNumber} (${m[1]})` : `${law.sectionNumber}`,
        sectionId: law.id,
      });
    }
  }

  if (entries.size === 0) return { entries, regex: null };
  const escaped = Array.from(entries.keys())
    .sort((a, b) => b.length - a.length)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return { entries, regex: new RegExp(escaped.join('|'), 'g') };
}
