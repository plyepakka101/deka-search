"use client";

import React from 'react';
import type { LawSectionDiagram, DiagramNodeKind } from '@/lib/lawDiagram';

interface LawDiagramViewProps {
  diagram: LawSectionDiagram;
  showLegend?: boolean;
}

const NODE_KIND_STYLES: Record<DiagramNodeKind, string> = {
  condition:
    'bg-[#fcfbf8] dark:bg-slate-800/80 border-stone-500/80 dark:border-slate-600 text-stone-900 dark:text-slate-100',
  effect:
    'bg-[#e9f6ee] dark:bg-emerald-950/50 border-[#2f7d4f] dark:border-emerald-500/70 text-[#14492b] dark:text-emerald-200 font-semibold',
  exception:
    'bg-[#fceeee] dark:bg-rose-950/45 border-[#b83b3b] dark:border-rose-500/70 text-[#7a1c1c] dark:text-rose-200',
  extension:
    'bg-[#f3effd] dark:bg-violet-950/45 border-[#6d28d9] dark:border-violet-500/70 text-[#4c1d95] dark:text-violet-200',
};

function toArabicDigits(str: string): string {
  const thai = '๐๑๒๓๔๕๖๗๘๙';
  return str.replace(/[๐-๙]/g, (d) => String(thai.indexOf(d)));
}

function renderSubsectionText(rawText: string, index: number) {
  const text = (rawText || '(ว่าง)').trim();
  const match = text.match(/^(\([๐-๙0-9]+\)|[ก-ฮ]\.)\s*([\s\S]*)$/);
  if (match) {
    return (
      <>
        <span className="font-bold text-teal-700 dark:text-emerald-400 mr-1.5">
          {toArabicDigits(match[1])}
        </span>
        <span>{match[2]}</span>
      </>
    );
  }
  return (
    <>
      <span className="font-bold text-teal-700 dark:text-emerald-400 mr-1.5">
        ({index + 1})
      </span>
      <span>{text}</span>
    </>
  );
}

export const LawDiagramView: React.FC<LawDiagramViewProps> = ({
  diagram,
  showLegend = true,
}) => {
  if (!diagram || !Array.isArray(diagram.paragraphs) || diagram.paragraphs.length === 0) {
    return null;
  }

  return (
    <div className="font-sans space-y-4">
      {/* Optional Title + Legend */}
      {(diagram.title || showLegend) && (
        <div className="space-y-2.5">
          {diagram.title && (
            <div className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <span className="inline-block w-1.5 h-5 rounded-full bg-emerald-500 shrink-0" />
              <span>{diagram.title}</span>
            </div>
          )}

          {showLegend && (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11.5px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border-[1.5px] bg-[#fcfbf8] border-stone-500/80 dark:bg-slate-800 dark:border-slate-500" />
                เงื่อนไข / องค์ประกอบ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border-[1.5px] bg-[#e9f6ee] border-[#2f7d4f] dark:bg-emerald-950/60 dark:border-emerald-500" />
                ผลทางกฎหมาย
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border-[1.5px] bg-[#fceeee] border-[#b83b3b] dark:bg-rose-950/60 dark:border-rose-500" />
                ข้อยกเว้น / ข้อห้าม
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border-[1.5px] bg-[#f3effd] border-[#6d28d9] dark:bg-violet-950/60 dark:border-violet-500" />
                ส่วนขยาย / นิยาม
              </span>
            </div>
          )}
        </div>
      )}

      {/* Paragraphs Flow */}
      <div className="space-y-5">
        {diagram.paragraphs.map((para, pIdx) => (
          <div
            key={para.paragraphNumber || pIdx}
            className="bg-[#faf8f2] dark:bg-slate-900/70 border border-[#e2dac8] dark:border-slate-800 rounded-2xl p-3.5 sm:p-5"
          >
            {/* Paragraph Badge */}
            <div className="mb-3">
              <span className="inline-block bg-[#e7dec8] dark:bg-slate-800 text-[#4a402c] dark:text-amber-200/90 text-xs font-bold px-2.5 py-1 rounded-md">
                {para.paragraphTitle || `วรรค ${para.paragraphNumber || pIdx + 1}`}
              </span>
            </div>

            {/* Nodes */}
            <div className="flex flex-col items-center w-full">
              {para.nodes.map((node, nIdx) => {
                const isLast = nIdx === para.nodes.length - 1;
                const isSubList =
                  node.kind === 'list' ||
                  (node.kind === 'group' &&
                    Array.isArray(node.items) &&
                    node.items.length > 0 &&
                    node.items.some((sub) => /^\([๐-๙0-9]+\)/.test((sub.text || '').trim())));

                return (
                  <React.Fragment key={node.id || `${pIdx}-${nIdx}`}>
                    {isSubList ? (
                      <div className="w-full flex flex-col gap-2 pl-6 relative">
                        {(node.items || []).map((sub, sIdx, arr) => {
                          const isFirstSub = sIdx === 0;
                          const isLastSub = sIdx === arr.length - 1;
                          return (
                            <div
                              key={sub.id || `${node.id}-l-${sIdx}`}
                              className="relative w-full flex items-center"
                            >
                              {/* Vertical trunk line */}
                              <span
                                aria-hidden="true"
                                className="absolute -left-[18px] w-[1.5px] bg-slate-700 dark:bg-slate-500"
                                style={{
                                  top: isFirstSub ? '0px' : '-8px',
                                  bottom: isLastSub ? '50%' : '-8px',
                                }}
                              />
                              {/* Horizontal branch tick */}
                              <span
                                aria-hidden="true"
                                className="absolute -left-[18px] top-1/2 w-[14px] h-[1.5px] bg-slate-700 dark:bg-slate-500"
                              />
                              <div
                                className={`w-full px-3.5 py-2.5 rounded-lg border-[1.5px] text-left text-sm leading-relaxed shadow-2xs ${
                                  NODE_KIND_STYLES[sub.kind] || NODE_KIND_STYLES.condition
                                }`}
                              >
                                {renderSubsectionText(sub.text, sIdx)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : node.kind === 'group' ? (
                      <div
                        className="w-full grid gap-2.5 items-start"
                        style={{
                          gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, 190px), 1fr))`,
                        }}
                      >
                        {(node.items || []).map((sub, sIdx) => {
                          const logicLabel = node.logic === 'AND' ? 'และ' : 'หรือ';
                          const branchText = sub.connectorText
                            ? `▼ ${sub.connectorText}`
                            : sIdx > 0
                            ? `▼ ${logicLabel}`
                            : '';

                          return (
                            <div
                              key={sub.id || `${node.id}-s-${sIdx}`}
                              className="flex flex-col items-center w-full"
                            >
                              <div className="text-xs font-bold text-[#9f2a2a] dark:text-rose-400 mb-1 min-h-[18px] text-center">
                                {branchText}
                              </div>
                              <div
                                className={`w-full px-3.5 py-2.5 rounded-lg border-[1.5px] text-center text-sm leading-relaxed shadow-2xs ${
                                  NODE_KIND_STYLES[sub.kind] || NODE_KIND_STYLES.condition
                                }`}
                              >
                                {sub.text || '(ว่าง)'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        className={`w-full px-3.5 py-2.5 rounded-lg border-[1.5px] text-center text-sm leading-relaxed shadow-2xs ${
                          NODE_KIND_STYLES[node.kind as DiagramNodeKind] || NODE_KIND_STYLES.condition
                        }`}
                      >
                        {node.text || '(ว่าง)'}
                      </div>
                    )}

                    {/* Connector to next node */}
                    {!isLast && (
                      <div
                        className={`flex items-center justify-center gap-1 py-1.5 text-center leading-tight ${
                          node.connectorText && node.connectorText.trim()
                            ? 'text-xs font-bold text-[#9f2a2a] dark:text-rose-400'
                            : 'text-[11px] text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <span>
                          {node.connectorText && node.connectorText.trim()
                            ? `▼ ${node.connectorText.trim()}`
                            : '▼'}
                        </span>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
