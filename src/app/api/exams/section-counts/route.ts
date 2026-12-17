import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getExamCategories } from '@/lib/examCategories';
import { categoriesForLawName, isPlainSectionKey, normalizeSectionKey, parseRelatedSections, refMatchesBook } from '@/lib/examLawMatch';

// จำนวนข้อสอบที่อ้างแต่ละมาตราของกฎหมายเล่มหนึ่ง → ป้าย "ออกสอบ N ครั้ง" ในห้องสมุดกฎหมาย
export async function GET(request: Request) {
  try {
    const lawName = new URL(request.url).searchParams.get('lawName')?.trim();
    const allCategories = (await getExamCategories()).map(c => c.name);
    const bookCategories = categoriesForLawName(lawName, allCategories);
    if (bookCategories.length === 0) {
      return NextResponse.json({ success: true, counts: {} }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } });
    }

    const rows = await prisma.examQuestion.findMany({
      where: { NOT: { relatedSections: '[]' } },
      select: { category: true, relatedSections: true },
    });

    const counts: Record<string, number> = {};
    for (const q of rows) {
      const seen = new Set<string>(); // นับข้อสอบข้อเดียวต่อมาตราเดียวครั้งเดียว
      for (const ref of parseRelatedSections(q.relatedSections)) {
        const key = normalizeSectionKey(ref.section);
        if (!isPlainSectionKey(key) || seen.has(key)) continue;
        if (refMatchesBook(ref, q.category, bookCategories)) {
          seen.add(key);
          counts[key] = (counts[key] || 0) + 1;
        }
      }
    }

    return NextResponse.json(
      { success: true, counts },
      { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } },
    );
  } catch (error) {
    console.error('Error computing exam section counts:', error);
    return NextResponse.json({ success: false, counts: {} }, { status: 500 });
  }
}
