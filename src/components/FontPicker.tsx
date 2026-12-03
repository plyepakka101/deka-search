"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { APP_FONTS, loadFontPreviews, loadSavedAppFontId, saveAppFont } from "@/lib/appFonts";

export default function FontPicker() {
  const [current, setCurrent] = useState("noto-sans-thai");

  useEffect(() => {
    // อ่านค่าจาก localStorage หลัง mount เพื่อไม่ให้ hydration ไม่ตรงกัน
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrent(loadSavedAppFontId());
    loadFontPreviews();
  }, []);

  const choose = (id: string) => {
    setCurrent(id);
    saveAppFont(id);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {APP_FONTS.map((f) => {
        const active = f.id === current;
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => choose(f.id)}
            style={{ fontFamily: f.stack }}
            className={`relative text-left p-4 rounded-xl border transition-all cursor-pointer ${
              active
                ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 ring-1 ring-indigo-500"
                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            {active && <Check className="absolute top-3 right-3 w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
            <div className="text-lg leading-snug text-slate-900 dark:text-slate-100">มาตรา ๔๒๐ ผู้ใดจงใจ</div>
            <div className="text-sm font-semibold mt-1 text-slate-800 dark:text-slate-200">{f.label}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{f.note}</div>
          </button>
        );
      })}
    </div>
  );
}
