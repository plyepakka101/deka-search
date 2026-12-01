/**
 * ตรวจความเร็วการค้นด้วยเลขฎีกากับฐานข้อมูลจริง (อ่านอย่างเดียว ไม่แก้ไขข้อมูล)
 *
 * วิธีใช้ (ในโฟลเดอร์โปรเจกต์ที่มีไฟล์ .env ซึ่งมี DATABASE_URL / TURSO_AUTH_TOKEN):
 *   node scripts/check_search_speed.js              # ใช้เลขฎีกาตัวอย่างจากฐานข้อมูลเอง
 *   node scripts/check_search_speed.js 5744/2531    # ระบุเลขฎีกาที่จะทดสอบ
 *
 * ดูว่า (1) เครือข่ายไป Turso ช้าแค่ไหน (2) มี unique index บน decisionNumber ไหม
 * (3) การค้นตรง (วิธีใหม่) เทียบกับ LIKE 5 คอลัมน์ (วิธีเดิม) ใช้เวลาเท่าไร
 */
const { createClient } = require('@libsql/client');
require('dotenv').config();

if (!process.env.DATABASE_URL) {
  console.error('ไม่พบ DATABASE_URL — รันในโฟลเดอร์ที่มีไฟล์ .env');
  process.exit(1);
}

const client = createClient({
  url: process.env.DATABASE_URL.split('/?')[0],
  authToken: process.env.TURSO_AUTH_TOKEN,
});

async function time(fn) {
  const start = performance.now();
  const result = await fn();
  return { ms: performance.now() - start, result };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function repeat(label, times, sql, args) {
  const samples = [];
  let rows = 0;
  for (let i = 0; i < times; i++) {
    const { ms, result } = await time(() => client.execute({ sql, args }));
    samples.push(ms);
    rows = result.rows.length;
  }
  // "ครั้งแรก" คือกรณีที่ข้อมูลยังไม่อยู่ใน cache (มักเป็นตอนที่ผู้ใช้เจอว่าช้ามาก)
  console.log(
    `${label.padEnd(44)} ครั้งแรก ${samples[0].toFixed(0).padStart(6)} ms | กลาง ${median(samples).toFixed(0).padStart(6)} ms | ช้าสุด ${Math.max(...samples).toFixed(0).padStart(6)} ms | ได้ ${rows} แถว`
  );
  return Math.max(...samples);
}

async function main() {
  const rtt = await repeat('0) ส่ง SELECT 1 (เวลาไป-กลับเครือข่าย)', 5, 'SELECT 1', []);

  const count = Number((await client.execute('SELECT COUNT(*) AS n FROM "Decision"')).rows[0].n);
  console.log(`   จำนวนฎีกาในฐานข้อมูล: ${count.toLocaleString()} แถว\n`);

  // 1) index
  const indexes = (await client.execute(`PRAGMA index_list('Decision')`)).rows;
  let hasUniqueNumberIndex = false;
  console.log('1) index ของตาราง Decision:');
  for (const idx of indexes) {
    const cols = (await client.execute(`PRAGMA index_info('${String(idx.name).replace(/'/g, "''")}')`)).rows
      .map((r) => r.name)
      .join(', ');
    const unique = Number(idx.unique) === 1;
    if (unique && cols === 'decisionNumber') hasUniqueNumberIndex = true;
    console.log(`   - ${idx.name}  (${cols})${unique ? '  [UNIQUE]' : ''}`);
  }
  console.log(
    hasUniqueNumberIndex
      ? '   ✓ มี unique index บน decisionNumber\n'
      : '   ✗ ไม่พบ unique index บน decisionNumber — การค้นตรงจะยังช้า! รันคำสั่งนี้ใน Turso shell แล้วทดสอบใหม่:\n' +
          '     CREATE UNIQUE INDEX IF NOT EXISTS "Decision_decisionNumber_key" ON "Decision"("decisionNumber");\n'
  );

  // 2) เลขทดสอบ
  let sample = process.argv[2];
  if (!sample) {
    const mid = Math.floor(count / 2);
    sample = String((await client.execute({ sql: 'SELECT "decisionNumber" FROM "Decision" LIMIT 1 OFFSET ?', args: [mid] })).rows[0].decisionNumber);
  }
  const missing = '99999/2599'; // ไม่น่าจะมีในฐานข้อมูล
  console.log(`2) เลขฎีกาทดสอบ: ${sample}  |  เลขที่ไม่มีในฐานข้อมูล: ${missing}`);

  const plan = (await client.execute({ sql: 'EXPLAIN QUERY PLAN SELECT "id" FROM "Decision" WHERE "decisionNumber" = ?', args: [sample] })).rows
    .map((r) => r.detail)
    .join(' / ');
  console.log(`   แผนคิวรีของวิธีใหม่: ${plan}\n`);

  // 3) เปรียบเทียบเวลา
  console.log('3) เวลาที่ใช้ (วัดรวมเครือข่าย):');
  const NEW_SQL =
    'SELECT "id","decisionNumber","decisionYear","parties","shortSummary","law" FROM "Decision" WHERE "decisionNumber" = ? ORDER BY "decisionYear" DESC LIMIT 50';
  const OLD_SQL =
    'SELECT * FROM "Decision" WHERE ("decisionNumber" LIKE ? OR "parties" LIKE ? OR "shortSummary" LIKE ? OR "longSummary" LIKE ? OR "law" LIKE ?) ORDER BY "decisionYear" DESC LIMIT 50';
  const like = (v) => `%${v}%`;

  const newHit = await repeat('วิธีใหม่ (ค้นตรง)      เลขที่มี', 5, NEW_SQL, [sample]);
  const newMiss = await repeat('วิธีใหม่ (ค้นตรง)      เลขที่ไม่มี', 5, NEW_SQL, [missing]);
  const oldHit = await repeat('วิธีเดิม (LIKE 5 คอลัมน์) เลขที่มี', 2, OLD_SQL, Array(5).fill(like(sample)));
  const oldMiss = await repeat('วิธีเดิม (LIKE 5 คอลัมน์) เลขที่ไม่มี', 2, OLD_SQL, Array(5).fill(like(missing)));

  console.log('\nสรุป:');
  console.log(`   เครือข่ายไป-กลับ ~${rtt.toFixed(0)} ms — ถ้าวิธีใหม่ใกล้เคียงเลขนี้ แปลว่าคิวรีเร็วแล้ว เวลาที่เหลือคือระยะทางไป Turso`);
  console.log(`   ช้าสุดของวิธีใหม่ ${newHit.toFixed(0)}/${newMiss.toFixed(0)} ms เทียบวิธีเดิม ${oldHit.toFixed(0)}/${oldMiss.toFixed(0)} ms (เจอ/ไม่เจอ)`);
  if (rtt > 300) {
    console.log('   ⚠ เครือข่ายไป Turso ช้า (>300 ms) — ตรวจว่า region ของ Turso DB อยู่ใกล้ region ของฟังก์ชันบน Vercel');
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('ผิดพลาด:', err.message);
    process.exit(1);
  });
