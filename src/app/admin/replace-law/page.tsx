"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, FileText, Check, AlertCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import { clearLawsCache } from '@/components/law-mate/services/dataService';

interface BookOption { id: string; name: string; abbreviation: string; lastUpdated?: string | null }
interface Change { id: string; sectionNumber: string }
interface Orphan { sectionId: string; sectionNumber: string; kind: 'note' | 'memorize' }
interface Result {
  bookName: string;
  oldCount: number; newCount: number;
  addedCount: number; removedCount: number; changedCount: number; unchangedCount: number;
  added: Change[]; removed: Change[]; changed: Change[];
  bookmarkTotal: number; bookmarkKept: number; orphanCount: number; orphans: Orphan[];
  shrinkWarning: boolean;
}

const nums = (list: Change[], total: number) =>
  list.map(c => c.sectionNumber).join(', ') + (total > list.length ? ` … (อีก ${total - list.length})` : '');

export default function ReplaceLawPage() {
  const [books, setBooks] = useState<BookOption[]>([]);
  const [bookId, setBookId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Result | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/laws/books', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => Array.isArray(d) && setBooks(d))
      .catch(() => setError('โหลดรายชื่อกฎหมายไม่สำเร็จ'));
  }, []);

  const send = async (mode: 'preview' | 'apply', confirmShrink = false) => {
    if (!file || !bookId) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bookId', bookId);
      fd.append('mode', mode);
      if (sourceUrl.trim()) fd.append('sourceUrl', sourceUrl.trim());
      if (confirmShrink) fd.append('confirmShrink', 'true');
      const res = await fetch('/api/admin/replace-law', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsConfirm) setPreview(data);
        throw new Error(data.error || 'เกิดข้อผิดพลาด');
      }
      if (mode === 'preview') {
        setPreview(data);
        setDone(false);
      } else {
        try { await clearLawsCache(); } catch {}
        setPreview(data);
        setDone(true);
        setFile(null);
      }
    } catch (e: any) {
      setError(e.message || 'เกิดข้อผิดพลาด');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center gap-4">
          <Link href="/admin/import-law" className="p-2 -ml-2 text-slate-500 hover:bg-slate-100 rounded-full">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="font-bold text-lg">แทนที่กฎหมายทั้งฉบับ</h1>
            <div className="text-xs text-slate-500">นำเข้าฉบับแก้ไขทับฉบับเดิม โดยบุ๊กมาร์ก/โน้ต/ไฮไลต์/ชุดท่องจำยังอยู่ครบ</div>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        {error && (
          <div className="p-4 bg-rose-50 text-rose-700 rounded-xl border border-rose-200 flex gap-3">
            <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
            <div className="text-sm">{error}</div>
          </div>
        )}

        {done && preview && (
          <div className="p-4 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 flex gap-3">
            <Check className="w-5 h-5 mt-0.5 shrink-0" />
            <div className="text-sm">
              แทนที่ “{preview.bookName}” เรียบร้อยแล้ว ({preview.newCount} มาตรา) บุ๊กมาร์กที่ยังใช้ได้ {preview.bookmarkKept}/{preview.bookmarkTotal} รายการ
              {preview.orphanCount > 0 && ` — อีก ${preview.orphanCount} รายการอยู่กับมาตราที่ฉบับใหม่ไม่มี (ยังไม่ถูกลบ)`}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="space-y-1">
            <label className="text-sm font-medium">กฎหมายที่ต้องการแทนที่ *</label>
            <select
              value={bookId}
              onChange={e => { setBookId(e.target.value); setPreview(null); setDone(false); }}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl"
            >
              <option value="">— เลือกกฎหมาย —</option>
              {books.map(b => (
                <option key={b.id} value={b.id}>{b.name}{b.lastUpdated ? ` (อัปเดต ${b.lastUpdated})` : ''}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium">ลิงก์ต้นฉบับใหม่ (ถ้ามี)</label>
            <input
              type="url" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)}
              placeholder="เว้นว่างไว้เพื่อใช้ลิงก์เดิม"
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">ไฟล์ฉบับใหม่ทั้งฉบับ (.txt) *</label>
            <div className="relative border-2 border-dashed border-slate-200 rounded-xl p-6 hover:bg-slate-50 text-center">
              <input
                type="file" accept=".txt"
                onChange={e => { setFile(e.target.files?.[0] ?? null); setPreview(null); setDone(false); }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <FileText className="w-6 h-6 mx-auto text-blue-500" />
              <div className="text-sm text-slate-500 mt-1">{file ? file.name : 'คลิกหรือลากไฟล์ .txt มาวาง'}</div>
            </div>
            <div className="text-xs text-slate-500">
              ใช้รูปแบบเดียวกับการนำเข้าปกติ (ขึ้นต้นแต่ละมาตราด้วย “มาตรา ๑”) ระบบจับคู่บุ๊กมาร์กด้วยเลขมาตรา
            </div>
          </div>

          <button
            onClick={() => send('preview')}
            disabled={busy || !file || !bookId}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-800 text-white rounded-xl disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> ตรวจสอบก่อนแทนที่
          </button>
        </div>

        {preview && !done && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
            <h2 className="font-semibold">ผลการเปรียบเทียบ: {preview.bookName}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-sm">
              <Stat label="เดิม" value={preview.oldCount} />
              <Stat label="ใหม่" value={preview.newCount} />
              <Stat label="แก้ไข" value={preview.changedCount} tone="amber" />
              <Stat label="ไม่เปลี่ยน" value={preview.unchangedCount} />
              <Stat label="เพิ่มใหม่" value={preview.addedCount} tone="green" />
              <Stat label="ไม่มีในฉบับใหม่" value={preview.removedCount} tone="red" />
              <Stat label="บุ๊กมาร์กที่คงอยู่" value={preview.bookmarkKept} tone="green" />
              <Stat label="บุ๊กมาร์กกำพร้า" value={preview.orphanCount} tone={preview.orphanCount ? 'red' : undefined} />
            </div>

            {preview.shrinkWarning && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800 flex gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                ไฟล์ใหม่มีมาตราน้อยกว่าฉบับเดิมเกินครึ่ง อาจเป็นไฟล์ผิดหรือบางส่วน — ตรวจสอบอีกครั้ง
              </div>
            )}

            {preview.changedCount > 0 && <Detail title="มาตราที่แก้ไข" text={nums(preview.changed, preview.changedCount)} />}
            {preview.addedCount > 0 && <Detail title="มาตราที่เพิ่มใหม่" text={nums(preview.added, preview.addedCount)} />}
            {preview.removedCount > 0 && <Detail title="มาตราที่ไม่มีในฉบับใหม่ (ถูกยกเลิก/เปลี่ยนเลข?)" text={nums(preview.removed, preview.removedCount)} />}
            {preview.orphanCount > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
                บุ๊กมาร์กที่ผูกกับมาตราที่ฉบับใหม่ไม่มี {preview.orphanCount} รายการ — ระบบ <b>ไม่ลบ</b> แต่จะไม่แสดงจนกว่ามาตรานั้นจะกลับมา:
                <div className="mt-1">{preview.orphans.map(o => `${o.sectionNumber} (${o.kind === 'note' ? 'โน้ต/ไฮไลต์' : 'ท่องจำ'})`).join(', ')}</div>
              </div>
            )}

            <button
              onClick={() => send('apply', preview.shrinkWarning)}
              disabled={busy}
              className="px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? 'กำลังแทนที่...' : preview.shrinkWarning ? 'ยืนยันแทนที่ทั้งฉบับ (มาตราลดลงมาก)' : 'ยืนยันแทนที่ทั้งฉบับ'}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'green' | 'red' | 'amber' }) {
  const color = tone === 'green' ? 'text-emerald-600' : tone === 'red' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : 'text-slate-800';
  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
      <div className={`text-xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

function Detail({ title, text }: { title: string; text: string }) {
  return (
    <div className="text-sm">
      <div className="font-medium text-slate-700">{title}</div>
      <div className="text-slate-600 break-words">{text}</div>
    </div>
  );
}
