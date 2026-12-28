import { describe, expect, it } from 'bun:test';
import { strFromU8, unzipSync } from 'fflate';
import { DocxError, exportDocx, importDocx } from '../src/docx';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { encodeAsset } from '../src/document/assets';
import type { EditorDocument } from '../src/document/model';
import { host, letter, totalBlock } from './letter';
import { anyDocument, contents, jpeg, kinds, lookOf, png } from './word';
import { formatText } from '../src/text/edit';
import { draggedIndents, indentChange } from '../src/react/indentDrag';

const src = { png: encodeAsset({ mediaType: 'image/png', bytes: png(40, 20) }), jpeg: encodeAsset({ mediaType: 'image/jpeg', bytes: jpeg(80, 40) }) };
const text = (paragraphs: string[], more: object = {}) => ({ id: 'p', kind: 'text' as const, paragraphs, ...more });
const french = (...blocks: EditorDocument['blocks']) => createDocument({ language: 'fr', blocks });

describe('a document written to Word and read back', () => {
  it('keeps margins dragged on the rulers, to the tenth of a millimetre', async () => {
    for (const margins of [{ top: 25, right: 20, bottom: 35, left: 32.4 }, { top: 0, right: 0, bottom: 0, left: 180 }, { top: 12.7, right: 19.1, bottom: 41.3, left: 0.1 }]) {
      const document = { ...french(text(['Lettre'])), page: { size: 'A4' as const, orientation: 'portrait' as const, margins } };
      expect(checkDocument(document)).toEqual([]);
      expect((await importDocx((await exportDocx(document)).bytes)).document.page.margins).toEqual(margins);
    }
  });

  it('writes an item’s number as large as its first words, in their font, and bold with them', async () => {
    const document = french(text(['Seize', 'Usuel'], { runs: [{ start: 0, end: 5, pt: 16, font: 'Calibri', bold: true, underline: true }], layout: [{ index: 0, list: 'number' }, { index: 1, list: 'number' }] }));
    const { bytes } = await exportDocx(document);
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    const marks = Array.from(xml.matchAll(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:numPr>(?:(?!<\/w:pPr>).)*<\/w:pPr>/gu), ([props]) => props);
    expect(marks).toHaveLength(2);
    expect(marks[0]).toEndWith('<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:pPr>');
    expect(marks[1]).not.toContain('<w:rPr>');
    expect((await importDocx(bytes)).document.blocks).toMatchObject([{ paragraphs: ['Seize', 'Usuel'], layout: [{ index: 0, list: 'number' }, { index: 1, list: 'number' }] }]);
  });

  it('writes a school year of an Arabic line apart, from left to right: Word would turn its two years round', async () => {
    const lines = ['السنة الدراسية : 2026/2027', 'الموسم 2026/2027 القسم 6', 'احسب 2027/2026 + 1'];
    const document = { ...createDocument({ language: 'ar', blocks: [text(lines)] }) };
    const { bytes } = await exportDocx({ ...document, page: { ...document.page, header: 'الموسم 2026/2027' } });
    const files = unzipSync(bytes);
    const runs = Object.keys(files).filter((name) => /^word\/(?:document|header\d*)\.xml$/u.test(name))
      .flatMap((name) => Array.from(strFromU8(files[name]).matchAll(/<w:r>(?:(?!<\/w:r>).)*2026\/2027(?:(?!<\/w:r>).)*<\/w:r>/gu), ([found]) => found));
    expect(runs.length).toBeGreaterThanOrEqual(3);
    for (const found of runs) { expect(found).not.toContain('<w:rtl/>'); expect(found).toContain('>2026/2027<'); }
    const back = (await importDocx(bytes)).document;
    expect(back.blocks).toMatchObject([{ paragraphs: lines }]);
    expect(back.page.header).toBe('الموسم 2026/2027');
  });

  it('keeps indents dragged on the ruler, in a French and an Arabic paragraph, to the twentieth of a point', async () => {
    const was = { start: 0, end: 0, firstLine: 0 };
    const room = { width: 160, startMargin: 25, endMargin: 25 };
    const dragged = [
      indentChange('first', draggedIndents('first', was, 10, room)),
      indentChange('hanging', draggedIndents('hanging', { start: 36, end: 0, firstLine: 0 }, 7.3, room, 0.1)),
      indentChange('both', draggedIndents('both', was, 12.7, room, 0.1)),
      { ...indentChange('end', draggedIndents('end', was, -15, room)), direction: 'rtl' as const },
    ];
    const layout = dragged.map((each, index) => Object.fromEntries(Object.entries({ index, ...each }).filter(([, value]) => value !== undefined)));
    const document = french(text(['Un', 'Deux', 'Trois', 'أربعة'], { layout }));
    expect(checkDocument(document)).toEqual([]);
    const back = (await importDocx((await exportDocx(document)).bytes)).document.blocks[0] as { layout?: unknown };
    // The Arabic paragraph's direction comes back as its words say it, not as a field.
    const indents = (all: unknown) => (all as Record<string, unknown>[]).map(({ direction: _, ...rest }) => rest);
    expect(indents(back.layout)).toEqual(indents(layout));
  });

  it('keeps indents typed in centimetres, in a French and an Arabic paragraph', async () => {
    const cm = 72 / 2.54;
    const typed = formatText(text(['Un\tdeux', 'Trois']), { start: 0, end: 13 }, { paragraph: { indentEnd: -1.05 * cm, before: 4.5, after: 12 }, indents: { outer: 0.5 * cm, firstLine: -0.75 * cm } });
    const arabic = { ...formatText(text(['أربعة']), { start: 0, end: 5 }, { paragraph: { indentEnd: 2 * cm }, indents: { outer: 1.27 * cm, firstLine: 1.25 * cm } }), id: 'q' };
    const document = french(typed, arabic);
    expect(checkDocument(document)).toEqual([]);
    const back = (await importDocx((await exportDocx(document)).bytes)).document.blocks as { layout?: Record<string, unknown>[] }[];
    const layouts = back.flatMap((each) => (each.layout ?? []).map(({ index: _, direction: __, ...rest }) => rest));
    const first = { before: 4.5, after: 12, indentStart: 35.45, indentEnd: -29.75, firstLine: -21.25 };
    expect(layouts).toEqual([first, first, { indent: 1, indentEnd: 56.7, firstLine: 35.45 }]);
  });

  it('keeps a paragraph with the next as Word does, but in a cell', async () => {
    const document = french(text(['Je trace :', 'Une droite.', 'Un point.'], { layout: [{ index: 0, title: true }, { index: 1, keepNext: true, indent: 1 }] }));
    expect(checkDocument(document)).toEqual([]);
    const back = (await importDocx((await exportDocx(document)).bytes)).document.blocks[0] as { layout?: Record<string, unknown>[] };
    expect(back.layout?.map(({ index, title, keepNext }) => [index, title, keepNext])).toEqual([[0, true, undefined], [1, undefined, true]]);
    const grid = { id: 't', kind: 'table' as const, rows: [['a']], align: ['left' as const], header: false, formats: [{ row: 0, column: 0, layout: [{ index: 0, keepNext: true }] }] };
    expect(checkDocument({ ...document, blocks: [grid] } as never)).not.toEqual([]);
  });

  it('keeps a picture at the foot of its page, and its frame', async () => {
    const border = { width: 3, color: '1f2937', shadow: true as const };
    const picture = { kind: 'image' as const, src: `data:image/png;base64,${btoa(String.fromCharCode(...png(400, 200)))}`, width: 30, ratio: 2 };
    const document = french(text(['Avant']), { ...picture, id: 'x', align: 'right', foot: true, border }, { ...picture, id: 'y', align: 'center', border: { width: 0.5, color: '000000' } }, { ...text(['Après']), id: 'z' });
    const back = (await importDocx((await exportDocx(document)).bytes)).document.blocks;
    expect(back.filter((block) => block.kind === 'image').map(({ align, foot, border: line }) => [align, foot, line])).toEqual([['right', true, border], ['center', undefined, { width: 0.5, color: '000000' }]]);
  });

  it('looks the same, twice over, whatever is in it', async () => {
    const failed: unknown[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      const document = anyDocument(seed, src);
      expect(checkDocument(document)).toEqual([]);
      const first = await importDocx((await exportDocx(document)).bytes);
      const second = await importDocx((await exportDocx(first.document)).bytes);
      const [before, after, again] = [document, first.document, second.document].map(lookOf);
      if (!Bun.deepEquals(before, after) || !Bun.deepEquals(after, again)) failed.push({ seed, before, after, again });
      // Nothing is lost, and nothing is said that was not there.
      // Tab stops are kept but not yet drawn at their places: said, until they are.
      expect(first.notices.filter((notice) => !['mathConverted', 'numbering'].includes(notice.kind))).toEqual([]);
    }
    if (failed.length) expect((failed[0] as { after: unknown }).after).toEqual((failed[0] as { before: unknown }).before);
    expect(failed.length).toBe(0);
  }, 120_000);

  it('keeps the letter, its application’s blocks said and never lost unasked', async () => {
    const { blocks, ...same } = letter();
    const logo = { ...blocks[0], src: src.png } as (typeof blocks)[number];
    const grid = blocks[3].kind === 'table' ? { ...blocks[3], pictures: blocks[3].pictures?.map((picture) => ({ ...picture, src: src.png })) } : blocks[3];
    const document: EditorDocument = { ...same, blocks: [logo, blocks[1], blocks[2], grid, blocks[4]] };
    const refused = await exportDocx(document, { host }).then(() => null, (error: unknown) => error);
    expect(refused).toBeInstanceOf(DocxError);
    expect(refused).toMatchObject({ reason: 'locked', detail: { blocks: [{ blockId: 'total', type: 'invoice.total', reason: 'unwritten' }] } });
    // The same letter where the invoices are not known at all.
    expect(await exportDocx(document).catch((error: DocxError) => [error.reason, error.detail.blocks?.map((block) => block.reason)])).toEqual(['locked', ['unknown', 'unknown']]);

    const left = await exportDocx(document, { host, leaveOut: true });
    expect(kinds(left)).toEqual(['wrappedPicture', 'leftOut', 'annotation']);
    const spoken = { ...host, extensions: { 'invoice.total': { ...host.extensions!['invoice.total'], text: () => 'Papier : 125,50\nTotal : 134,50 MAD' } } };
    const said = await exportDocx(document, { host: spoken });
    expect(said.notices.find((notice) => notice.kind === 'extension')).toMatchObject({ severity: 'warning', count: 1, places: [{ blockId: 'total' }] });
    const back = (await importDocx(said.bytes)).document;
    expect(back.blocks.at(-1)).toMatchObject({ kind: 'text', paragraphs: ['Papier : 125,50', 'Total : 134,50 MAD'] });
    const { blocks: shown } = lookOf(back);
    expect(shown.slice(0, 3)).toEqual(lookOf({ ...document, blocks: document.blocks.slice(0, 4) }).blocks);
  });

  it('is the same file each time, and leaves the document as it was', async () => {
    const document = anyDocument(7, src);
    const before = JSON.stringify(document);
    const [one, other] = [await exportDocx(document), await exportDocx(document)];
    expect(Bun.deepEquals(one.bytes, other.bytes)).toBe(true);
    expect(JSON.stringify(document)).toBe(before);
  });

  it('counts a list on past a table, and from one in each cell', async () => {
    const document = french(
      text(['un', 'deux'], { layout: [{ index: 0, list: 'number' }, { index: 1, list: 'number' }] }),
      { id: 't', kind: 'table', rows: [['a\nb', 'c']], align: ['left', 'left'], header: false, formats: [{ row: 0, column: 0, layout: [{ index: 0, list: 'number' }, { index: 1, list: 'number' }] }, { row: 0, column: 1, layout: [{ index: 0, list: 'number' }] }] },
      text(['trois', 'fin'], { id: 'q', layout: [{ index: 0, list: 'number' }] }),
    );
    const { document: back, notices } = await importDocx((await exportDocx(document)).bytes);
    expect(lookOf(back)).toEqual(lookOf(document));
    expect(notices).toEqual([]);
  });

  it('keeps an empty page, a blank line, and the line after a last table', async () => {
    const table = { id: 't', kind: 'table' as const, rows: [['x']], align: ['left' as const], header: false };
    for (const blocks of [[table, { ...table, id: 'u' }], [text(['', 'mot', '', ''])], [table, text([''])], [text(['a'], { layout: [{ index: 0, pageBreak: true }] }), table, text(['', 'b'], { id: 'q', layout: [{ index: 0, pageBreak: true }] })]]) {
      const document = french(...blocks);
      expect(lookOf((await importDocx((await exportDocx(document)).bytes)).document)).toEqual(lookOf(document));
    }
  });
});

describe('what the file says', () => {
  it('has nothing of who, when, where or with what it was written', async () => {
    const photo = encodeAsset({ mediaType: 'image/jpeg', bytes: jpeg(80, 40, { orientation: 1, said: 'GPS 33.57 SecretCamera' }) });
    const drawn = encodeAsset({ mediaType: 'image/png', bytes: png(40, 20, 'Secret Author') });
    const picture = { kind: 'image' as const, width: 30, ratio: 2, align: 'left' as const };
    const { bytes } = await exportDocx(french({ id: 'secret-id', src: photo, ...picture }, { id: 'b2', src: drawn, ...picture }, { ...totalBlock, id: 'secret-total' }, text(['mot'])), { host, leaveOut: true, title: 'Lettre & <suite>' });
    const files = contents(bytes);
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/footer1.xml', 'word/media/image1.jpeg', 'word/media/image2.png', 'word/numbering.xml', 'word/settings.xml', 'word/styles.xml',
    ]);
    expect(Object.values(files).join('\n')).not.toMatch(/secret|GPS|Papier|12550|creator|modified|rsid|author/iu);
    expect(files['docProps/core.xml']).toContain('<dc:title>Lettre &amp; &lt;suite&gt;</dc:title></cp:coreProperties>');
    // No address but the names of the formats.
    for (const [, address] of Object.values(files).join('\n').matchAll(/"(https?:[^"]+)"/gu)) expect(address).toMatch(/^http:\/\/(?:schemas\.(?:openxmlformats|microsoft)|purl)\./u);
    expect(Object.keys(contents((await exportDocx(french(text(['mot'])))).bytes))).not.toContain('docProps/core.xml');
  });

  it('writes a picture once however many times it is shown, and says what it cannot write', async () => {
    const webp = 'data:image/webp;base64,UklGRhYAAABXRUJQVlA4TAoAAAAvCcAEAAAAAAA=';
    const picture = (id: string, of: string) => ({ id, kind: 'image' as const, src: of, width: 30, ratio: 2, align: 'left' as const });
    const document = french(picture('a', src.png), picture('b', src.png), picture('c', webp), text(['mot']));
    // Never written without a picture unasked.
    expect(await exportDocx(document).catch((error: DocxError) => [error.reason, error.detail.pictures])).toEqual(['pictures', [{ blockId: 'c', near: '', reason: 'pictureFormat', asset: expect.stringMatching(/^data:\d+:[0-9a-f]{8}$/u) }]]);
    const plain = await exportDocx(document, { leaveOut: true });
    expect(plain.notices).toEqual([expect.objectContaining({ kind: 'pictureFormat', severity: 'loss', places: [{ near: '', blockId: 'c' }] })]);
    expect(Object.keys(contents(plain.bytes)).filter((name) => name.includes('media'))).toEqual(['word/media/image1.png']);
    const asked: number[] = [];
    const made = await exportDocx(document, { preparePicture: (_, { width }) => { asked.push(width); return { mediaType: 'image/png', bytes: png(10, 5) }; } });
    expect([made.notices, asked]).toEqual([[], [48]]);
    const gone = { ...document, blocks: [picture('a', 'asset:1'), text(['mot'])] };
    await expect(exportDocx(gone, { host: { resolveAsset: (of) => of } })).rejects.toMatchObject({ reason: 'pictures', detail: { pictures: [{ blockId: 'a', reason: 'picture' }] } });
    // A document of one picture that cannot be read is not written empty.
    await expect(exportDocx({ ...document, blocks: [picture('a', 'asset:1')] }, { host: { resolveAsset: (of) => of } })).rejects.toMatchObject({ reason: 'pictures' });
    const lost = await exportDocx(gone, { host: { resolveAsset: (of) => of }, leaveOut: true });
    expect(kinds(lost)).toEqual(['picture']);
  });

  it('asks about everything it would leave out at once, and leaves out only what was agreed to', async () => {
    const picture = (id: string) => ({ id, kind: 'image' as const, src: 'asset:gone', width: 30, ratio: 2, align: 'left' as const });
    const unknown = { id: 'other', kind: 'extension' as const, type: 'other.app', version: 1, data: {} };
    const asked = { host: { resolveAsset: (of: string) => of } };
    const base = french(text(['mot']));
    const both: EditorDocument = { ...base, blocks: [...base.blocks, unknown, picture('a')] };
    const refused = await exportDocx(both, asked).catch((error: DocxError) => error);
    expect(refused).toMatchObject({ reason: 'locked', detail: { blocks: [{ blockId: 'other', reason: 'unknown' }], pictures: [{ blockId: 'a', reason: 'picture' }] } });
    const { detail } = refused as DocxError;
    // What was agreed to, and only that.
    expect(kinds(await exportDocx(both, { ...asked, leaveOut: detail })).sort()).toEqual(['leftOut', 'picture']);
    await expect(exportDocx(both, { ...asked, leaveOut: { blocks: detail.blocks } })).rejects.toMatchObject({ reason: 'locked', detail: { pictures: [{ blockId: 'a' }] } });
    // Changed since: one more picture lost is asked about again.
    await expect(exportDocx({ ...both, blocks: [...both.blocks, picture('b')] }, { ...asked, leaveOut: detail })).rejects.toMatchObject({ detail: { pictures: [{ blockId: 'a' }, { blockId: 'b' }] } });
  });

  it('knows each block by what it is: another one under the same id, or this one changed, is asked about again', async () => {
    const base = french(text(['mot']));
    const withBlock = (type: string, data: Record<string, string>, version = 1): EditorDocument => ({ ...base, blocks: [...base.blocks, { id: 'x', kind: 'extension', type, version, data }] });
    const comment = withBlock('teacher.comment', { note: 'Bien' });
    const refused = await exportDocx(comment).catch((error: DocxError) => error);
    // Copied first: a matcher in `toMatchObject` takes the place of what it matched.
    const agreed = { leaveOut: structuredClone((refused as DocxError).detail) };
    expect(refused).toMatchObject({ reason: 'locked', detail: { blocks: [{ blockId: 'x', type: 'teacher.comment', version: 1 }] } });
    expect((refused as DocxError).detail.blocks?.[0].content).toMatch(/^[0-9a-f]{8}$/u);
    expect(kinds(await exportDocx(comment, agreed))).toContain('leftOut');
    // A question in its place, the same id: never left out unasked.
    await expect(exportDocx(withBlock('exam.question', { note: 'Bien' }), agreed)).rejects.toMatchObject({ reason: 'locked', detail: { blocks: [{ blockId: 'x', type: 'exam.question' }] } });
    // The same comment, changed, or of another version.
    await expect(exportDocx(withBlock('teacher.comment', { note: 'Très bien' }), agreed)).rejects.toMatchObject({ reason: 'locked' });
    await expect(exportDocx(withBlock('teacher.comment', { note: 'Bien' }, 2), agreed)).rejects.toMatchObject({ reason: 'locked' });
  });

  it('knows each picture by where it is and what it is: agreeing to one leaves out no other', async () => {
    const base = french(text(['mot']));
    const shown = ['asset:one', 'asset:two'].map((asset) => ({ row: 0, column: 0, src: asset, width: 10, ratio: 2 }));
    const document: EditorDocument = { ...base, blocks: [...base.blocks, { id: 't', kind: 'table', rows: [['case']], align: ['left'], header: false, pictures: shown }] };
    // Only `missing` cannot be read; the other is a picture.
    const bytes = { mediaType: 'image/png', bytes: png(40, 20) };
    const asked = (missing: string) => ({ host: { resolveAsset: (of: string) => of, loadAsset: (of: string) => (of === missing ? null : bytes) } });
    const first = await exportDocx(document, asked('asset:one')).catch((error: DocxError) => error);
    expect(first).toMatchObject({ reason: 'pictures', detail: { pictures: [{ blockId: 't', asset: 'asset:one', cell: { row: 0, column: 0 } }] } });
    const agreed = (first as DocxError).detail;
    expect(kinds(await exportDocx(document, { ...asked('asset:one'), leaveOut: agreed }))).toContain('picture');
    // Tried again: the first can be read now, and another cannot, in the same cell and with the same words.
    const second = await exportDocx(document, { ...asked('asset:two'), leaveOut: agreed }).catch((error: DocxError) => error);
    expect(second).toMatchObject({ reason: 'pictures', detail: { pictures: [{ blockId: 't', asset: 'asset:two', cell: { row: 0, column: 0 } }] } });
    // A picture held in the document is known by a short print of it, never by its bytes.
    const held = await exportDocx(french({ id: 'h', kind: 'image', src: 'data:image/png;base64,AAAA', width: 30, ratio: 2, align: 'left' }, text(['mot']))).catch((error: DocxError) => error);
    expect((held as DocxError).detail.pictures?.[0].asset).toMatch(/^data:\d+:[0-9a-f]{8}$/u);
  });

  it('counts pictures alike: one more lost where one was agreed to is asked about again', async () => {
    const asked = { host: { resolveAsset: (of: string) => of } };
    const table = (sources: string[]): EditorDocument => {
      const base = french(text(['mot']));
      const pictures = sources.map((src) => ({ row: 0, column: 0, src, width: 10, ratio: 1 }));
      return { ...base, blocks: [...base.blocks, { id: 't', kind: 'table', rows: [['case']], align: ['left'], header: false, pictures }] };
    };
    const one = await exportDocx(table(['asset:gone']), asked).catch((error: DocxError) => error);
    expect(one).toMatchObject({ reason: 'pictures', detail: { pictures: [{ blockId: 't' }] } });
    // The same picture twice in the same cell: two alike, and only one agreed to.
    const two = table(['asset:gone', 'asset:other']);
    const refused = await exportDocx(two, { ...asked, leaveOut: (one as DocxError).detail }).catch((error: DocxError) => error);
    expect(refused).toMatchObject({ reason: 'pictures', detail: { pictures: [{ blockId: 't' }, { blockId: 't' }] } });
    expect(kinds(await exportDocx(two, { ...asked, leaveOut: (refused as DocxError).detail }))).toContain('picture');
  });

  it('turns a photograph kept on its side as it shows, and back', async () => {
    for (let orientation = 2; orientation <= 8; orientation++) {
      const photo = encodeAsset({ mediaType: 'image/jpeg', bytes: jpeg(80, 40, { orientation }) });
      const document = french({ id: 'a', kind: 'image', src: photo, width: 30, ratio: orientation > 4 ? 0.5 : 2, align: 'left', crop: { left: 10, top: 20, right: 0, bottom: 5 } }, text(['mot']));
      const { bytes } = await exportDocx(document);
      expect(contents(bytes)['word/document.xml']).toMatch(/<a:xfrm(?: rot="\d+")?(?: flipH="1")?>/u);
      const { document: back, notices } = await importDocx(bytes);
      expect(notices).toEqual([]);
      const [shown] = back.blocks;
      const own = document.blocks[0];
      expect(shown.kind === 'image' && own.kind === 'image' && { ...shown, id: 'a', src: '' }).toEqual({ ...own, src: '' } as never);
      // The way it is held is said in the picture again.
      expect(shown.kind === 'image' && atob(shown.src.split(',')[1]).slice(2, 64)).toContain(`\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(orientation)}`);
    }
  });

  it('puts the header on the first page only when the application does', async () => {
    const document = createDocument({ language: 'ar', page: { size: 'A4', orientation: 'portrait', header: 'رأس', footer: 'Bas', numbers: 'total' }, blocks: [text(['كلمة'])] });
    const [every, others] = [contents((await exportDocx(document)).bytes), contents((await exportDocx(document, { host: { firstPageHeader: false } })).bytes)];
    expect(every['word/document.xml']).not.toContain('titlePg');
    expect(others['word/document.xml']).toContain('<w:titlePg/>');
    expect(others['word/footer2.xml']).toBe(others['word/footer1.xml']);
  });

  it('refuses what is no document, and stops when asked', async () => {
    await expect(exportDocx({ ...letter(), blocks: [text(['a']), text(['b'])] })).rejects.toMatchObject({ reason: 'invalid' });
    const reason = new Error('stopped');
    await expect(exportDocx(french(text(['a'])), { signal: { aborted: true, reason } })).rejects.toBe(reason);
    const steps: number[] = [];
    await exportDocx(anyDocument(3, src), { onProgress: (done) => steps.push(done) });
    expect(steps.at(-1)).toBe(1);
    expect(steps).toEqual(steps.toSorted((a, b) => a - b));
  });
});
