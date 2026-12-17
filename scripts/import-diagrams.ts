/**
 * CLI script to import law section diagrams JSON (exported from Law Diagram Studio)
 * into the LawDiagram table in Turso/SQLite.
 *
 * Usage:
 *   npx tsx scripts/import-diagrams.ts --list
 *   npx tsx scripts/import-diagrams.ts <bookId> <path-to-diagrams.json> [--replace]
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { sanitizeDiagramItem, LawSectionDiagram } from '../src/lib/lawDiagram';

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('Usage:');
    console.log('  npx tsx scripts/import-diagrams.ts --list');
    console.log('  npx tsx scripts/import-diagrams.ts <bookId> <path-to-diagrams.json> [--replace]');
    process.exit(0);
  }

  if (args.includes('--list')) {
    const books = await prisma.lawBook.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, abbreviation: true },
    });
    const counts = await prisma.lawDiagram.groupBy({
      by: ['bookId'],
      _count: { _all: true },
    });
    const countMap = new Map(counts.map((c) => [c.bookId, c._count._all]));

    console.log('Available LawBooks:');
    for (const b of books) {
      const cnt = countMap.get(b.id) || 0;
      console.log(`  ${b.id}  |  [${b.abbreviation}] ${b.name}  (diagrams: ${cnt})`);
    }
    process.exit(0);
  }

  const bookId = args[0];
  const filePath = args[1];
  const replaceMode = args.includes('--replace');

  if (!bookId || !filePath) {
    console.error('Error: Missing <bookId> or <path-to-diagrams.json>');
    process.exit(1);
  }

  const book = await prisma.lawBook.findUnique({
    where: { id: bookId },
    select: { id: true, name: true },
  });
  if (!book) {
    console.error(`Error: LawBook "${bookId}" not found. Run with --list to see valid bookIds.`);
    process.exit(1);
  }

  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`Error: File not found: ${resolvedPath}`);
    process.exit(1);
  }

  const rawText = fs.readFileSync(resolvedPath, 'utf-8');
  const parsed = JSON.parse(rawText);
  const rawItems = Array.isArray(parsed) ? parsed : [parsed];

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
    console.error('Error: No valid diagram entries found in JSON.');
    process.exit(1);
  }

  console.log(`Importing ${validList.length} diagrams into "${book.name}" (${bookId})...`);
  if (replaceMode) {
    const deleted = await prisma.lawDiagram.deleteMany({ where: { bookId } });
    console.log(`Cleared ${deleted.count} existing diagrams (--replace mode).`);
  }

  const CHUNK_SIZE = 50;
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
    console.log(`  Progress: ${imported}/${validList.length}`);
  }

  const totalInBook = await prisma.lawDiagram.count({ where: { bookId } });
  console.log(`Done! Imported: ${imported}, Skipped: ${skipped}, Total in book: ${totalInBook}`);
}

main()
  .catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
