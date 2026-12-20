# najm-editor

A Word-style document editor for any application. It is being extracted step by
step from the exam editor of School, where it is in use.

**Not published yet.** The package is private until its first release is
decided. Today it holds the document itself and the mathematics found in plain
text. The editor comes next.

## The document

Plain JSON: blocks in reading order, each with an id of its own.

```ts
import { createDocument, openDocument, serializeDocument } from 'najm-editor';

const letter = createDocument({
  language: 'fr',
  blocks: [
    { id: 'p1', kind: 'text', paragraphs: ['Objet de la réunion'], runs: [{ start: 0, end: 5, bold: true }] },
    { id: 'p2', kind: 'text', paragraphs: ['مرحبا بكم'], layout: [{ index: 0, direction: 'rtl', align: 'right' }] },
  ],
});
const text = serializeDocument(letter);
const opened = openDocument(text); // { status: 'ready', document, locked, upgraded, original }
```

- A block is a `text`, a `table`, an `image` or an `extension` of the host's.
- `runs` are in order and never overlap. They count UTF-16 units in
  `textOf(paragraphs)`, where a line feed ends a paragraph. A line feed inside a
  paragraph is a soft break: it becomes U+2028 there, one unit too.
- `caretStop` moves by what a reader sees as one character, never into a letter
  with its diacritics or an emoji.
- The page is in millimetres and type in points. `pageGeometry` gives the sheet
  as it is held, with the room to write in.
- No revision, selection or history is in a document. They belong to the editor
  or to the host's own record around it.

### Opening one

`openDocument` takes text or parsed JSON, never throws, and always gives back
what it was given as `original`.

| `status` | What to do |
| --- | --- |
| `ready` | Edit `document`. `upgraded` says it was of an older version: save it with the user's next change, not before. |
| `newer` | A later version of the package wrote it. Show that it cannot be edited here, and keep `original`. |
| `invalid` | `problems` says what is wrong and where, as `blocks[2].runs[0].end` in the block `p2`. |

`createDocument` and `serializeDocument` throw a `DocumentError` with the same
problems, rather than write what could not be opened. `checkDocument` returns
them without throwing.

### What the host decides

```ts
import type { EditorHost } from 'najm-editor';

type Total = { cents: number };

const host: EditorHost = {
  extensions: {
    'invoice.total': {
      version: 2,
      check: (data) => (Number.isSafeInteger((data as Total).cents) ? [] : [{ path: 'cents', message: 'must be whole cents' }]),
      upgrade: { 1: (data) => ({ cents: Math.round((data as { amount: number }).amount * 100) }) },
    },
  },
  annotations: { 'invoice.due': (value) => (typeof value === 'string' ? [] : [{ message: 'must be a day' }]) },
  limits: { blocks: 300 },
  resolveAsset: (src) => (src.startsWith('asset:') ? `/files/${src.slice(6)}` : null),
  newId: () => crypto.randomUUID(),
};
```

- **Extensions** are blocks with a namespaced type, a version and a JSON
  payload. A `check` that throws counts as a refusal. **Annotations** are JSON values on a paragraph, such as a score.
  Neither holds code.
- **A block the host does not know**, or of a version it cannot bring up, opens
  in `locked` and stays as it was written. Show a placeholder for it, and do not
  export the document as if it were whole. `checkChange(before, after, host)`
  refuses an edit that drops or alters one; moving it is allowed.
- **Blocks from outside**, as a clipboard's, go through `checkBlocks`, which
  refuses unknown ones. `copyBlocks` gives copies ids of their own.
- **Pictures** are `data:` URLs of PNG, JPEG or WebP unless `resolveAsset` says
  otherwise.

### Changing the format

Any change to what a field may hold takes a new `SCHEMA_VERSION`, a pure step
in `src/document/upgrade.ts` and an example in the tests. It is apart from the
package's version and from each extension's.

## Mathematics

`mathTokens` finds the fractions, powers, indices and roots written in a text,
in Latin or Arabic letters and digits. The text keeps every character: a token
only says where something is, so carets, undo and search go on working on it as
on any words.

```ts
import { mathTokens } from 'najm-editor';

mathTokens('3/4 + x^2');
// [
//   { kind: 'fraction', start: 0, end: 3,
//     num: { start: 0, end: 1, grouped: false, inner: [] },
//     den: { start: 2, end: 3, grouped: false, inner: [] } },
//   { kind: 'power', start: 7, end: 9,
//     exponent: { start: 8, end: 9, grouped: false, inner: [] } },
// ]
```

- Offsets count UTF-16 units, as JavaScript strings do.
- `grouped` marks an operand in brackets that only group it, as in
  `(x+1)/(2)`: they are kept in the text and need not be drawn. `inner` is the
  mathematics inside them.
- Dates, school years, units and file names (`2021/06/12`, `2025 - 2026`,
  `km/h`, `fichier_2`) are not mathematics.

## Entries

| Import | Runs in | Holds |
| --- | --- | --- |
| `najm-editor` | anywhere | The portable core, document and mathematics: no DOM, no React, no dependency |

The React editor, its styles and the Word conversion will be entries of their
own, so that importing the core never loads them.

## Develop

Run from the repository root.

```sh
bun run --cwd packages/najm-editor typecheck
bun run --cwd packages/najm-editor build
bun run --cwd packages/najm-editor test
```

The tests install the built package in a folder of its own, so build first.
