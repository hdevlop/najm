import { pageGeometry, type DocumentPage } from '../document/model';

/** CSS pixels in a millimetre: 96 to the inch, on a screen and on paper. */
export const PX_MM = 96 / 25.4;
/** From the sheet's edge to its running lines, and from them to the writing, in millimetres. */
export const RUNNING_MM = { edge: 7, gap: 2 } as const;
/** A page number alone, with no footer beside it: from the sheet's edge, and its line. */
const NUMBER_MM = { edge: 6, line: 3 } as const;

/**
 * Where the writing starts and ends on the pages, in millimetres from the
 * sheet's edges, its running lines as tall as drawn (`head`, `foot`): the
 * margins, or further in where a running line needs the room, as Word moves
 * its text. `firstHeader`: whether the first page has the running header.
 */
export function pageRoom(page: DocumentPage, { head = 0, foot = 0, firstHeader = true }: { head?: number; foot?: number; firstHeader?: boolean } = {}) {
  const { width, height, margins, textWidth } = pageGeometry(page);
  const { edge, gap } = RUNNING_MM;
  const below = page.footer ? edge + foot : page.numbers === 'none' ? 0 : NUMBER_MM.edge + NUMBER_MM.line;
  const bottom = below ? Math.max(margins.bottom, below + gap) : margins.bottom;
  const top = page.header || page.headerTable ? Math.max(margins.top, (page.headerTable && page.headerOffset !== undefined ? page.headerOffset : edge) + head + gap) : margins.top;
  const firstTop = firstHeader ? top : margins.top;
  return {
    width, height, textWidth, left: margins.left, right: margins.right, top, firstTop, bottom,
    /** The writing's height, on the first page and on the others. */
    firstBody: height - firstTop - bottom, body: height - top - bottom,
  };
}
export type PageRoom = ReturnType<typeof pageRoom>;

/** The number on a page (`index` from 0) of so many: « 2 / 3 », « 2 », or null for none. */
export function pageNumber({ numbers }: Pick<DocumentPage, 'numbers'>, index: number, count: number): string | null {
  if (numbers === 'none' || (!numbers && count < 2)) return null;
  return numbers === 'number' ? String(index + 1) : `${index + 1} / ${count}`;
}
