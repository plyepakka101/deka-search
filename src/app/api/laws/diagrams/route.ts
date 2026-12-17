import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { LawSectionDiagram } from '@/lib/lawDiagram';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const bookId = searchParams.get('bookId')?.trim();

    if (!bookId) {
      // Return counts per bookId (useful for admin overview)
      const grouped = await prisma.lawDiagram.groupBy({
        by: ['bookId'],
        _count: { _all: true },
      });
      const counts: Record<string, number> = {};
      for (const g of grouped) {
        counts[g.bookId] = g._count._all;
      }
      return NextResponse.json({ success: true, counts });
    }

    const rows = await prisma.lawDiagram.findMany({
      where: { bookId },
      select: {
        sectionNumber: true,
        title: true,
        data: true,
        updatedAt: true,
      },
    });

    const diagrams: Record<string, LawSectionDiagram> = {};
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.data);
        diagrams[row.sectionNumber] = {
          sectionNumber: row.sectionNumber,
          title: row.title || '',
          paragraphs: Array.isArray(parsed?.paragraphs) ? parsed.paragraphs : [],
        };
      } catch {
        // Skip corrupted JSON rows gracefully
      }
    }

    return NextResponse.json(
      {
        success: true,
        bookId,
        count: Object.keys(diagrams).length,
        diagrams,
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (error) {
    console.error('[api/laws/diagrams] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลแผนผังได้' },
      { status: 500 }
    );
  }
}
