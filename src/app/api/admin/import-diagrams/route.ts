import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { sanitizeDiagramItem, LawSectionDiagram } from '@/lib/lawDiagram';

const MAX_IMPORT_ITEMS = 3000;
const CHUNK_SIZE = 50;

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const bookId = typeof body?.bookId === 'string' ? body.bookId.trim() : '';
    const mode = body?.mode === 'replace' ? 'replace' : 'upsert';
    const rawItems = Array.isArray(body?.diagrams)
      ? body.diagrams
      : body?.diagram
      ? [body.diagram]
      : null;

    if (!bookId) {
      return NextResponse.json({ success: false, error: 'กรุณาเลือกเล่มกฎหมาย (bookId)' }, { status: 400 });
    }

    const book = await prisma.lawBook.findUnique({
      where: { id: bookId },
      select: { id: true, name: true },
    });
    if (!book) {
      return NextResponse.json({ success: false, error: `ไม่พบเล่มกฎหมายรหัส "${bookId}" ในระบบ` }, { status: 404 });
    }

    if (!rawItems || rawItems.length === 0) {
      return NextResponse.json({ success: false, error: 'ไม่พบรายการแผนผังในไฟล์ JSON' }, { status: 400 });
    }
    if (rawItems.length > MAX_IMPORT_ITEMS) {
      return NextResponse.json(
        { success: false, error: `นำเข้าได้สูงสุด ${MAX_IMPORT_ITEMS} มาตราต่อครั้ง` },
        { status: 400 }
      );
    }

    // Deduplicate by normalized sectionNumber (last wins)
    const validMap = new Map<string, LawSectionDiagram>();
    let skipped = 0;
    for (const item of rawItems) {
      const clean = sanitizeDiagramItem(item);
      if (!clean) {
        skipped++;
        continue;
      }
      validMap.set(clean.sectionNumber, clean);
    }

    const validList = Array.from(validMap.values());
    if (validList.length === 0) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการแผนผังที่ถูกต้องตามโครงสร้าง JSON' },
        { status: 400 }
      );
    }

    if (mode === 'replace') {
      await prisma.lawDiagram.deleteMany({ where: { bookId } });
    }

    let imported = 0;
    for (let i = 0; i < validList.length; i += CHUNK_SIZE) {
      const chunk = validList.slice(i, i + CHUNK_SIZE);
      await prisma.$transaction(
        chunk.map((item) => {
          const payload = JSON.stringify({ paragraphs: item.paragraphs });
          return prisma.lawDiagram.upsert({
            where: {
              bookId_sectionNumber: {
                bookId,
                sectionNumber: item.sectionNumber,
              },
            },
            update: {
              title: item.title || null,
              data: payload,
              updatedAt: new Date(),
            },
            create: {
              bookId,
              sectionNumber: item.sectionNumber,
              title: item.title || null,
              data: payload,
            },
            select: { id: true },
          });
        })
      );
      imported += chunk.length;
    }

    const totalInBook = await prisma.lawDiagram.count({ where: { bookId } });

    return NextResponse.json({
      success: true,
      bookId,
      bookName: book.name,
      imported,
      skipped,
      totalInBook,
    });
  } catch (error) {
    console.error('[api/admin/import-diagrams] POST error:', error);
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการนำเข้าแผนผัง';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const bookId = searchParams.get('bookId')?.trim();
    const sectionNumber = searchParams.get('sectionNumber')?.trim();

    if (!bookId) {
      return NextResponse.json({ success: false, error: 'Missing bookId' }, { status: 400 });
    }

    if (sectionNumber) {
      await prisma.lawDiagram.deleteMany({ where: { bookId, sectionNumber } });
    } else {
      await prisma.lawDiagram.deleteMany({ where: { bookId } });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[api/admin/import-diagrams] DELETE error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถลบแผนผังได้' }, { status: 500 });
  }
}
