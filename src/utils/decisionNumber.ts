/**
 * เลขคำพิพากษาศาลฎีกาในฐานข้อมูลเก็บเป็น "เลข/ปี พ.ศ." เช่น 5744/2531 (คอลัมน์ decisionNumber มี unique index)
 * ถ้าผู้ใช้พิมพ์มาเป็นรูปแบบนี้ เราค้นแบบ "เท่ากับ" ผ่าน index ได้ทันที แทนการ LIKE '%…%' ทุกคอลัมน์
 */

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';

function toArabicDigits(text: string): string {
  return text.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)));
}

// คำนำหน้าที่คนมักพิมพ์ เช่น "ฎีกาที่", "คำพิพากษาศาลฎีกาที่", "เลขที่", "ฎ."
const PREFIX_RE = /^(?:(?:คำพิพากษา|ศาลฎีกา|ฎีกา|เลขที่|ฎ\.|ที่)\s*)+/;
// เลข 1-5 หลัก / ปี พ.ศ. 4 หลัก (2300-2699)
const DECISION_NUMBER_RE = /^(\d{1,5})\s*\/\s*(2[3-6]\d{2})$/;

/**
 * คืนเลขฎีกาแบบมาตรฐาน ("5744/2531") ถ้าข้อความทั้งหมดเป็นเลขฎีกาเต็มรูปแบบ มิฉะนั้นคืน null
 * รองรับเลขไทย ช่องว่างรอบเครื่องหมาย / และคำนำหน้า "ฎีกาที่" ฯลฯ
 */
export function parseDecisionNumber(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = toArabicDigits(input).trim().replace(/^["“”']+|["“”']+$/g, '').replace(PREFIX_RE, '').trim();
  const match = DECISION_NUMBER_RE.exec(text);
  if (!match) return null;
  return `${parseInt(match[1], 10)}/${match[2]}`;
}
