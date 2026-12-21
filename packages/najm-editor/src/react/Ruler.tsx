import { memo } from 'react';
import { pageGeometry, type DocumentPage } from '../document/model';
import { PX_MM } from '../page/sheet';
import type { EditorMessages } from './messages';

const round = (mm: number) => Math.round(mm * 10) / 10;

/**
 * The sheet's width as a ruler, as it is shown: its margins in grey, the room
 * to write in white, a mark every five millimetres and a number every
 * centimetre counted from where writing starts. It reads the page only:
 * nothing is changed by it.
 */
export const Ruler = memo(function Ruler({ page, scale, rightToLeft, locale, messages: m }: { page: DocumentPage; scale: number; rightToLeft: boolean; locale: string; messages: EditorMessages }) {
  const { width, margins } = pageGeometry(page);
  const [start, end] = rightToLeft ? [margins.right, margins.left] : [margins.left, margins.right];
  const px = (mm: number) => mm * PX_MM * scale;
  const marks: { at: number; number?: number }[] = [];
  // From where writing starts, both ways, as Word counts.
  for (let mm = 5; start - mm >= 0; mm += 5) marks.push({ at: start - mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  for (let mm = 5; start + mm <= width; mm += 5) marks.push({ at: start + mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  const said = m.rulerSaid.replace('{width}', round(width - start - end).toLocaleString(locale)).replace('{start}', round(start).toLocaleString(locale)).replace('{end}', round(end).toLocaleString(locale));
  const side = rightToLeft ? 'right' : 'left';
  return (
    <div className="ne-ruler" role="img" aria-label={said} title={said} dir={rightToLeft ? 'rtl' : 'ltr'} style={{ width: px(width) }}>
      <span className="ne-ruler-margin" style={{ [side]: 0, width: px(start) }} />
      <span className="ne-ruler-margin" style={{ [rightToLeft ? 'left' : 'right']: 0, width: px(end) }} />
      {marks.map(({ at, number }) => (
        <span key={at} className={number === undefined ? 'ne-tick' : 'ne-tick ne-cm'} style={{ [side]: px(at) }}>{number !== undefined && scale >= 0.45 ? <span>{number.toLocaleString(locale)}</span> : null}</span>
      ))}
    </div>
  );
});
