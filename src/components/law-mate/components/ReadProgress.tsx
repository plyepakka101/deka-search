import React, { useSyncExternalStore } from 'react';
import { getBookReadCount, subscribeRead, getReadVersion } from '../services/readService';
import { getBookSectionCount } from '../services/dataService';

/** แถบ "อ่านแล้ว X/Y มาตรา" ของเล่ม (นับจากที่ติ๊กไว้ในเครื่องนี้) */
export const ReadProgress: React.FC<{ bookId: string; className?: string }> = ({ bookId, className = '' }) => {
  useSyncExternalStore(subscribeRead, getReadVersion, () => 0);
  const read = getBookReadCount(bookId);
  const total = getBookSectionCount(bookId);
  if (!total || read === 0) return null;
  const pct = Math.min(100, Math.round((read / total) * 100));
  return (
    <div className={`font-sans ${className}`}>
      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
        <span>อ่านแล้ว {read}/{total} มาตรา</span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};
