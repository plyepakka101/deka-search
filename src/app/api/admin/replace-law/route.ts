import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { analyzeReplacement, findOrphans } from '@/lib/lawReplace';

const MAX_LAW_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const LIST_LIMIT = 300;

interface BookmarkRef {
  sectionId: string;
  sectionNumber: string;
  kind: 'note' | 'memorize';
}

/** รวบรวมบุ๊กมาร์กฝั่งแอดมินในฐานข้อมูลที่ผูกกับกฎหมายเล่มนี้ */
async function collectBookmarks(bookId: string): Promise<BookmarkRef[]> {
  const prefix = `${bookId}-`;
  const notes: { id: string; sectionNumber: string }[] = await prisma.adminImportantSection.findMany({
    where: { OR: [{ bookId }, { id: { startsWith: prefix } }] },
    select: { id: true, sectionNumber: true },
  });
  const memo: { sectionId: string; sectionNumber: string | null }[] = await prisma.adminMemorizeItem.findMany({
    where: { OR: [{ bookId }, { sectionId: { startsWith: prefix } }] },
    select: { sectionId: true, sectionNumber: true },
  });
  const out: BookmarkRef[] = [];
  for (const n of notes) out.push({ sectionId: n.id, sectionNumber: n.sectionNumber, kind: 'note' });
  for (const m of memo) out.push({ sectionId: m.sectionId, sectionNumber: m.sectionNumber ?? m.sectionId, kind: 'memorize' });
  return out;
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const bookId = formData.get('bookId') as string | null;
    const mode = (formData.get('mode') as string | null) === 'apply' ? 'apply' : 'preview';
    const confirmShrink = formData.get('confirmShrink') === 'true';
    const sourceUrl = formData.get('sourceUrl') as string | null;

    if (!file || !bookId) {
      return NextResponse.json({ error: 'กรุณาเลือกกฎหมายและไฟล์ที่ต้องการนำเข้า' }, { status: 400 });
    }
    if (file.size > MAX_LAW_FILE_SIZE) {
      return NextResponse.json({ error: 'ขนาดไฟล์ใหญ่เกินไป (จำกัดไม่เกิน 10MB)' }, { status: 413 });
    }
    if (sourceUrl && sourceUrl.length > 2000) {
      return NextResponse.json({ error: 'ลิงก์ที่มายาวเกินไป (ไม่เกิน 2,000 ตัวอักษร)' }, { status: 400 });
    }

    const newContent = await file.text();
    if (!newContent.trim()) {
      return NextResponse.json({ error: 'ไฟล์ที่อัปโหลดว่างเปล่า' }, { status: 400 });
    }

    const book = await prisma.lawBook.findUnique({ where: { id: bookId } });
    if (!book) {
      return NextResponse.json({ error: 'ไม่พบกฎหมายฉบับที่ต้องการแทนที่' }, { status: 404 });
    }

    const analysis = analyzeReplacement(book.id, book.name, book.content, newContent);
    if (analysis.newCount === 0) {
      return NextResponse.json(
        { error: 'ไม่พบ "มาตรา" ในไฟล์ใหม่ จึงไม่ดำเนินการ (ตรวจสอบรูปแบบไฟล์ เช่น บรรทัดต้องขึ้นต้นด้วย "มาตรา ๑")' },
        { status: 400 },
      );
    }

    const bookmarks = await collectBookmarks(book.id);
    const orphans = findOrphans(bookmarks, analysis.newIds);
    const shrinkWarning = analysis.oldCount > 0 && analysis.newCount < analysis.oldCount * 0.5;

    const summary = {
      bookName: book.name,
      oldCount: analysis.oldCount,
      newCount: analysis.newCount,
      addedCount: analysis.added.length,
      removedCount: analysis.removed.length,
      changedCount: analysis.changed.length,
      unchangedCount: analysis.unchangedCount,
      added: analysis.added.slice(0, LIST_LIMIT),
      removed: analysis.removed.slice(0, LIST_LIMIT),
      changed: analysis.changed.slice(0, LIST_LIMIT),
      bookmarkTotal: bookmarks.length,
      bookmarkKept: bookmarks.length - orphans.length,
      orphans: orphans.slice(0, LIST_LIMIT),
      orphanCount: orphans.length,
      shrinkWarning,
    };

    if (mode === 'preview') {
      return NextResponse.json({ success: true, mode, ...summary });
    }

    if (shrinkWarning && !confirmShrink) {
      return NextResponse.json(
        { error: 'ไฟล์ใหม่มีจำนวนมาตราน้อยกว่าฉบับเดิมเกินครึ่ง กรุณายืนยันอีกครั้งว่าต้องการแทนที่', needsConfirm: true, ...summary },
        { status: 409 },
      );
    }

    // อัปเดตแถวเดิม (id เดิม) เพื่อให้ id มาตรา → บุ๊กมาร์กทั้งหมดยังอยู่ครบ
    // ไม่ลบ/แก้ไขแถวบุ๊กมาร์กใดๆ แม้เป็นมาตราที่ฉบับใหม่ไม่มี (เผื่อกู้คืนหรือแก้เลขภายหลัง)
    const updated = await prisma.lawBook.update({
      where: { id: book.id },
      data: {
        content: newContent,
        lastUpdated: new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' }),
        ...(sourceUrl && sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
      },
      select: { id: true, name: true },
    });

    revalidatePath('/api/laws/books');
    revalidatePath('/laws');
    revalidatePath('/search/law');

    return NextResponse.json({ success: true, mode, book: updated, ...summary });
  } catch (error) {
    console.error('Failed to replace law:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
