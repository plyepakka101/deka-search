import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getExamCategories } from '@/lib/examCategories';
import { categoriesForLawName, isPlainSectionKey, normalizeSectionKey, parseRelatedSections, refMatchesBook } from '@/lib/examLawMatch';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const section = searchParams.get('section')?.trim();
    const lawName = searchParams.get('lawName')?.trim();

    if (!section) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุเลขมาตรา (section)' }, { status: 400 });
    }

    // เลขมาตราแบบอารบิก เช่น "420", "90/12" (ตัวบทอาจเป็นเลขไทย)
    const cleanSection = normalizeSectionKey(section);
    if (!isPlainSectionKey(cleanSection)) {
      return NextResponse.json({ success: true, section: cleanSection, count: 0, questions: [] });
    }

    // กฎหมายเล่มนี้ตรงกับหมวดข้อสอบใด (ไม่รู้จัก = ไม่แสดง เพื่อไม่ให้ปนกับเลขมาตราของกฎหมายอื่น)
    const allCategories = (await getExamCategories()).map(c => c.name);
    const bookCategories = categoriesForLawName(lawName, allCategories);
    if (bookCategories.length === 0) {
      return NextResponse.json({ success: true, section: cleanSection, count: 0, questions: [] });
    }

    // ค้นแบบตรงตัว (`"section":"420"` ไม่ชนกับ 1420 หรือ 42) แล้วกรองตามกฎหมายอีกชั้น
    const candidates = await prisma.examQuestion.findMany({
      where: { relatedSections: { contains: `"section":"${cleanSection}"` } },
      include: {
        collection: {
          select: {
            title: true,
            source: true,
            year: true
          }
        }
      },
      orderBy: [
        { examYear: 'desc' },
        { questionNumber: 'asc' }
      ],
      take: 200
    });
    const questions = candidates
      .filter((q: (typeof candidates)[number]) => parseRelatedSections(q.relatedSections).some(
        r => normalizeSectionKey(r.section) === cleanSection && refMatchesBook(r, q.category, bookCategories),
      ))
      .slice(0, 20);

    // Parse JSON metadata for frontend consumption
    const formatted = questions.map((q: (typeof candidates)[number]) => {
      let keyIssues: string[] = [];
      let relatedDekas: string[] = [];
      let relatedSections: any[] = [];
      try { keyIssues = JSON.parse(q.keyIssues || '[]'); } catch (e) {}
      try { relatedDekas = JSON.parse(q.relatedDekas || '[]'); } catch (e) {}
      try { relatedSections = JSON.parse(q.relatedSections || '[]'); } catch (e) {}

      return {
        id: q.id,
        questionNumber: q.questionNumber,
        title: q.title,
        category: q.category,
        examYear: q.examYear,
        factsPreview: q.facts ? q.facts.substring(0, 160) + '...' : '',
        prompt: q.prompt,
        collectionTitle: q.collection?.title || '',
        collectionSource: q.collection?.source || '',
        keyIssuesCount: keyIssues.length,
        relatedDekasCount: relatedDekas.length,
        relatedDekas,
        relatedSections
      };
    });

    return NextResponse.json({
      success: true,
      section: cleanSection,
      count: formatted.length,
      questions: formatted
    });
  } catch (error: any) {
    console.error('Error fetching exams by law section:', error);
    return NextResponse.json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อสอบ' }, { status: 500 });
  }
}
