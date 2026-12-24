import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ReachedParagraph } from '../commands/commands';
import { textOf } from '../document/text';
import { PX_MM } from '../page/sheet';
import { formatText, sliceText, wholeCharacters, type TextCommand } from '../text/edit';
import { TextContent, type ContentOptions } from './TextContent';

/** The most of a paragraph's words drawn: a few lines say how it is laid out. */
const MOST = 240;

/**
 * A paragraph as a command would leave it, small, as Word's dialog shows it:
 * its own words, drawn as on the page and as wide as there, between the lines
 * of the text around it.
 */
export function ParagraphPreview({ paragraph: { block, index }, format, room, rightToLeft, language, type, options, sample, label }: {
  paragraph: ReachedParagraph; format: TextCommand;
  /** In millimetres, the margins by their side of the sheet. */
  room: { width: number; left: number; right: number };
  rightToLeft: boolean; language: string;
  /** The document's own type (`typeOf`). */
  type: CSSProperties; options: Pick<ContentOptions, 'fonts' | 'math'>;
  /** The words of an empty one. */
  sample: string; label: string;
}) {
  const own = useMemo(() => {
    const start = block.paragraphs.slice(0, index).reduce((at, words) => at + words.length + 1, 0);
    const words = block.paragraphs[index] ?? '';
    const cut = sliceText(block, wholeCharacters(textOf(block.paragraphs), { start, end: start + Math.min(words.length, MOST) }));
    // Its way said: that of the whole paragraph, or of the document for the sample's words.
    return { ...cut, paragraphs: words.trim() ? cut.paragraphs : [sample], layout: [{ index: 0, ...cut.layout?.[0], direction: rightToLeft ? 'rtl' as const : 'ltr' as const, pageBreak: undefined }] };
  }, [block, index, rightToLeft, sample]);
  const shown = useMemo(() => formatText(own, { start: 0, end: textOf(own.paragraphs).length }, format), [own, format]);
  const box = useRef<HTMLDivElement>(null);
  const sheet = room.width + room.left + room.right;
  const [wide, setWide] = useState(0);
  // As wide as the dialog lets it be: known once it is open, and again when a phone is turned.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWide(element.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, wide / (sheet * PX_MM));
  return (
    <div className="ne-preview">
      <span>{label}</span>
      <div ref={box} className="ne-preview-box" aria-hidden="true" dir="ltr">
        {scale > 0 && (
          <div className="ne-preview-sheet ne-type" lang={language} style={{ ...type, width: `${sheet}mm`, paddingLeft: `${room.left}mm`, paddingRight: `${room.right}mm`, left: Math.max(0, (wide - sheet * PX_MM * scale) / 2), transform: `scale(${scale})` }}>
            <div className="ne-preview-lines" />
            <div className="ne-text" dir={rightToLeft ? 'rtl' : 'ltr'}><TextContent content={shown} {...options} /></div>
            <div className="ne-preview-lines" />
          </div>
        )}
      </div>
    </div>
  );
}
