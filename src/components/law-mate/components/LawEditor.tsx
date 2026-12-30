
import React, { useState, useEffect, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { Save, Search, AlertCircle, RotateCcw, BookOpen, Workflow, Upload, Trash2, CheckCircle2, Eye } from 'lucide-react';
import { LawSection, LawBook } from '../types';
import { getLaws, getBooks, getOriginalLaw } from '../services/dataService';
import { thaiToArabic, VALID_SUFFIXES } from '../utils/textUtils';
import { sanitizeDiagramItem, normalizeDiagramSectionNumber, LawSectionDiagram } from '@/lib/lawDiagram';
import { ensureBookDiagramsLoaded, getSectionDiagram, clearDiagramCache } from '../services/diagramService';
import { LawDiagramView } from './LawDiagramView';

interface LawEditorProps {
  initialLaw?: LawSection; // If provided, we are editing this specific law
  initialBookId?: string | null;
  onSave: (law: Omit<LawSection, 'id'> & { id?: string }) => void;
  onCancel?: () => void;
}

export const LawEditor: React.FC<LawEditorProps> = ({ initialLaw, initialBookId, onSave, onCancel }) => {
  const { data: session } = useSession();
  const isAdmin = Boolean((session?.user as { isAdmin?: boolean } | undefined)?.isAdmin);

  const [editorMode, setEditorMode] = useState<'text' | 'diagram'>('text');
  const [bookId, setBookId] = useState(initialBookId || (initialLaw?.bookId || 'crim'));
  const [sectionNumber, setSectionNumber] = useState(initialLaw?.sectionNumber || '');
  const [content, setContent] = useState(initialLaw?.content || '');
  const [category, setCategory] = useState(initialLaw?.category || '');
  const [sourceUrl, setSourceUrl] = useState(initialLaw?.sourceUrl || '');
  const [existingId, setExistingId] = useState<string | undefined>(initialLaw?.id);
  
  // Search state
  const [searchMessage, setSearchMessage] = useState('');
  const [sectionError, setSectionError] = useState('');

  // Per-section diagram import/edit state
  const [diagramJson, setDiagramJson] = useState('');
  const [diagramFileName, setDiagramFileName] = useState('');
  const [diagramSearchMsg, setDiagramSearchMsg] = useState('');
  const [hasExistingDiagram, setHasExistingDiagram] = useState(false);
  const [isSavingDiagram, setIsSavingDiagram] = useState(false);
  const [diagramStatus, setDiagramStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [diagramStatusMsg, setDiagramStatusMsg] = useState('');
  
  const books = getBooks();

  useEffect(() => {
    if (initialLaw) {
        setBookId(initialLaw.bookId || 'crim');
        setSectionNumber(initialLaw.sectionNumber);
        setContent(initialLaw.content);
        setCategory(initialLaw.category || '');
        setSourceUrl(initialLaw.sourceUrl || '');
        setExistingId(initialLaw.id);
    }
  }, [initialLaw]);

  const handleSearchSection = () => {
      if (!sectionNumber.trim()) return;
      
      const allLaws = getLaws();
      const normSection = thaiToArabic(sectionNumber).trim();
      
      // Find law in the selected book
      const foundLaw = allLaws.find(l => 
          l.bookId === bookId && 
          thaiToArabic(l.sectionNumber) === normSection
      );

      if (foundLaw) {
          setContent(foundLaw.content);
          setCategory(foundLaw.category || '');
          setSourceUrl(foundLaw.sourceUrl || '');
          setExistingId(foundLaw.id);
          setSearchMessage(`พบข้อมูลเดิมของมาตรา ${foundLaw.sectionNumber}`);
      } else {
          // Reset to blank if not found (treat as adding new)
          // But don't clear content if user already typed something
          if (!content) {
             setContent('');
             setCategory('');
             setSourceUrl('');
          }
          setExistingId(undefined);
          setSearchMessage('ไม่พบข้อมูลเดิม (จะเป็นการเพิ่มมาตราใหม่)');
      }
  };

  const handleRestoreOriginal = () => {
      if (existingId) {
          const original = getOriginalLaw(existingId);
          if (original) {
              setContent(original.content);
              alert('คืนค่าเนื้อหาต้นฉบับแล้ว');
          } else {
              alert('ไม่พบต้นฉบับของมาตรานี้');
          }
      }
  };

  // --- Per-section Diagram Handlers ---
  const handleLoadExistingDiagram = async () => {
    const normSec = normalizeDiagramSectionNumber(sectionNumber);
    if (!bookId || !normSec) {
      setDiagramSearchMsg('กรุณาระบุเลขมาตราที่ต้องการค้นหา');
      return;
    }
    setDiagramStatus('idle');
    setDiagramStatusMsg('');
    await ensureBookDiagramsLoaded(bookId);
    const existing = getSectionDiagram(bookId, normSec);
    if (existing) {
      setDiagramJson(JSON.stringify(existing, null, 2));
      setHasExistingDiagram(true);
      setDiagramSearchMsg(`พบแผนผังเดิมของมาตรา ${normSec} (สามารถแก้ไขหรือวาง JSON ใหม่เพื่อแทนที่ได้)`);
    } else {
      setHasExistingDiagram(false);
      setDiagramSearchMsg(`ยังไม่มีแผนผังสำหรับมาตรา ${normSec} (จะเป็นการเพิ่มแผนผังใหม่)`);
    }
  };

  const parsedDiagramResult = useMemo<{
    diagram: LawSectionDiagram | null;
    error: string | null;
  }>(() => {
    if (!diagramJson.trim()) return { diagram: null, error: null };
    try {
      const raw = JSON.parse(diagramJson);
      const normTarget = normalizeDiagramSectionNumber(sectionNumber);
      let candidate: unknown = raw;

      if (Array.isArray(raw)) {
        if (normTarget) {
          const matched = raw.find(
            (item) =>
              item &&
              typeof item === 'object' &&
              normalizeDiagramSectionNumber((item as Record<string, unknown>).sectionNumber) === normTarget
          );
          candidate = matched || raw[0];
        } else {
          candidate = raw[0];
        }
      }

      if (candidate && typeof candidate === 'object' && normTarget) {
        candidate = { ...(candidate as Record<string, unknown>), sectionNumber: normTarget };
      }

      const clean = sanitizeDiagramItem(candidate);
      if (!clean) {
        return { diagram: null, error: 'โครงสร้าง JSON แผนผังไม่ถูกต้อง (ต้องมี paragraphs และ nodes)' };
      }
      return { diagram: clean, error: null };
    } catch (err) {
      return {
        diagram: null,
        error: err instanceof Error ? err.message : 'รูปแบบ JSON ไม่ถูกต้อง',
      };
    }
  }, [diagramJson, sectionNumber]);

  const handleDiagramFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDiagramFileName(file.name);
    setDiagramStatus('idle');
    setDiagramStatusMsg('');

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      try {
        const raw = JSON.parse(text);
        const normTarget = normalizeDiagramSectionNumber(sectionNumber);

        if (Array.isArray(raw)) {
          if (normTarget) {
            const matched = raw.find(
              (item) =>
                item &&
                typeof item === 'object' &&
                normalizeDiagramSectionNumber((item as Record<string, unknown>).sectionNumber) === normTarget
            );
            if (matched) {
              setDiagramJson(JSON.stringify(matched, null, 2));
              setDiagramSearchMsg(`ดึงเฉพาะแผนผังมาตรา ${normTarget} จากไฟล์ ${file.name} เรียบร้อยแล้ว`);
              return;
            }
          }
          if (raw.length > 0 && raw[0] && typeof raw[0] === 'object') {
            const firstSec = normalizeDiagramSectionNumber((raw[0] as Record<string, unknown>).sectionNumber);
            if (!sectionNumber.trim() && firstSec) {
              setSectionNumber(firstSec);
            }
            setDiagramJson(JSON.stringify(raw[0], null, 2));
            setDiagramSearchMsg(
              raw.length > 1
                ? `เลือกมาตรา ${firstSec || 'แรก'} จากไฟล์ (${raw.length} มาตรา) — หากต้องการนำเข้าหลายมาตราพร้อมกันให้ใช้หน้าแอดมิน`
                : `โหลดแผนผังมาตรา ${firstSec} จากไฟล์เรียบร้อยแล้ว`
            );
            return;
          }
        } else if (raw && typeof raw === 'object') {
          const secFromObj = normalizeDiagramSectionNumber((raw as Record<string, unknown>).sectionNumber);
          if (!sectionNumber.trim() && secFromObj) {
            setSectionNumber(secFromObj);
          }
          setDiagramJson(JSON.stringify(raw, null, 2));
          return;
        }
      } catch {
        // Let parser show JSON error
      }
      setDiagramJson(text);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleSaveSingleDiagram = async (e: React.FormEvent) => {
    e.preventDefault();
    setSectionError('');
    setDiagramStatus('idle');
    setDiagramStatusMsg('');

    const normSec = normalizeDiagramSectionNumber(sectionNumber);
    if (!normSec) {
      setSectionError('กรุณาระบุเลขมาตรา');
      return;
    }
    if (!validateFormat(sectionNumber)) {
      setSectionError('รูปแบบไม่ถูกต้อง (ตัวอย่าง: 123, 123/1, 123 ทวิ)');
      return;
    }
    if (!bookId || bookId === 'custom') {
      setDiagramStatus('error');
      setDiagramStatusMsg('กรุณาเลือกเล่มกฎหมายที่มีในฐานข้อมูล');
      return;
    }
    if (parsedDiagramResult.error || !parsedDiagramResult.diagram) {
      setDiagramStatus('error');
      setDiagramStatusMsg(parsedDiagramResult.error || 'กรุณาวางหรืออัปโหลด JSON แผนผังที่ถูกต้อง');
      return;
    }

    setIsSavingDiagram(true);
    try {
      const payloadDiagram: LawSectionDiagram = {
        ...parsedDiagramResult.diagram,
        sectionNumber: normSec,
      };
      const res = await fetch('/api/admin/import-diagrams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId,
          mode: 'upsert',
          diagrams: [payloadDiagram],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'บันทึกแผนผังไม่สำเร็จ (ต้องเข้าสู่ระบบด้วยบัญชีแอดมิน)');
      }

      clearDiagramCache(bookId);
      await ensureBookDiagramsLoaded(bookId);
      setHasExistingDiagram(true);
      setDiagramStatus('success');
      setDiagramStatusMsg(`บันทึกแผนผังมาตรา ${normSec} ลงใน "${data.bookName}" เรียบร้อยแล้ว`);
    } catch (err) {
      setDiagramStatus('error');
      setDiagramStatusMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึกแผนผัง');
    } finally {
      setIsSavingDiagram(false);
    }
  };

  const handleDeleteSingleDiagram = async () => {
    const normSec = normalizeDiagramSectionNumber(sectionNumber);
    if (!bookId || !normSec || !hasExistingDiagram) return;
    if (!window.confirm(`ต้องการลบแผนผังของมาตรา ${normSec} ใช่หรือไม่?`)) return;

    setIsSavingDiagram(true);
    setDiagramStatus('idle');
    setDiagramStatusMsg('');
    try {
      const res = await fetch(
        `/api/admin/import-diagrams?bookId=${encodeURIComponent(bookId)}&sectionNumber=${encodeURIComponent(normSec)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('ลบแผนผังไม่สำเร็จ');
      clearDiagramCache(bookId);
      await ensureBookDiagramsLoaded(bookId);
      setHasExistingDiagram(false);
      setDiagramJson('');
      setDiagramStatus('success');
      setDiagramStatusMsg(`ลบแผนผังมาตรา ${normSec} เรียบร้อยแล้ว`);
    } catch (err) {
      setDiagramStatus('error');
      setDiagramStatusMsg(err instanceof Error ? err.message : 'ลบแผนผังไม่สำเร็จ');
    } finally {
      setIsSavingDiagram(false);
    }
  };

  const validateFormat = (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return true; // Let empty check handle emptiness
      
      const suffixes = VALID_SUFFIXES.join('|');
      // Pattern: Numbers (Thai/Arabic) -> Optional slash+Numbers -> Optional whitespace+Suffix
      const pattern = `^[0-9๐-๙]+(?:\\/[0-9๐-๙]+)?(?:\\s+(?:${suffixes}))?$`;
      const regex = new RegExp(pattern);
      
      return regex.test(trimmed);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSectionError('');

    if (!sectionNumber.trim()) {
        setSectionError('กรุณาระบุเลขมาตรา');
        return;
    }

    if (!validateFormat(sectionNumber)) {
        setSectionError('รูปแบบไม่ถูกต้อง (ตัวอย่าง: 123, 123/1, 123 ทวิ)');
        return;
    }

    if (!content) return;

    const currentBook = books.find(b => b.id === bookId);
    
    // Update Book sourceUrl if it changed
    if (currentBook && currentBook.sourceUrl !== sourceUrl && bookId !== 'custom') {
        try {
            await fetch(`/api/admin/law-books/${bookId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sourceUrl })
            });
            // Update local cache so it reflects immediately
            currentBook.sourceUrl = sourceUrl;
        } catch (err) {
            console.error('Failed to update book sourceUrl', err);
        }
    }

    // If category is empty, try to generate a default one
    let finalCategory = category;
    if (!finalCategory && currentBook) {
        finalCategory = currentBook.name;
    }

    onSave({
      id: existingId, // If undefined, dataService will create or find it
      sectionNumber,
      content,
      category: finalCategory,
      sourceUrl,
      bookId: bookId,
      isCustom: true
    });

    if (!initialLaw) {
        // Reset if in standalone add mode
        setSectionNumber('');
        setContent('');
        setSourceUrl('');
        setSearchMessage('');
        alert('บันทึกการแก้ไขเรียบร้อยแล้ว');
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 p-6 animate-in slide-in-from-bottom-4 duration-300">
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div className="flex items-center space-x-2 text-law-800 dark:text-law-200">
            <div className="p-2 bg-law-100 dark:bg-law-900/50 rounded-lg">
                {editorMode === 'diagram' ? <Workflow size={24} className="text-emerald-600 dark:text-emerald-400" /> : <BookOpen size={24} />}
            </div>
            <div>
                <h2 className="text-xl font-bold">แก้ไข / เพิ่มเติมกฎหมาย</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {editorMode === 'diagram'
                    ? 'นำเข้าหรือแก้ไขแผนผังเฉพาะมาตราที่ต้องการ'
                    : 'ปรับปรุงเนื้อหากฎหมายรายมาตราให้เป็นปัจจุบัน'}
                </p>
            </div>
        </div>
        {onCancel && (
            <button onClick={onCancel} className="text-gray-500 hover:text-gray-700 text-sm underline cursor-pointer">
                ยกเลิก
            </button>
        )}
      </div>

      {/* Mode Switcher: Edit Law Text vs Import/Edit Single Section Diagram */}
      <div className="inline-flex p-1 bg-slate-100 dark:bg-gray-900 rounded-xl border border-slate-200 dark:border-gray-700 mb-5">
        <button
          type="button"
          onClick={() => setEditorMode('text')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            editorMode === 'text'
              ? 'bg-white dark:bg-gray-800 text-law-700 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <BookOpen size={15} />
          <span>แก้ไขตัวบทรายมาตรา</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setEditorMode('diagram');
            if (sectionNumber.trim()) {
              void handleLoadExistingDiagram();
            }
          }}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            editorMode === 'diagram'
              ? 'bg-white dark:bg-gray-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Workflow size={15} />
          <span>นำเข้า / แก้ไขแผนผังรายมาตรา</span>
        </button>
      </div>
      
      {editorMode === 'text' ? (
      <form onSubmit={handleSubmit} className="space-y-4">
        
        {/* Book Selector */}
        <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">กฎหมายฉบับ</label>
            <select 
                value={bookId}
                onChange={(e) => setBookId(e.target.value)}
                className="w-full p-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-law-100 focus:border-law-500 outline-none transition-all"
                disabled={!!initialLaw} // Disable changing book if editing specific law
            >
                {books.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                ))}
                <option value="custom">อื่นๆ (กำหนดเอง)</option>
            </select>
        </div>

        {/* Section Number Search */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            เลขมาตรา <span className="text-red-500">*</span>
          </label>
          <div className="flex space-x-2">
            <div className="flex-1">
                <input
                    type="text"
                    value={sectionNumber}
                    onChange={(e) => {
                        setSectionNumber(e.target.value);
                        if (sectionError) setSectionError('');
                    }}
                    onBlur={handleSearchSection}
                    placeholder="เช่น 112, 288, 39 ทวิ"
                    className={`w-full p-3 rounded-lg border bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-law-100 focus:border-law-500 outline-none transition-all font-bold text-lg ${sectionError ? 'border-red-500 focus:border-red-500 focus:ring-red-200' : 'border-gray-200 dark:border-gray-600'}`}
                    required
                    disabled={!!initialLaw}
                />
                {sectionError && (
                    <p className="text-red-500 text-xs mt-1 ml-1">{sectionError}</p>
                )}
            </div>
            {!initialLaw && (
                <button 
                    type="button"
                    onClick={handleSearchSection}
                    className="bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-4 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 h-[52px]"
                >
                    <Search size={20} />
                </button>
            )}
          </div>
          {searchMessage && !sectionError && (
              <div className="mt-2 text-xs flex items-center text-law-600 dark:text-law-400">
                  <AlertCircle size={12} className="mr-1" />
                  {searchMessage}
              </div>
          )}
        </div>
        
        {/* Content Editor */}
        <div className="relative">
          <div className="flex justify-between items-center mb-1">
             <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">เนื้อหา <span className="text-red-500">*</span></label>
             {existingId && (
                 <button 
                    type="button"
                    onClick={handleRestoreOriginal}
                    className="text-xs flex items-center text-law-600 hover:underline"
                 >
                     <RotateCcw size={12} className="mr-1"/>
                     เรียกคืนต้นฉบับ
                 </button>
             )}
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="รายละเอียดของตัวบทกฎหมาย..."
            className="w-full p-4 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-law-100 focus:border-law-500 min-h-[200px] outline-none transition-all font-sarabun text-base leading-relaxed"
            required
          />
        </div>
        
        {/* Optional Category */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">หมวดหมู่ / ส่วนที่ (ถ้ามี)</label>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="เช่น ภาค 1 บทบัญญัติทั่วไป"
            className="w-full p-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-400 text-sm focus:ring-2 focus:ring-law-100 focus:border-law-500 outline-none transition-all"
          />
        </div>

        {/* Source URL Override */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">ลิงก์ต้นฉบับ (Optional)</label>
          <input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="เช่น https://searchlaw.ocs.go.th/... (สำหรับแก้ไขลิงก์ใหม่)"
            className="w-full p-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-400 text-sm focus:ring-2 focus:ring-law-100 focus:border-law-500 outline-none transition-all"
          />
        </div>

        <button
          type="submit"
          className="w-full bg-law-600 text-white font-bold py-3 px-4 rounded-lg shadow-lg shadow-law-200 dark:shadow-none hover:bg-law-700 hover:shadow-xl transition-all flex items-center justify-center space-x-2 mt-4"
        >
          <Save size={20} />
          <span>บันทึกการแก้ไข</span>
        </button>
      </form>
      ) : (
      <form onSubmit={handleSaveSingleDiagram} className="space-y-4">
        {!isAdmin && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>การบันทึกแผนผังลงฐานข้อมูลกลางต้องเข้าสู่ระบบด้วยบัญชีแอดมิน (Admin)</span>
          </div>
        )}

        {diagramStatus !== 'idle' && diagramStatusMsg && (
          <div
            className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2 ${
              diagramStatus === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            {diagramStatus === 'success' ? (
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
            )}
            <span className="font-medium">{diagramStatusMsg}</span>
          </div>
        )}

        {/* Book Selector */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">กฎหมายฉบับ</label>
          <select
            value={bookId}
            onChange={(e) => {
              setBookId(e.target.value);
              setHasExistingDiagram(false);
              setDiagramSearchMsg('');
            }}
            className="w-full p-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-200 focus:border-emerald-500 outline-none transition-all"
            disabled={!!initialLaw}
          >
            {books.map(b => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        {/* Section Number Search */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            เลขมาตราที่ต้องการนำเข้า / แก้ไขแผนผัง <span className="text-red-500">*</span>
          </label>
          <div className="flex space-x-2">
            <div className="flex-1">
              <input
                type="text"
                value={sectionNumber}
                onChange={(e) => {
                  setSectionNumber(e.target.value);
                  if (sectionError) setSectionError('');
                }}
                onBlur={() => void handleLoadExistingDiagram()}
                placeholder="เช่น 59, 288/1, 335 ทวิ"
                className={`w-full p-3 rounded-lg border bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-200 focus:border-emerald-500 outline-none transition-all font-bold text-lg ${
                  sectionError ? 'border-red-500' : 'border-gray-200 dark:border-gray-600'
                }`}
                required
                disabled={!!initialLaw}
              />
              {sectionError && <p className="text-red-500 text-xs mt-1 ml-1">{sectionError}</p>}
            </div>
            <button
              type="button"
              onClick={() => void handleLoadExistingDiagram()}
              className="bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-4 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 h-[52px] cursor-pointer"
              title="ค้นหาแผนผังเดิมของมาตรานี้"
            >
              <Search size={20} />
            </button>
          </div>
          {diagramSearchMsg && !sectionError && (
            <div className="mt-2 text-xs flex items-center text-emerald-700 dark:text-emerald-400">
              <AlertCircle size={12} className="mr-1 shrink-0" />
              <span>{diagramSearchMsg}</span>
            </div>
          )}
        </div>

        {/* Upload .json or Paste JSON */}
        <div className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              ข้อมูลแผนผัง (JSON จาก Law Diagram Studio) <span className="text-red-500">*</span>
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold cursor-pointer transition-colors">
              <Upload size={13} />
              <span>{diagramFileName ? `ไฟล์: ${diagramFileName}` : 'อัปโหลดไฟล์ .json'}</span>
              <input type="file" accept=".json,application/json" onChange={handleDiagramFileUpload} className="hidden" />
            </label>
          </div>

          <textarea
            value={diagramJson}
            onChange={(e) => {
              setDiagramJson(e.target.value);
              setDiagramStatus('idle');
            }}
            placeholder={'วาง JSON แผนผังของมาตรานี้ (รองรับทั้งแบบ Object เดี่ยว หรือ Array ที่มีหลายมาตรา ระบบจะดึงเฉพาะมาตราที่ตรงกันให้)'}
            className="w-full p-3.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-slate-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-emerald-200 focus:border-emerald-500 min-h-[180px] outline-none transition-all font-mono text-xs leading-relaxed"
            required
          />

          {parsedDiagramResult.error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">
              JSON ไม่ถูกต้อง: {parsedDiagramResult.error}
            </p>
          )}
        </div>

        {/* Live Preview */}
        {parsedDiagramResult.diagram && (
          <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-slate-50/70 dark:bg-gray-900/60 space-y-3">
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <Eye size={14} />
              <span>ตัวอย่างแผนผังที่จะแสดงจริง (มาตรา {parsedDiagramResult.diagram.sectionNumber})</span>
            </div>
            <LawDiagramView diagram={parsedDiagramResult.diagram} />
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2">
          <button
            type="submit"
            disabled={isSavingDiagram || !isAdmin || !parsedDiagramResult.diagram}
            className="flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold py-3 px-4 rounded-lg shadow-md transition-all flex items-center justify-center space-x-2 cursor-pointer"
          >
            <Save size={18} />
            <span>{isSavingDiagram ? 'กำลังบันทึก...' : 'บันทึกแผนผังมาตรานี้'}</span>
          </button>

          {hasExistingDiagram && isAdmin && (
            <button
              type="button"
              onClick={handleDeleteSingleDiagram}
              disabled={isSavingDiagram}
              className="px-4 py-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-sm flex items-center gap-1.5 transition-colors cursor-pointer"
              title="ลบแผนผังของมาตรานี้"
            >
              <Trash2 size={16} />
              <span className="hidden sm:inline">ลบแผนผัง</span>
            </button>
          )}
        </div>
      </form>
      )}
    </div>
  );
};
