import { parseLaws } from '@/components/law-mate/services/lawParser';

/**
 * การนำเข้ากฎหมาย "ทั้งฉบับทับฉบับเดิม"
 *
 * บุ๊กมาร์ก/โน้ต/ไฮไลต์/ชุดท่องจำ ผูกกับ id ของมาตรา ซึ่ง parseLaws สร้างแบบคงที่เป็น
 * `${bookId}-${เลขมาตรา}` ดังนั้นถ้าอัปเดต LawBook.content ในแถวเดิม (id เดิม) บุ๊กมาร์กของ
 * มาตราที่ยังมีอยู่จะยังอยู่ครบโดยไม่ต้องย้ายข้อมูลใดๆ ไฟล์นี้มีไว้วิเคราะห์ว่ามาตราไหน
 * เพิ่ม/ลบ/แก้ไข และบุ๊กมาร์กใดจะกลายเป็น "กำพร้า" (มาตราถูกยกเลิกหรือเปลี่ยนเลข)
 */

export interface SectionChange {
  id: string;
  sectionNumber: string;
}

export interface ReplaceAnalysis {
  oldCount: number;
  newCount: number;
  added: SectionChange[];
  removed: SectionChange[];
  changed: SectionChange[];
  unchangedCount: number;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

export function analyzeReplacement(
  bookId: string,
  bookName: string,
  oldContent: string,
  newContent: string,
): ReplaceAnalysis & { newIds: Set<string> } {
  const oldSecs = parseLaws(oldContent, bookId, bookName);
  const newSecs = parseLaws(newContent, bookId, bookName);

  const oldMap = new Map(oldSecs.map(s => [s.id, s]));
  const newMap = new Map(newSecs.map(s => [s.id, s]));

  const added: SectionChange[] = [];
  const removed: SectionChange[] = [];
  const changed: SectionChange[] = [];
  let unchangedCount = 0;

  for (const [id, sec] of newMap) {
    const prev = oldMap.get(id);
    if (!prev) added.push({ id, sectionNumber: sec.sectionNumber });
    else if (normalize(prev.content) !== normalize(sec.content)) changed.push({ id, sectionNumber: sec.sectionNumber });
    else unchangedCount++;
  }
  for (const [id, sec] of oldMap) {
    if (!newMap.has(id)) removed.push({ id, sectionNumber: sec.sectionNumber });
  }

  return {
    oldCount: oldMap.size,
    newCount: newMap.size,
    added,
    removed,
    changed,
    unchangedCount,
    newIds: new Set(newMap.keys()),
  };
}

/** เลือกเฉพาะบุ๊กมาร์กที่ id มาตราไม่อยู่ในฉบับใหม่ */
export function findOrphans<T extends { sectionId: string }>(rows: T[], newIds: Set<string>): T[] {
  return rows.filter(r => !newIds.has(r.sectionId));
}
