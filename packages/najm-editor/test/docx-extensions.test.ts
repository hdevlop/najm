import { describe, expect, it } from 'bun:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportDocx, importDocx, type DocxExtensions } from '../src/docx';
import { createDocument } from '../src/document/document';
import type { Block, Json } from '../src/document/model';
import type { EditorHost } from '../src/document/host';
import { host, totalBlock } from './letter';
import { contents } from './word';

type Total = { currency: string; rows: { id: string; label: string; cents: number }[] };
const amount = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
const words = (data: Json) => (data as Total).rows.map((row) => `${row.label} : ${amount(row.cents)}`).join('\n');
const spoken: EditorHost = { ...host, extensions: { 'invoice.total': { ...host.extensions!['invoice.total'], text: words } } };
const asTable = (data: Json): Block[] => [{ id: 't', kind: 'table', rows: [['Article', 'Montant'], ...(data as Total).rows.map((row) => [row.label, amount(row.cents)])], header: true, align: ['left', 'right'] }];
const letter = () => createDocument({
  language: 'fr',
  blocks: [{ id: 'a', kind: 'text', paragraphs: ['Avant le total'] }, totalBlock, { id: 'b', kind: 'text', paragraphs: ['Après le total'] }],
});
/** The file as Word would leave it after one of its parts was changed. */
const changed = (bytes: Uint8Array, part: string, change: (xml: string) => string) => {
  const files = unzipSync(bytes);
  files[part] = strToU8(change(strFromU8(files[part])));
  return zipSync(files);
};
const kinds = (result: { notices: { kind: string }[] }) => result.notices.map((notice) => notice.kind);

describe('a block of the application in Word', () => {
  it('is written as what its handler gives, and nothing of its data is in the file unless it is kept', async () => {
    const extensions: DocxExtensions = { 'invoice.total': { write: asTable } };
    const written = await exportDocx(letter(), { host, extensions });
    expect(kinds(written)).toEqual(['extensionWritten']);
    const file = contents(written.bytes);
    expect(file['word/document.xml']).toContain('<w:tbl>');
    expect(file['word/document.xml']).not.toContain('w:sdt');
    expect(file['word/settings.xml']).not.toContain('docVar');
    expect(Object.values(file).join('')).not.toContain('12550');
    const back = await importDocx(written.bytes, { host });
    expect(back.document.blocks.map((block) => block.kind)).toEqual(['text', 'table', 'text']);
    expect(back.document.blocks[1]).toMatchObject({ rows: [['Article', 'Montant'], ['Papier', '125,50'], ['حبر', '9,00']] });
  });

  it('comes back whole when kept, even where the host does not know it, its neighbours apart', async () => {
    for (const extensions of [{ 'invoice.total': { keep: true } }, { 'invoice.total': { keep: true, write: asTable } }] as DocxExtensions[]) {
      const written = await exportDocx(letter(), { host: spoken, extensions });
      expect(kinds(written)).toContain('kept');
      const file = contents(written.bytes);
      expect(file['word/document.xml']).toContain('<w:tag w:val="najm:total"/>');
      expect(file['word/settings.xml']).toContain('<w:docVar w:name="najm.total"');
      for (const reading of [spoken, {}]) {
        const back = await importDocx(written.bytes, { host: reading });
        expect(back.document.blocks.map((block) => block.kind)).toEqual(['text', 'extension', 'text']);
        expect(back.document.blocks[1]).toMatchObject({ kind: 'extension', type: 'invoice.total', version: 2, data: totalBlock.data });
        expect(back.document.blocks[1].id).not.toBe('total');
        expect(back.notices.map((notice) => notice.kind)).not.toContain('extensionChanged');
      }
    }
  });

  it('changed in Word, is read again by its handler, or kept as the words Word has, and said', async () => {
    const written = await exportDocx(letter(), { host: spoken, extensions: { 'invoice.total': { keep: true } } });
    const edited = changed(written.bytes, 'word/document.xml', (xml) => xml.replace('125,50', '130,00'));
    const plain = await importDocx(edited, { host: spoken });
    expect(plain.document.blocks.map((block) => block.kind)).toEqual(['text', 'text', 'text']);
    expect(plain.document.blocks[1]).toMatchObject({ paragraphs: ['Papier : 130,00', 'حبر : 9,00'] });
    expect(kinds(plain)).toContain('extensionChanged');

    const read = (data: Json, blocks: readonly Block[]): Json => {
      const lines = blocks.flatMap((block) => (block.kind === 'text' ? block.paragraphs : []));
      return { ...(data as Total), rows: (data as Total).rows.map((row, index) => ({ ...row, cents: Math.round(Number(lines[index].split(' : ')[1].replace(',', '.')) * 100) })) };
    };
    const again = await importDocx(edited, { host: spoken, extensions: { 'invoice.total': { read } } });
    expect(again.document.blocks[1]).toMatchObject({ kind: 'extension', data: { currency: 'MAD', rows: [{ label: 'Papier', cents: 13000 }, { label: 'حبر', cents: 900 }] } });
    expect(kinds(again)).toContain('extensionRead');

    // What its handler gives is checked by its definition, and what throws is not used.
    for (const wrong of [() => ({ currency: 'dirham', rows: [] }), () => { throw new Error('no'); }, () => null]) {
      const kept = await importDocx(edited, { host: spoken, extensions: { 'invoice.total': { read: wrong } } });
      expect(kept.document.blocks[1].kind).toBe('text');
      expect(kinds(kept)).toContain('extensionChanged');
    }
  });

  it('is its words when what the file kept is lost or wrong, and twice when Word copied it', async () => {
    const written = await exportDocx(letter(), { host: spoken, extensions: { 'invoice.total': { keep: true } } });
    for (const settings of [(xml: string) => xml.replace(/<w:docVars>.*<\/w:docVars>/u, ''), (xml: string) => xml.replace(/w:val="\{[^"]*"/u, 'w:val="{not json"'), (xml: string) => xml.replace('12550', '125.5')]) {
      const back = await importDocx(changed(written.bytes, 'word/settings.xml', settings), { host: spoken });
      expect(back.document.blocks.map((block) => block.kind)).toEqual(['text', 'text', 'text']);
      expect(kinds(back)).toContain('extensionChanged');
    }
    const twice = changed(written.bytes, 'word/document.xml', (xml) => xml.replace(/<w:sdt>.*<\/w:sdt>/u, (control) => control + control));
    const back = await importDocx(twice, { host: spoken });
    expect(back.document.blocks.map((block) => block.kind)).toEqual(['text', 'extension', 'extension', 'text']);
    expect(new Set(back.document.blocks.map((block) => block.id)).size).toBe(4);
  });

  it('is its words when its handler gives what a document cannot hold', async () => {
    const wrong = [() => [{ ...totalBlock, id: 'x' }], () => [], () => { throw new Error('no'); }, () => [{ id: 'x', kind: 'text', paragraphs: 'not a list' }]];
    for (const write of wrong) {
      const written = await exportDocx(letter(), { host: spoken, extensions: { 'invoice.total': { write: write as never } } });
      expect(kinds(written)).toEqual(['extension']);
    }
    // Without words and without what it gives, it is still refused unless left out.
    await expect(exportDocx(letter(), { host, extensions: { 'invoice.total': { write: () => [] } } })).rejects.toMatchObject({ reason: 'locked' });
  });
});
