// จัดโครงบรรทัดของตัวบทเพื่อแสดงผล: วรรค (พร้อมป้ายเลขวรรค) และอนุมาตรา (1) (2) แบบห้อยท้าย

export type LineKind = 'para' | 'sub';

// (1) (๑) (ก) ... หรือ ๑. ๒. นำหน้าบรรทัด = อนุมาตรา/ข้อย่อย
const SUB_REGEX = /^\s*(?:\(\s*[๐-๙0-9ก-ฮ]{1,3}\s*\)|[๐-๙0-9]{1,3}\.\s)/;

export interface LineInfo {
  kind: LineKind;
  /** ลำดับวรรค (นับเฉพาะบรรทัดที่ไม่ใช่อนุมาตรา) — เฉพาะ kind = 'para' */
  paraNo?: number;
}

export function classifyLines(lines: string[]): { infos: LineInfo[]; paraCount: number } {
  let paraNo = 0;
  const infos = lines.map((line): LineInfo => {
    if (SUB_REGEX.test(line)) return { kind: 'sub' };
    if (!line.trim()) return { kind: 'sub' };
    paraNo++;
    return { kind: 'para', paraNo };
  });
  return { infos, paraCount: paraNo };
}
