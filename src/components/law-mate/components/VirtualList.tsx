import React, { useEffect, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';

export interface VirtualListControl {
  scrollToIndex: (index: number) => void;
}

interface VirtualListProps<T> {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  /** ตัวควบคุมจากภายนอก (เช่นเลื่อนไปมาตราที่ต้องการ) */
  controlRef?: React.MutableRefObject<VirtualListControl | null>;
  estimateSize?: number;
  gap?: number;
  /** ระยะเผื่อด้านบนตอนเลื่อนไปหา (ความสูงแถบหัวที่ติดอยู่) */
  scrollOffset?: number;
}

/**
 * Virtual scrolling แบบเลื่อนทั้งหน้า: เรนเดอร์เฉพาะรายการที่อยู่ในจอ (+ส่วนเผื่อ)
 * ความสูงของแต่ละรายการวัดจริง (เปิด/ปิดโน้ตแล้วความสูงเปลี่ยนได้)
 */
export function VirtualList<T>({
  items,
  getKey,
  renderItem,
  controlRef,
  estimateSize = 240,
  gap = 16,
  scrollOffset = 90,
}: VirtualListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  // ตำแหน่งบนสุดของลิสต์เทียบกับหน้า (เปลี่ยนเมื่อส่วนหัวเปลี่ยน/ปรับขนาดจอ)
  useEffect(() => {
    const measure = () => {
      if (!listRef.current) return;
      const top = listRef.current.getBoundingClientRect().top + window.scrollY;
      setScrollMargin(prev => (Math.abs(prev - top) > 1 ? top : prev));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [items.length]);

  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => estimateSize,
    overscan: 5,
    gap,
    scrollMargin,
    scrollPaddingStart: scrollOffset,
    getItemKey: (i) => getKey(items[i]),
  });

  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      scrollToIndex: (index: number) => virtualizer.scrollToIndex(index, { align: 'start' }),
    };
    return () => { controlRef.current = null; };
  }, [controlRef, virtualizer]);

  return (
    <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
      {virtualizer.getVirtualItems().map((v) => (
        <div
          key={v.key}
          data-index={v.index}
          ref={virtualizer.measureElement}
          style={{
            position: 'absolute',
            // ใช้ top แทน transform: transform จะทำให้ modal แบบ fixed ภายในการ์ดเพี้ยนตำแหน่ง
            top: v.start - scrollMargin,
            left: 0,
            width: '100%',
          }}
        >
          {renderItem(items[v.index], v.index)}
        </div>
      ))}
    </div>
  );
}
