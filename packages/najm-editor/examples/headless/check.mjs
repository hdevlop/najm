// A script with no browser, no React and no server: it reads, checks and
// converts documents with the package alone. Runs on Bun and on Node 20+:
//   bun check.mjs        node check.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkDocument, createDocument, mathTokens, openDocument, serializeDocument } from 'najm-editor';
import { DocxError, exportDocx, importDocx } from 'najm-editor/docx';

const here = (name) => new URL(name, import.meta.url);
const said = [];
const step = async (name, run) => { await run(); said.push(name); console.log(`ok  ${name}`); };

// Nothing of a browser or of React is needed, or there.
assert.equal(typeof globalThis.document, 'undefined');
assert.equal(typeof globalThis.window, 'undefined');
await assert.rejects(import('react'), 'React is not installed beside it');

const text = readFileSync(here('letter.json'), 'utf8');
let letter;

await step('a document is opened from JSON, and what is wrong with one is said', async () => {
  const opened = openDocument(text);
  assert.equal(opened.status, 'ready');
  letter = opened.document;
  assert.deepEqual(checkDocument(letter), []);
  assert.equal(serializeDocument(openDocument(serializeDocument(letter)).document), serializeDocument(letter));
  const broken = openDocument({ ...JSON.parse(text), blocks: [{ id: 'x', kind: 'text', paragraphs: 'not a list' }] });
  assert.equal(broken.status, 'invalid');
  assert.ok(broken.problems.length > 0);
  assert.equal(openDocument('{ not json').status, 'invalid');
  assert.equal(openDocument({ ...JSON.parse(text), schemaVersion: 99 }).status, 'newer');
  assert.deepEqual(mathTokens('3/4').map((token) => token.kind), ['fraction']);
  assert.deepEqual(checkDocument(createDocument({ language: 'ar' })), []);
});

await step('the bilingual letter goes to Word and back with its words, table and page', async () => {
  const { bytes, notices } = await exportDocx(letter, { title: 'Commande' });
  assert.deepEqual(notices.map((notice) => notice.kind), []);
  writeFileSync(here('letter.out.docx'), bytes);
  const back = await importDocx(bytes);
  const words = (document) => document.blocks.flatMap((block) => (block.kind === 'text' ? block.paragraphs : block.kind === 'table' ? block.rows.flat() : []));
  assert.deepEqual(words(back.document), words(letter));
  assert.deepEqual(back.document.page, letter.page);
  assert.equal(back.document.blocks.find((block) => block.kind === 'table').rows[0][1], 'الكمية');
  // Twice over, the same file.
  const again = await exportDocx(back.document, { title: 'Commande' });
  assert.deepEqual(await importDocx(again.bytes).then((read) => words(read.document)), words(letter));
});

await step('a file changed in Word is read, with what changes said', async () => {
  const read = await importDocx(readFileSync(here('edited-in-word.docx')));
  assert.equal(read.document.language.slice(0, 2), 'ar');
  assert.ok(read.document.blocks.some((block) => block.kind === 'table'));
  assert.deepEqual(checkDocument(read.document), []);
  for (const notice of read.notices) assert.ok(['info', 'warning', 'loss'].includes(notice.severity));
  console.log(`    ${read.document.blocks.length} blocks, said: ${read.notices.map((notice) => notice.kind).join(', ') || 'nothing'}`);
});

await step('what is not a Word file is refused with its reason', async () => {
  await assert.rejects(importDocx(new TextEncoder().encode('bonjour')), (error) => error instanceof DocxError && error.reason === 'notDocx');
});

writeFileSync(here('result.json'), JSON.stringify({ runtime: typeof Bun === 'undefined' ? `node ${process.version}` : `bun ${Bun.version}`, passed: said }, null, 2));
