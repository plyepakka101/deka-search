"use client";

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  Workflow,
  Upload,
  ChevronLeft,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Trash2,
  Eye,
  FileJson,
} from 'lucide-react';
import { sanitizeDiagramItem, LawSectionDiagram } from '@/lib/lawDiagram';
import { LawDiagramView } from '@/components/law-mate/components/LawDiagramView';
import { clearDiagramCache } from '@/components/law-mate/services/diagramService';

interface BookMeta {
  id: string;
  name: string;
  abbreviation: string;
  color: string;
}

export default function ImportDiagramsPage() {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [diagramCounts, setDiagramCounts] = useState<Record<string, number>>({});
  const [selectedBookId, setSelectedBookId] = useState<string>('');
  const [isLoadingBooks, setIsLoadingBooks] = useState(true);

  const [fileName, setFileName] = useState<string>('');
  const [jsonText, setJsonText] = useState<string>('');
  const [mode, setMode] = useState<'upsert' | 'replace'>('upsert');
  const [previewIdx, setPreviewIdx] = useState<number>(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState<string>('');

  const loadBooksAndCounts = async () => {
    setIsLoadingBooks(true);
    try {
      const [booksRes, countsRes] = await Promise.all([
        fetch('/api/laws/books'),
        fetch('/api/laws/diagrams'),
      ]);
      if (booksRes.ok) {
        const list: BookMeta[] = await booksRes.json();
        setBooks(list);
        const paramBookId =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('bookId')?.trim()
            : '';
        if (paramBookId && list.some((b) => b.id === paramBookId)) {
          setSelectedBookId(paramBookId);
        } else if (!selectedBookId && list.length > 0) {
          setSelectedBookId(list[0].id);
        }
      }
      if (countsRes.ok) {
        const data = await countsRes.json();
        if (data?.counts) setDiagramCounts(data.counts);
      }
    } catch (e) {
      console.error('Failed to load books/diagram counts', e);
    } finally {
      setIsLoadingBooks(false);
    }
  };

  useEffect(() => {
    loadBooksAndCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parsedPreview = useMemo<{
    items: LawSectionDiagram[];
    skipped: number;
    parseError: string | null;
  }>(() => {
    if (!jsonText.trim()) return { items: [], skipped: 0, parseError: null };
    try {
      const raw = JSON.parse(jsonText);
      const arr = Array.isArray(raw) ? raw : [raw];
      const map = new Map<string, LawSectionDiagram>();
      let skipped = 0;
      for (const entry of arr) {
        const clean = sanitizeDiagramItem(entry);
        if (!clean) {
          skipped++;
          continue;
        }
        map.set(clean.sectionNumber, clean);
      }
      return { items: Array.from(map.values()), skipped, parseError: null };
    } catch (err) {
      return {
        items: [],
        skipped: 0,
        parseError: err instanceof Error ? err.message : 'รูปแบบ JSON ไม่ถูกต้อง',
      };
    }
  }, [jsonText]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setStatus('idle');
    setMessage('');
    setPreviewIdx(0);

    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookId) {
      setStatus('error');
      setMessage('กรุณาเลือกเล่มกฎหมายก่อนนำเข้า');
      return;
    }
    if (parsedPreview.parseError || parsedPreview.items.length === 0) {
      setStatus('error');
      setMessage(parsedPreview.parseError || 'ไม่พบข้อมูลแผนผังที่ถูกต้องใน JSON');
      return;
    }

    if (
      mode === 'replace' &&
      !window.confirm('โหมดเขียนทับทั้งหมดจะลบแผนผังเดิมทั้งหมดของเล่มนี้แล้วแทนที่ด้วยไฟล์ใหม่ ต้องการดำเนินการต่อหรือไม่?')
    ) {
      return;
    }

    setIsSubmitting(true);
    setStatus('idle');
    setMessage('');

    try {
      const res = await fetch('/api/admin/import-diagrams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: selectedBookId,
          mode,
          diagrams: parsedPreview.items,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'นำเข้าแผนผังไม่สำเร็จ');
      }

      clearDiagramCache(selectedBookId);
      setDiagramCounts((prev) => ({
        ...prev,
        [selectedBookId]: data.totalInBook,
      }));
      setStatus('success');
      setMessage(
        `นำเข้าแผนผังสำเร็จ ${data.imported} มาตรา ลงใน "${data.bookName}" (รวมแผนผังในเล่มนี้ทั้งหมด ${data.totalInBook} มาตรา)`
      );
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการนำเข้า');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClearBookDiagrams = async () => {
    if (!selectedBookId) return;
    const book = books.find((b) => b.id === selectedBookId);
    const count = diagramCounts[selectedBookId] || 0;
    if (count === 0) return;

    if (!window.confirm(`ต้องการลบแผนผังทั้งหมด (${count} มาตรา) ของ "${book?.name || selectedBookId}" ใช่หรือไม่?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/import-diagrams?bookId=${encodeURIComponent(selectedBookId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('ลบแผนผังไม่สำเร็จ');
      clearDiagramCache(selectedBookId);
      setDiagramCounts((prev) => ({ ...prev, [selectedBookId]: 0 }));
      setStatus('success');
      setMessage(`ลบแผนผังทั้งหมดของ "${book?.name}" เรียบร้อยแล้ว`);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'ลบแผนผังไม่สำเร็จ');
    }
  };

  const currentPreviewItem =
    parsedPreview.items[Math.min(previewIdx, Math.max(0, parsedPreview.items.length - 1))] || null;

  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 font-thai">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/settings?tab=admin"
              className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 transition-colors"
              title="กลับไปหน้าจัดการระบบ (Admin)"
            >
              <ChevronLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Workflow className="w-6 h-6 text-emerald-600" />
                นำเข้าแผนผังตัวบทกฎหมาย (JSON)
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                อัปโหลดไฟล์ .json จาก Law Diagram Studio เพื่อแสดงในแท็บ &ldquo;แผนผัง&rdquo; ของแต่ละมาตรา
              </p>
            </div>
          </div>
        </div>

        {/* Status Alert */}
        {status !== 'idle' && message && (
          <div
            className={`p-4 rounded-2xl border flex items-start gap-3 text-sm ${
              status === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            {status === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 font-medium">{message}</div>
          </div>
        )}

        {/* Main Form Card */}
        <form
          onSubmit={handleImport}
          className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-5"
        >
          {/* Step 1: Select Law Book */}
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-emerald-600" />
              1. เลือกเล่มกฎหมายปลายทาง
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                disabled={isLoadingBooks}
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    [{b.abbreviation}] {b.name} (มีแผนผังแล้ว {diagramCounts[b.id] || 0} มาตรา)
                  </option>
                ))}
              </select>

              {(diagramCounts[selectedBookId] || 0) > 0 && (
                <button
                  type="button"
                  onClick={handleClearBookDiagrams}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  ล้างแผนผังเล่มนี้
                </button>
              )}
            </div>
          </div>

          {/* Step 2: Upload or Paste JSON */}
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FileJson className="w-4 h-4 text-emerald-600" />
              2. อัปโหลดไฟล์ .json หรือวางข้อความ JSON
            </label>

            <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors cursor-pointer">
              <Upload className="w-7 h-7 text-emerald-600" />
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {fileName ? `ไฟล์ที่เลือก: ${fileName}` : 'คลิกเพื่อเลือกไฟล์ .json ที่ส่งออกจาก Law Diagram Studio'}
              </div>
              <div className="text-xs text-slate-500">
                รองรับรูปแบบ Array ของมาตรา เช่น <code>[{`{ "sectionNumber": "59", "title": "...", "paragraphs": [...] }`}]</code>
              </div>
              <input type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" />
            </label>

            <textarea
              rows={5}
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                setPreviewIdx(0);
              }}
              placeholder="หรือวาง JSON โดยตรงที่นี่..."
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-emerald-500"
            />

            {parsedPreview.parseError && (
              <p className="text-xs text-rose-600 font-semibold">
                JSON ไม่ถูกต้อง: {parsedPreview.parseError}
              </p>
            )}

            {parsedPreview.items.length > 0 && (
              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                ตรวจพบแผนผังที่พร้อมนำเข้า {parsedPreview.items.length} มาตรา
                {parsedPreview.skipped > 0 ? ` (ข้ามรายการไม่สมบูรณ์ ${parsedPreview.skipped} รายการ)` : ''}
              </div>
            )}
          </div>

          {/* Step 3: Import Mode */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={mode === 'upsert'}
                  onChange={() => setMode('upsert')}
                />
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  เพิ่มใหม่ / อัปเดตทับเฉพาะมาตราในไฟล์ (แนะนำ)
                </span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                />
                <span className="font-medium text-rose-700 dark:text-rose-400">
                  ล้างของเดิมในเล่มนี้แล้วแทนที่ทั้งหมด
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || parsedPreview.items.length === 0 || !selectedBookId}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold shadow-xs transition-all cursor-pointer"
            >
              {isSubmitting
                ? 'กำลังนำเข้าข้อมูล...'
                : `นำเข้าแผนผัง (${parsedPreview.items.length} มาตรา)`}
            </button>
          </div>
        </form>

        {/* Live Diagram Preview before import */}
        {currentPreviewItem && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-white">
                <Eye className="w-4 h-4 text-emerald-600" />
                <span>ตัวอย่างการแสดงผลจริง: มาตรา {currentPreviewItem.sectionNumber}</span>
              </div>

              {parsedPreview.items.length > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={previewIdx <= 0}
                    onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    ← ก่อนหน้า
                  </button>
                  <span className="text-xs text-slate-500 font-mono">
                    {previewIdx + 1} / {parsedPreview.items.length}
                  </span>
                  <button
                    type="button"
                    disabled={previewIdx >= parsedPreview.items.length - 1}
                    onClick={() => setPreviewIdx((i) => Math.min(parsedPreview.items.length - 1, i + 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    ถัดไป →
                  </button>
                </div>
              )}
            </div>

            <LawDiagramView diagram={currentPreviewItem} />
          </div>
        )}
      </div>
    </main>
  );
}
