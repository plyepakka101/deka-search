// Shared types & sanitizer for Law Section Diagrams (compatible with Law Diagram Studio JSON)

export type DiagramNodeKind = 'condition' | 'effect' | 'exception' | 'extension';

export interface DiagramSubItem {
  id: string;
  kind: DiagramNodeKind;
  text: string;
  connectorText?: string;
}

export interface DiagramNode {
  id: string;
  kind: DiagramNodeKind | 'group' | 'list';
  text?: string;
  connectorText?: string;
  logic?: 'AND' | 'OR';
  items?: DiagramSubItem[];
}

export interface DiagramParagraph {
  paragraphNumber: number;
  paragraphTitle: string;
  nodes: DiagramNode[];
}

export interface LawSectionDiagram {
  sectionNumber: string;
  title?: string;
  paragraphs: DiagramParagraph[];
}

const VALID_LEAF_KINDS = new Set<DiagramNodeKind>(['condition', 'effect', 'exception', 'extension']);

export function normalizeDiagramSectionNumber(input: unknown): string {
  const thai = '๐๑๒๓๔๕๖๗๘๙';
  return String(input ?? '')
    .replace(/[๐-๙]/g, (d) => String(thai.indexOf(d)))
    .replace(/^มาตรา\s*/i, '')
    .replace(/^ม\.\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toLeafKind(v: unknown): DiagramNodeKind {
  return typeof v === 'string' && VALID_LEAF_KINDS.has(v as DiagramNodeKind)
    ? (v as DiagramNodeKind)
    : 'condition';
}

export function sanitizeDiagramItem(raw: unknown): LawSectionDiagram | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const sectionNumber = normalizeDiagramSectionNumber(obj.sectionNumber);
  if (!sectionNumber) return null;

  const rawParagraphs = Array.isArray(obj.paragraphs) ? obj.paragraphs : [];
  const paragraphs: DiagramParagraph[] = rawParagraphs.map((pRaw, pIdx) => {
    const p = (pRaw && typeof pRaw === 'object' ? pRaw : {}) as Record<string, unknown>;
    const rawNodes = Array.isArray(p.nodes) ? p.nodes : [];

    const nodes: DiagramNode[] = [];
    for (let nIdx = 0; nIdx < rawNodes.length; nIdx++) {
      const nRaw = rawNodes[nIdx];
      const n = (nRaw && typeof nRaw === 'object' ? nRaw : {}) as Record<string, unknown>;
      const id = typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `n-${pIdx + 1}-${nIdx + 1}`;
      const connectorText = typeof n.connectorText === 'string' ? n.connectorText.trim() : '';

      if (n.kind === 'group' || n.kind === 'list') {
        const rawItems = Array.isArray(n.items) ? n.items : [];
        const items: DiagramSubItem[] = rawItems
          .map((sRaw, sIdx) => {
            const s = (sRaw && typeof sRaw === 'object' ? sRaw : {}) as Record<string, unknown>;
            return {
              id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `${id}-s${sIdx + 1}`,
              kind: toLeafKind(s.kind),
              text: typeof s.text === 'string' ? s.text.trim() : '',
              connectorText: typeof s.connectorText === 'string' ? s.connectorText.trim() : '',
            };
          })
          .filter((item) => item.text.length > 0);
        if (items.length > 0) {
          if (n.kind === 'list') {
            nodes.push({
              id,
              kind: 'list',
              connectorText,
              items,
            });
          } else {
            nodes.push({
              id,
              kind: 'group',
              logic: n.logic === 'AND' ? 'AND' : 'OR',
              connectorText,
              items,
            });
          }
        }
        continue;
      }

      const text = typeof n.text === 'string' ? n.text.trim() : '';
      if (!text) continue;

      nodes.push({
        id,
        kind: toLeafKind(n.kind),
        text,
        connectorText,
      });
    }

    if (nodes.length > 0) {
      nodes[nodes.length - 1].connectorText = '';
    }

    return {
      paragraphNumber: Number.isFinite(Number(p.paragraphNumber)) && Number(p.paragraphNumber) > 0
        ? Math.trunc(Number(p.paragraphNumber))
        : pIdx + 1,
      paragraphTitle: typeof p.paragraphTitle === 'string' && p.paragraphTitle.trim()
        ? p.paragraphTitle.trim()
        : `วรรค ${pIdx + 1}`,
      nodes,
    };
  });

  if (paragraphs.length === 0) return null;

  return {
    sectionNumber,
    title: typeof obj.title === 'string' ? obj.title.trim() : '',
    paragraphs,
  };
}
