# najm-editor

A Word-style document editor for any application. It is being extracted step by
step from the exam editor of School, where it is in use.

**Not published yet.** The package is private until its first release is
decided. Today its React editor writes and formats texts, selects, copies,
pastes and replaces across blocks, and looks for words. Tables and pictures are
pasted, formatted and deleted, but have no tools of their own yet. Pages,
printing and Word files are still to come.

## The editor

```tsx
'use client';

import { createDocument } from 'najm-editor';
import { NDocumentEditor } from 'najm-editor/react';
import 'najm-editor/styles.css';
import { useState } from 'react';

export function LetterEditor() {
  const [value, setValue] = useState(() => createDocument({ language: 'fr' }));
  return <NDocumentEditor value={value} onChange={setValue} locale="fr" />;
}
```

It needs React 18.2 or 19, and no provider. `apps/playground` shows it at
`/editor`.

**The document is the host's**, as a controlled field's value is. `onChange`
receives the next one with what was done (`operation`, `base`, `selection`).

- Give it back as `value` in the same turn, and save it in your own time. One
  that does not come back is undone on the page too.
- Return `false` to refuse it: the text, the caret and the history stay as they
  were. What the document's own rules refuse goes to `onRefused` with its
  `reason`, and changes nothing either.
- Another document given from outside starts a new history. The same content in
  new objects does not.

| Prop | What it does |
| --- | --- |
| `host` | What the application brings (`EditorHost`, below). Keep the same object between renders. |
| `readOnly` | The same drawing, to read, select and copy. Nothing writes, commands included. |
| `permissions` | `{ copy: false }` refuses copying, cutting and dragging out. |
| `locale`, `messages` | The editor's own words: `en`, `fr`, `ar` or `es`, and your own for any of them. Apart from the document's `language` and each paragraph's direction. |
| `toolbar` | `false` for none, or a function of `(state, commands)` drawing yours. |
| `fonts` | The CSS of each font name your documents use. |
| `find` | `false` leaves Ctrl+F and Ctrl+H to the browser. |
| `history` | `steps` kept (100), the `pause` that parts two stretches of typing (1000 ms) and the steps to `start` from. Or `{ undo, redo, canUndo, canRedo }` of a host that keeps the steps itself. |
| `storePicture` | Puts a pasted picture in your own store and gives its `src`. Without it, the picture is in the document. |
| `confirmPaste` | Answers for a paste that loses something. Without it, the editor asks. |

A `ref` gives `focus`, `undo`, `redo`, `format`, `insertText`, `run` (any
command), `selectMore`, `find`, `getState` and `getHistory`: the same commands
as the bar and the keys.

**Keys** are Word's: Ctrl+B, I and U, Ctrl+Z and Y, Ctrl+[ and ] for the size,
Ctrl+M for the indent, Ctrl+Space for plain words, Ctrl+Enter for a new page,
Shift+Enter for a soft break, Ctrl+F and Ctrl+H to find and replace, Ctrl+Shift+V
for words alone. Ctrl+A takes a text, and again the whole document. They work
with the Arabic layout on.

**Looks** are CSS variables on the editor or above it: `--ne-font`, `--ne-size`,
`--ne-line-height` and `--ne-gap` for the words, `--ne-ink` and `--ne-paper`
for the sheet, `--ne-surface`, `--ne-text`, `--ne-border`, `--ne-accent` and
`--ne-desk` around it. Every rule is under `.najm-editor`. A document with
`defaults: { font, pt }` sets its own font and size over them.

### Selecting and pasting

Drag, Shift+click or Shift+arrows select over texts, tables, pictures and a
host's blocks. A click takes a picture or a block whole, and a drag inside a
table takes a rectangle of cells. By touch, « Select more » goes a paragraph
further at a time, then a tap brings the end there. Typing, an input method, a
paste or Delete then replaces all of it as one step.

A paste reads Word, Google Docs and web pages: styles, lists, tables with merged
cells, and pictures. The selection is written over only once everything is read,
checked and, when something would be lost, agreed to. Cancelled, failed or too
late, it leaves the document and its steps alone. Nothing a clipboard says is
taken for a document. A copy keeps a host's own blocks within one page for half
an hour; in another tab or program it is words, tables and pictures.

### Saving

```tsx
const { status, dirty, flush } = useAutosave(value, (document) => save(document), { delay: 500, maxWait: 3000 });
```

One save at a time. `status` is `saved`, `dirty`, `saving` or `failed`. An
answer speaks only of the document it was sent: what was written since is still
to save. After a failure the edits stay, and go with the next one or `flush`.

To undo after the document is opened again, keep the steps beside it. Take them
when the save begins:

```ts
const key = { scope: { app: 'invoices', account, owner, document: id }, revision };
storage.setItem(id, keepHistory(editor.current.getHistory(), key));
// Later, with the revision the server gives:
const start = openHistory(storage.getItem(id), key, host); // null for any other
```

## Commands

The same edits without React or a browser. A command takes a document, a
selection and what to do. It gives a new document with its selection, `unchanged`,
or `refused` with a `reason`. The document given is never changed.

```ts
import { applyCommand } from 'najm-editor';

const selection = { anchor: { blockId: 'p1', offset: 6 }, focus: { blockId: 'p2', offset: 5 } };
const result = applyCommand(letter, selection, { type: 'insertText', text: 'Bonjour' }, host);
if (result.status === 'done') save(result.document);
```

- A selection is words of one text (`{ blockId, start, end }`), a range over
  blocks, cells (`{ blockId, cells }`) or a place where a text would begin
  (`{ before }`).
- The commands are `insertText`, `insertContent`, `delete`, `format`,
  `breakParagraph`, `breakPage` and `replace`.
- `findInDocument`, `copySelection`, `clipboardText`, `selectAll`,
  `stepSelection` and `recordStep`, `undoStep`, `redoStep` are what the editor
  itself uses.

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
- `defaults` is the font and the size of what names none.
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
- **An extension** may say whether it can be deleted (`removable`), what a style
  does to it (`format`) and its words in a copy (`text`).
- **`math: false`** leaves « 3/4 » and « x^2 » as typed, for ordinary prose.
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
- `mathExpressions` gives the whole expressions the notation belongs to, and
  `leftToRight` those an Arabic line must keep from left to right.
- Dates, school years, units and file names (`2021/06/12`, `2025 - 2026`,
  `km/h`, `fichier_2`) are not mathematics.

## Entries

| Import | Runs in | Holds |
| --- | --- | --- |
| `najm-editor` | anywhere | The portable core, document and mathematics: no DOM, no React, no dependency |
| `najm-editor/react` | a client component, drawn on the server too | `NDocumentEditor`. React and React DOM are optional peers |
| `najm-editor/styles.css` | the browser | Its styles, needed once |

Importing the core never loads the others. The Word conversion will be an entry
of its own.

## Develop

Run from the repository root.

```sh
bun run --cwd packages/najm-editor typecheck
bun run --cwd packages/najm-editor build
bun run --cwd packages/najm-editor test
bun run --cwd packages/najm-editor test:browser
```

The tests install the built package in a folder of its own, so build first.
`test:browser` drives the built editor in Chromium, as a person does. With
`REACT_ROOT` set to a folder that has another `react` and `react-dom`, it checks
that version.
