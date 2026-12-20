import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportDocx, importDocx } from '../src/docx';
import { applyCommand } from '../src/commands/commands';
import { textOf } from '../src/document/text';
import type { EditorDocument } from '../src/document/model';
import { lookOf } from './word';
import { wordLetter } from './word-letters';

/**
 * The letters as Word itself saved them once a person had changed them there
 * (`fixtures/word.ps1`): what Word rewrites of a file is in them.
 */
const saved = (language: string) => readFileSync(join(import.meta.dir, 'fixtures', `${language}-word.docx`));
const EDITED = {
  fr: { was: 'avec soin', now: 'au plus vite', added: 'Une ligne de plus, écrite dans Word.', item: 'Stylos bleus', cells: ['Encre et papier', 'Total'], typed: 'Ajouté ici. ' },
  ar: { was: 'بعناية', now: 'في أقرب وقت', added: 'سطر أضيف في وورد.', item: 'أقلام زرقاء', cells: ['حبر وورق', 'المجموع'], typed: 'أضيف هنا. ' },
} as const;

/** The letter as it is once it has Word's changes: what the file must be read as. */
function changed(language: 'fr' | 'ar'): EditorDocument {
  const { was, now, added, item, cells } = EDITED[language];
  const letter = wordLetter(language);
  for (const block of letter.blocks) {
    if (block.id === 'body' && block.kind === 'text') {
      const value = textOf(block.paragraphs);
      const at = value.indexOf(was);
      const paragraphs = block.paragraphs.map((paragraph) => paragraph.replace(was, now).replace('(x+1)/2 − x^2', '(x+1)/5 − x^3'));
      paragraphs.splice(6, 0, item);
      paragraphs.splice(3, 0, added);
      // Each change moves the looks after it.
      const moved = (offset: number) => offset + (offset > at ? now.length - was.length + added.length + 1 : 0) + (offset > value.indexOf(block.paragraphs[6]) - 1 ? item.length + 1 : 0);
      block.runs = [...block.runs!.map((run) => ({ ...run, start: moved(run.start), end: moved(run.end) })), { start: at, end: at + now.length, color: '0070c0' }].sort((a, b) => a.start - b.start);
      const [title, after, indent, first, second, airy, last] = block.layout!;
      block.layout = [title, after, { index: 3, after: 6 }, { ...indent, index: 4 }, { ...first, index: 5 }, { ...second, index: 6 }, { index: 7, list: 'number' }, { ...airy, index: 8 }, { ...last, index: 9 }];
      block.paragraphs = paragraphs;
    } else if (block.kind === 'table') {
      block.rows[2][0] = cells[0];
      block.rows.push([cells[1], '', '']);
      block.heights!.push(null);
      block.merges!.push({ row: 3, column: 0, rows: 1, columns: 2 });
    }
  }
  return letter;
}

describe.each(['fr', 'ar'] as const)('a letter changed in Word itself (%s)', (language) => {
  it('is read as it was, with the changes; « Classe » and « (2 pts) » are its words', async () => {
    const { document, notices } = await importDocx(saved(language));
    const [read, wanted] = [lookOf(document), lookOf(changed(language))];
    // Word gives an empty cell no direction of its own.
    expect(JSON.parse(JSON.stringify(read).replaceAll('"way":"ltr","align":"right","before":0,"after":0,"looks":[]', '"way":"","looks":[]'))).toEqual(JSON.parse(JSON.stringify(wanted).replaceAll(/"way":"(?:ltr|rtl)","align":"right","before":0,"after":0,"looks":\[\]/gu, '"way":"","looks":[]')));
    expect(notices.map(({ kind, count }) => [kind, count])).toEqual([['mathConverted', 1]]);
  });

  it('stays the same through an edit, a file, and back, twice', async () => {
    const { typed } = EDITED[language];
    let { document } = await importDocx(saved(language));
    for (let round = 1; round <= 2; round++) {
      const text = document.blocks.find((block) => block.kind === 'text')!;
      const edited = applyCommand(document, { blockId: text.id, start: 0, end: 0 }, { type: 'insertText', text: typed });
      if (edited.status !== 'done') throw new Error(edited.status);
      document = edited.document;
      const back = await importDocx((await exportDocx(document)).bytes);
      expect(lookOf(back.document)).toEqual(lookOf(document));
      expect(back.document.blocks.flatMap((block) => (block.kind === 'text' ? block.paragraphs : []))[0]).toStartWith(typed.repeat(round));
      expect(back.notices.map((notice) => notice.kind)).toEqual(['mathConverted']);
      document = back.document;
    }
  });
});
