export const EXAM_CATEGORIES = [
  "ประมวลกฎหมายแพ่งและพาณิชย์",
  "ประมวลกฎหมายอาญา",
  "ประมวลกฎหมายวิธีพิจารณาความแพ่ง",
  "ประมวลกฎหมายวิธีพิจารณาความอาญา",
  "พระธรรมนูญศาลยุติธรรม",
  "พระราชบัญญัติล้มละลาย พ.ศ. 2483",
  "รัฐธรรมนูญแห่งราชอาณาจักรไทย",
  "พยานแพ่ง",
  "พยานอาญา",
  "พระราชบัญญัติจัดตั้งศาลแขวงและวิธีพิจารณาความอาญาในศาลแขวง พ.ศ. 2499",
  "อื่นๆ",
] as const;

/** หมวดสำรองสำหรับข้อสอบที่ตรวจไม่พบกฎหมาย — ให้แอดมินตรวจและย้ายไปหมวดที่ถูกต้อง */
export const UNCATEGORIZED_CATEGORY = "อื่นๆ";

/**
 * หมวดข้อสอบตั้งต้น (built-in) — แอดมินเพิ่มหมวดอื่นได้เองผ่านหน้า /admin/exam-categories
 * หมวดที่แอดมินเพิ่มจะถูกเก็บในตาราง ExamCategoryDef และรวมกับรายการนี้ที่ GET /api/exams/categories
 */
export const DEFAULT_EXAM_CATEGORIES: readonly string[] = EXAM_CATEGORIES;

export type ExamCategory = string;

export interface ParsedExamQuestion {
  questionNumber: string;
  title: string;
  facts: string;
  prompt: string;
  officialAnswer: string;
  examDate?: string;
  examYear?: number;
  category: string;
  keyIssues: string[];
  relatedSections: { law?: string; section: string; rawText: string }[];
  relatedDekas: string[];
}

export interface ParsedExamCollection {
  title: string;
  category: string;
  year?: number;
  description?: string;
  source?: string;
  questions: ParsedExamQuestion[];
}

/**
 * Normalizes Thai digits to Arabic digits
 */
export function thaiDigitsToArabic(str: string): string {
  const thaiNumerals = ['๐', '๑', '๒', '๓', '๔', '๕', '๖', '๗', '๘', '๙'];
  return str.replace(/[๐-๙]/g, (ch) => thaiNumerals.indexOf(ch).toString());
}

/**
 * Extracts cited Supreme Court decisions (e.g. "5744/2531", "5597-5598/2545")
 */
export function extractDekaCitations(text: string): string[] {
  const normalized = thaiDigitsToArabic(text);
  const regex = /(?:คำพิพากษาศาลฎีกาที่|เทียบคำพิพากษาศาลฎีกาที่|คำสั่งคำร้องศาลฎีกาที่|คำสั่งศาลฎีกาที่|ฎีกาที่)\s*([0-9]+(?:\s*[-–]\s*[0-9]+)?\s*[/]\s*[0-9]{4})/g;
  
  const matches: string[] = [];
  let match;
  while ((match = regex.exec(normalized)) !== null) {
    let dekaNum = match[1].replace(/\s+/g, '');
    if (!matches.includes(dekaNum)) {
      matches.push(dekaNum);
    }
  }

  // Also catch simple patterns like "5744/2531" in parentheses if preceded by law context
  const parenRegex = /\(([0-9]+(?:\s*[-–]\s*[0-9]+)?\s*[/]\s*25[0-9]{2})\)/g;
  while ((match = parenRegex.exec(normalized)) !== null) {
    let dekaNum = match[1].replace(/\s+/g, '');
    if (!matches.includes(dekaNum)) {
      matches.push(dekaNum);
    }
  }

  return matches;
}

/**
 * Extracts cited law sections
 */
export function extractSectionCitations(text: string): { law?: string; section: string; rawText: string }[] {
  const normalized = thaiDigitsToArabic(text);
  const results: { law?: string; section: string; rawText: string }[] = [];

  // Match pattern: "มาตรา 90/12 (9)" or "มาตรา 6, 95"
  const secRegex = /(?:มาตรา|ม\.)\s*([0-9]+(?:[/][0-9]+)?(?:\s*(?:ทวิ|ตรี|จัตวา|เบญจ|ฉ|สัตต|อัฏฐ|นว|ทศ))?(?:\s*(?:วรรค|อนุ|วงเล็บ|\([0-9]+\)|[0-9]+))*)/g;
  
  let match;
  while ((match = secRegex.exec(normalized)) !== null) {
    const rawSection = match[1].trim();
    // find surrounding law if nearby
    const surroundingStart = Math.max(0, match.index - 50);
    const surrounding = text.substring(surroundingStart, match.index);
    let lawFound: string | undefined = undefined;

    if (surrounding.includes('ล้มละลาย')) lawFound = 'พ.ร.บ.ล้มละลาย';
    else if (surrounding.includes('วิธีพิจารณาความแพ่ง') || surrounding.includes('วิ.แพ่ง')) lawFound = 'ป.วิ.พ.';
    else if (surrounding.includes('วิธีพิจารณาความอาญา') || surrounding.includes('วิ.อาญา')) lawFound = 'ป.วิ.อ.';
    else if (surrounding.includes('แพ่งและพาณิชย์') || surrounding.includes('ป.พ.พ.')) lawFound = 'ป.พ.พ.';
    else if (surrounding.includes('อาญา') || surrounding.includes('ป.อ.')) lawFound = 'ป.อ.';
    else if (surrounding.includes('รัฐธรรมนูญ')) lawFound = 'รัฐธรรมนูญ';
    else if (surrounding.includes('พระธรรมนูญศาล')) lawFound = 'พระธรรมนูญศาลยุติธรรม';

    const cleanSec = rawSection.split(/[\s,]+/)[0];
    if (cleanSec && !results.some(r => r.section === cleanSec && r.law === lawFound)) {
      results.push({
        law: lawFound,
        section: cleanSec,
        rawText: `มาตรา ${rawSection}`
      });
    }
  }

  return results;
}

/**
 * Extracts key issues (ประเด็นข้อกฎหมาย) from answer for Self-Evaluation checklist
 * Preserves the full text of each issue without truncating with "..."
 */
export function extractKeyIssues(answer: string): string[] {
  const issues: string[] = [];
  if (!answer || !answer.trim()) return issues;

  // 1. Check for sub-points like (ก), (ข), (ค) or (1), (2), (3) or 1., 2.
  const subPoints = answer.split(/(?=(?:^|\n)\s*(?:\([ก-ฮa-z0-9]+\)|\d+\.))/g);
  if (subPoints.length > 1) {
    for (const p of subPoints) {
      const clean = p
        .trim()
        .replace(/^(?:\([ก-ฮa-z0-9]+\)|\d+\.)\s*/, '')
        .replace(/\n+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (clean.length > 10) {
        issues.push(clean);
      }
    }
  }

  // 2. If no subpoints, split by paragraphs (full text, no truncation)
  if (issues.length === 0) {
    const paragraphs = answer
      .split('\n')
      .map(p => p.trim())
      .filter(p => p.length > 20);
    for (const para of paragraphs) {
      issues.push(para);
    }
  }

  // Fallback if still empty
  if (issues.length === 0 && answer.trim()) {
    issues.push('วินิจฉัยหลักกฎหมายและผลทางคดีตามข้อเท็จจริง');
  }

  return issues;
}

/**
 * Resolves full untruncated key issues for legacy exam questions whose stored
 * keyIssues were truncated with "..." by an earlier parser version.
 */
export function resolveFullKeyIssues(
  storedIssues: unknown,
  officialAnswer?: string | null
): string[] {
  const list = Array.isArray(storedIssues)
    ? storedIssues.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  const hasTruncated = list.some(item => item.trim().endsWith('...'));
  if ((list.length === 0 || hasTruncated) && officialAnswer && officialAnswer.trim()) {
    const fullIssues = extractKeyIssues(officialAnswer);
    if (fullIssues.length > 0) return fullIssues;
  }

  return list;
}

/**
 * Main parser function: parses raw exam text into a collection of questions
 */
/** บรรทัดที่ขึ้นต้นด้วย ธงคำตอบ / แนวคำตอบ / คำตอบ — ใช้ทั้งแยกคำถามออกจากธงคำตอบ และบอกว่าข้อนั้น "จบแล้ว" */
const ANSWER_MARKER_REGEX = /(?:^|\n)\s*(?:ธงคำตอบ|แนวคำตอบ|คำตอบ)\s*[:\-—]?\s*/;
const PROMPT_MARKER_REGEX = /ให้วินิจฉัยว่า/;

export function parseExamText(
  rawText: string, 
  defaultCategory: string = "พระราชบัญญัติล้มละลาย พ.ศ. 2483",
  collectionTitleHint: string = ""
): ParsedExamCollection {
  const normalized = thaiDigitsToArabic(rawText).replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  // Detect main title
  let title = collectionTitleHint.trim();
  if (!title) {
    for (const line of lines.slice(0, 5)) {
      const trimmed = line.trim();
      if (trimmed.startsWith('คำถามข้อ') || trimmed.startsWith('ข้อสอบ')) {
        title = trimmed;
        break;
      }
    }
  }
  if (!title) {
    title = `ชุดข้อสอบ ${defaultCategory}`;
  }

  // Split questions based on patterns like "7.1 ", "7.2 ", "ข้อ 1", "ข้อ 7"
  // Look for question delimiters
  const questionSplits: { header: string; content: string }[] = [];
  
  // Regex matches start of question e.g. "7.1 ", "ข้อ 7.1", "คำถามข้อ 7\n7.1"
  // รองรับบรรทัดที่มีย่อหน้านำหน้า (เว้นวรรค/แท็บ) และเลขข้อที่มีจุด/วงเล็บปิดต่อท้าย เช่น "ข้อ 1." "ข้อ 2)"
  const regexQuestionStart = /(?:^|\n)[ \t\u00a0\u3000]*(?:(?:คำถาม(?:ข้อ\s*[0-9]+(?:\.[0-9]+)?)?)|(?:ข้อ\s*[0-9]+(?:\.[0-9]+)?)|(?:[0-9]+\.[0-9]+))\s*[.):]?\s+/g;
  
  const matches: { index: number; text: string }[] = [];
  let m;
  while ((m = regexQuestionStart.exec(normalized)) !== null) {
    matches.push({ index: m.index, text: m[0].trim() });
  }

  if (matches.length > 0) {
    const chunks = matches.map((match, i) => ({
      header: match.text,
      content: normalized
        .substring(match.index, i + 1 < matches.length ? matches[i + 1].index : normalized.length)
        .trim(),
    }));

    if (!ANSWER_MARKER_REGEX.test(normalized)) {
      // ไม่มี "ธงคำตอบ" เลย (ไฟล์มีแต่โจทย์) — ใช้เลขข้อ/คำว่า "คำถาม" เป็นตัวแบ่ง
      questionSplits.push(...chunks);
    } else {
      // โครงสร้าง 1 ข้อ = โจทย์ → "ให้วินิจฉัยว่า" → "ธงคำตอบ" → (ข้อถัดไป)
      // ข้อหนึ่งจบได้เฉพาะหลังผ่าน "ธงคำตอบ" แล้ว ข้อใหม่คือ "คำถาม"/เลขข้อแรกที่พบหลังจากนั้น
      // เลขข้อ/ "ข้อ 1" "ข้อ 2" ที่โผล่ก่อนถึงธงคำตอบ ถือเป็นส่วนหนึ่งของโจทย์ ไม่ใช่ข้อใหม่
      for (const chunk of chunks) {
        const prev = questionSplits[questionSplits.length - 1];
        if (prev && !ANSWER_MARKER_REGEX.test(prev.content)) {
          prev.content += '\n' + chunk.content;
        } else {
          questionSplits.push({ ...chunk });
        }
      }

      // กันเศษที่ไม่ใช่ข้อสอบจริง (ไม่มีทั้ง "ให้วินิจฉัยว่า" และ "ธงคำตอบ") — รวมกลับเข้าข้อก่อนหน้า
      const validated: { header: string; content: string }[] = [];
      for (const q of questionSplits) {
        const looksLikeQuestion = ANSWER_MARKER_REGEX.test(q.content) || PROMPT_MARKER_REGEX.test(q.content);
        const prev = validated[validated.length - 1];
        if (!looksLikeQuestion && prev) {
          prev.content += '\n' + q.content;
        } else {
          validated.push(q);
        }
      }
      questionSplits.length = 0;
      questionSplits.push(...validated);
    }
  } else {
    // If no numbered pattern found, treat the whole text as 1 question
    questionSplits.push({
      header: '1',
      content: normalized
    });
  }

  const questions: ParsedExamQuestion[] = [];
  let detectedYear: number | undefined = undefined;

  for (const item of questionSplits) {
    const chunk = item.content;
    
    // Split into question vs answer using "ธงคำตอบ" or "แนวคำตอบ" or "คำตอบ"
    const parts = chunk.split(ANSWER_MARKER_REGEX);

    let questionPart = parts[0]?.trim() || '';
    let answerPart = parts.length > 1 ? parts.slice(1).join('\nธงคำตอบ ').trim() : '';

    // Extract Question Number (e.g. "7.1", "7.2")
    let qNum = item.header.replace(/^(?:คำถามข้อ|ข้อ)\s*/, '').replace(/[.):]+$/, '').trim();
    const subNumMatch = chunk.match(/(?:^|\n)\s*([0-9]+\.[0-9]+)\s+/);
    if (subNumMatch) {
      qNum = subNumMatch[1];
    } else if (!qNum || qNum === '1') {
      const firstNumMatch = questionPart.match(/^([0-9]+(?:\.[0-9]+)?)/);
      if (firstNumMatch) {
        qNum = firstNumMatch[1];
      }
    }

    // Extract exam date & year from parenthesis at the end of question or answer
    // e.g. "(ข้อสอบวันอาทิตย์ที่ 2 มิถุนายน 2545)"
    let examDate: string | undefined = undefined;
    let examYear: number | undefined = undefined;

    const dateMatch = questionPart.match(/\(([^)]*สอบ[^)]*)\)/);
    if (dateMatch) {
      examDate = dateMatch[1].trim();
      const yearMatch = examDate.match(/\b(25[0-9]{2})\b/);
      if (yearMatch) {
        examYear = parseInt(yearMatch[1], 10);
        if (!detectedYear) detectedYear = examYear;
      }
    }

    // Extract Prompt ("ให้วินิจฉัยว่า...")
    let prompt = '';
    let facts = questionPart;

    const promptMatch = questionPart.match(/(ให้วินิจฉัยว่า[\s\S]*?)(?:\([^\)]*สอบ[^\)]*\)|$)/);
    if (promptMatch) {
      prompt = promptMatch[1].trim();
      facts = questionPart.substring(0, promptMatch.index).trim();
    } else {
      prompt = 'ให้วินิจฉัยข้อกฎหมายตามข้อเท็จจริงข้างต้น';
    }

    // Clean up facts: remove leading headers e.g. "คำถามข้อ 7", "7.1"
    facts = facts
      .replace(/^คำถาม(?:ข้อ\s*[0-9]+(?:\.[0-9]+)?)?\s*[.):]?\s*/i, '')
      .replace(/^[0-9]+\.[0-9]+\s*/, '')
      .replace(/^ข้อ\s*[0-9]+(?:\.[0-9]+)?\s*[.):]?\s*/i, '')
      .trim();

    // Citations & Issues
    const relatedDekas = extractDekaCitations(answerPart);
    const relatedSections = extractSectionCitations(answerPart);
    const keyIssues = extractKeyIssues(answerPart);

    // Create a concise title
    let questionTitle = '';
    if (facts) {
      const firstLine = facts.split('\n')[0].trim();
      questionTitle = firstLine.length > 60 ? firstLine.substring(0, 57) + '...' : firstLine;
    }

    questions.push({
      questionNumber: qNum || `ข้อ ${questions.length + 1}`,
      title: questionTitle,
      facts,
      prompt,
      officialAnswer: answerPart,
      examDate,
      examYear,
      category: defaultCategory,
      keyIssues,
      relatedSections,
      relatedDekas
    });
  }

  return {
    title,
    category: defaultCategory,
    year: detectedYear,
    questions
  };
}


// -------------------------------------------------------------
// Auto-categorization (จัดหมวดอัตโนมัติจากกฎหมายที่อ้างในข้อสอบ)
// -------------------------------------------------------------

/** รูปแบบชื่อกฎหมาย/ชื่อย่อ ที่ใช้ตรวจหมวดตั้งต้น (ไม่ครอบคลุมหมวดพยานแพ่ง/พยานอาญา ซึ่งเป็นหมวดตามเนื้อหา) */
const BUILTIN_CATEGORY_PATTERNS: Record<string, RegExp[]> = {
  "ประมวลกฎหมายแพ่งและพาณิชย์": [/ประมวลกฎหมายแพ่งและพาณิชย์/, /ป\.\s?พ\.\s?พ\./, /ประมวลแพ่งและพาณิชย์/],
  "ประมวลกฎหมายอาญา": [/ประมวลกฎหมายอาญา/, /ป\.\s?อ\./, /ประมวลอาญา/],
  "ประมวลกฎหมายวิธีพิจารณาความแพ่ง": [/ประมวลกฎหมายวิธีพิจารณาความแพ่ง/, /ป\.\s?วิ\.\s?พ\./, /ป\.\s?วิ\.\s?แพ่ง/],
  "ประมวลกฎหมายวิธีพิจารณาความอาญา": [/ประมวลกฎหมายวิธีพิจารณาความอาญา/, /ป\.\s?วิ\.\s?อ\./, /ป\.\s?วิ\.\s?อาญา/],
  "พระธรรมนูญศาลยุติธรรม": [/พระธรรมนูญศาลยุติธรรม/, /พ\.\s?ร\.\s?ธ\./],
  "พระราชบัญญัติล้มละลาย พ.ศ. 2483": [/พระราชบัญญัติล้มละลาย/, /พ\.\s?ร\.\s?บ\.\s?ล้มละลาย/],
  "รัฐธรรมนูญแห่งราชอาณาจักรไทย": [/รัฐธรรมนูญ/],
  "พระราชบัญญัติจัดตั้งศาลแขวงและวิธีพิจารณาความอาญาในศาลแขวง พ.ศ. 2499": [
    /จัดตั้งศาลแขวง/,
    /พ\.\s?ร\.\s?บ\.\s?ศาลแขวง/,
  ],
};

function compactText(text: string): string {
  return thaiDigitsToArabic(text).replace(/\s+/g, '');
}

/** ตัดคำนำหน้า/ปี พ.ศ. ออกจากชื่อหมวด เพื่อใช้จับคู่ชื่อกฎหมายของหมวดที่แอดมินเพิ่มเอง */
function categoryCoreName(category: string): string {
  return compactText(category)
    .replace(/^(พระราชบัญญัติ|พ\.ร\.บ\.|ประมวลกฎหมาย|พระราชกำหนด|พ\.ร\.ก\.)/, '')
    .replace(/^จัดตั้ง/, '')
    .replace(/พ\.ศ\.?\d{4}$/, '');
}

/**
 * ตรวจว่าข้อสอบอ้างถึงกฎหมายฉบับใดบ้าง คืนชื่อหมวดทุกหมวดที่ตรง (ตามลำดับของ categories)
 * ถ้าไม่พบเลย คืน [UNCATEGORIZED_CATEGORY]
 */
export function detectExamCategories(text: string, categories: readonly string[]): string[] {
  const compact = compactText(text);
  const found: string[] = [];

  for (const cat of categories) {
    if (cat === UNCATEGORIZED_CATEGORY) continue;

    const patterns = BUILTIN_CATEGORY_PATTERNS[cat];
    let matched = false;
    if (patterns) {
      matched = patterns.some((re) => re.test(compact));
    } else {
      const core = categoryCoreName(cat);
      matched = core.length >= 4 && compact.includes(core);
    }
    if (matched) found.push(cat);
  }

  return found.length > 0 ? found : [UNCATEGORIZED_CATEGORY];
}

/** ลายนิ้วมือของข้อสอบ ใช้ตรวจข้อซ้ำ: เทียบข้อเท็จจริง+คำถาม โดยไม่สนช่องว่าง เครื่องหมาย และเลขไทย/อารบิก */
export function examFingerprint(facts: string, prompt: string): string {
  return thaiDigitsToArabic(`${facts}|${prompt}`)
    .toLowerCase()
    .replace(/[\s\u200b.,;:!?()\[\]{}"'“”‘’\-–—_/\\]+/g, '');
}

/** เปรียบเทียบเลขข้อแบบธรรมชาติ เช่น 7.2 < 7.10 */
export function compareQuestionNumbers(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10));
  const pb = b.split('.').map((x) => parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number.isNaN(pa[i]) ? -1 : pa[i] ?? -1;
    const y = Number.isNaN(pb[i]) ? -1 : pb[i] ?? -1;
    if (x !== y) return x - y;
  }
  return a.localeCompare(b, 'th');
}
