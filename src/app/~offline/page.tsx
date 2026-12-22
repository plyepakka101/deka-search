import Link from "next/link";

export const metadata = { title: "ออฟไลน์ | Deka Search" };

export default function OfflinePage() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-4">
      <h1 className="text-2xl font-bold">ตอนนี้คุณออฟไลน์อยู่</h1>
      <p className="text-slate-600 dark:text-slate-400 max-w-md">
        หน้านี้ยังไม่ได้ถูกเก็บไว้ในเครื่อง ส่วนห้องสมุดกฎหมายที่ดาวน์โหลดไว้แล้วยังเปิดอ่านได้
      </p>
      <Link href="/laws" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold">
        เปิดห้องสมุดกฎหมาย
      </Link>
    </main>
  );
}
