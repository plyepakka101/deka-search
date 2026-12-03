import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// โหลดกฎหมาย "รายเล่ม" (มีเนื้อหา) — ใช้กับห้องสมุดกฎหมายเพื่อไม่ต้องโหลดทุกเล่มพร้อมกัน
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    // v = เวอร์ชัน (updatedAt) ของเล่ม: ถ้าเนื้อหาเปลี่ยน URL ก็เปลี่ยน จึงแคชได้ยาว
    const versioned = Boolean(searchParams.get('v'));

    const book = await prisma.lawBook.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        abbreviation: true,
        color: true,
        description: true,
        sourceUrl: true,
        lastUpdated: true,
        createdAt: true,
        updatedAt: true,
        content: true,
      },
    });

    if (!book) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    return NextResponse.json(book, {
      headers: {
        'Cache-Control': versioned
          ? 'public, max-age=31536000, immutable'
          : 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (error) {
    console.error('Failed to fetch law book:', error);
    return NextResponse.json({ error: 'Failed to fetch law book' }, { status: 500 });
  }
}
