# najm-editor

A Word-style document editor for any application: a portable document format,
a React editor with pages and printing, and Word files both ways. Right-to-left
languages and the mathematics of a school text (fractions, powers, roots) are
part of it, not added on. It comes from an exam editor in use.

## Install

```sh
bun add najm-editor            # or: npm install najm-editor
bun add react react-dom        # for the editor only: 18.2 or 19
```

| Import | Runs in | Holds |
| --- | --- | --- |
| `najm-editor` | anywhere | The portable core: documents, checks, commands, history, pages and mathematics. No DOM, no React, no dependency |
| `najm-editor/docx` | anywhere | `importDocx` and `exportDocx`, with `fflate` for the archive. Load it when a Word file is first asked for |
| `najm-editor/react` | a client component, drawn on the server too | `NDocumentEditor` and `NDocumentPages`. React and React DOM are optional peers: a script that only reads, checks or converts documents needs neither |
| `najm-editor/styles.css` | the browser | Its styles, once. Every rule is inside `.najm-editor`: nothing else on the page is changed |

No other file of the package can be imported. It needs no provider, framework
or server, and sends nothing anywhere.

| | Checked with |
| --- | --- |
| Runtimes | Bun 1.4 and Node 26 for the core and Word files, checked from an installed archive. The repository's CI runs the same check on Bun 1.3 and Node 20, on Linux and Windows |
| React | 18.2 and 19.2, with their types |
| TypeScript | 5.9, with `moduleResolution` `bundler` and `nodenext`, strict |
| Browsers | Chromium on a desktop and at a phone's width. Firefox, Safari and real phones are not checked yet |
| Bundlers | Bun's, for production (the Word code split off, one React). Next.js 15 (App Router) in development, drawn on the server first |

**Its own words** — buttons, dialogs and notices — are in English, French,
Arabic and Spanish (`locale`), and a host may give its own (`messages`). The
document's language is apart: one in Arabic may be edited with French buttons.

Two examples run with the package alone, from an archive of it, in the
repository's `packages/najm-editor/examples`: a script that checks a letter and
takes it to Word and back with no browser, and a React app with an invoice block
of its own, saved, opened again, printed and saved for Word.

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

It needs React 18.2 or 19, and no provider. In the repository,
`apps/playground` shows it at `/editor`.

**The document is the host's**, as a controlled field's value is. `onChange`
receives the next one with what was done (`operation`, `base`, `selection`).

- Give it back as `value` in the same turn, and save it in your own time. One
  that does not come back is undone on the page too.
- Return `false` to refuse it: the text, the caret and the history stay as they
  were. What the document's own rules refuse goes to `onRefused` with its
  `reason`, and changes nothing either.
- Another document given from outside starts a new history. The same content in
  new objects does not, so without more it takes two documents with the same
  words for one. When one editor shows one document after another, give it
  `documentId`: another id always starts a new history, even when the two have
  the same words, so undo never brings one document's content into the other.
  (A `key` on the editor does the same by drawing it anew.) A dialog left open
  in the last document is closed, and an `update` an extension kept from it
  answers `false`. So does every command of a handle kept after its editor is
  taken away, `undo` with a host's own steps included; `print()` answers `false`.

| Prop | What it does |
| --- | --- |
| `host` | What the application brings (`EditorHost`, below). Keep the same object between renders. |
| `readOnly` | The same drawing, to read, select and copy. Nothing writes, commands included. |
| `permissions` | `{ copy: false }` refuses copying, cutting and dragging out. `{ print: false }` takes the print button away and leaves Ctrl+P to the browser. |
| `locale`, `messages` | The editor's own words: `en`, `fr`, `ar` or `es`, and your own for any of them. Apart from the document's `language` and each paragraph's direction. |
| `toolbar` | `false` for none, or a function of `(state, commands)` drawing yours. |
| `ribbon` | A word processor's ribbon in place of the small bar, `{ folded: true }` to start with its tabs only, `start`, `title` and `end` for your own things on the line of its tabs, `below` for a line of yours under it (Writing and A4 preview on a phone), `file` for a File menu of your actions, `checks` for your checks of the document in the Review tab, and `tabs` for tabs of your own after the editor's (`{ id, label }`). |
| `layout` | `'fill'`: as tall as the room you give it, the tools and status bar staying while the pages alone scroll. `'page'` (by default): as tall as the document. |
| `status` | A status bar at the foot: the page in sight out of how many and the document's language, with `{ start, end }` for your own things. |
| `extensions` | How the host's own blocks are drawn and the tools they add (below). Keep the same list between renders. |
| `fonts` | The CSS of each font name your documents use. Their names, in order, are the ribbon's list of fonts. |
| `styles` | Your own styles for the ribbon's gallery, after Normal and Title: `{ key, label, preset, next? }`, where `preset` sets a paragraph's layout and its words' look in one step, and `next` is the key of the style Enter at the end of one of its paragraphs goes on in (none: `normal`). The same `key` replaces a built-in one. Choosing a style replaces what a whole paragraph shares and keeps a format only some of its words have. The document keeps the formatting, never the style's name. |
| `words` | The words being typed in a field of one of your own blocks (`HostWords`), `null` when there are none: `text` (their `style`, and what is `mixed`), `ranged` when some are selected, `format(command)`, `insert(text)` and `focus()`. The tools for words then act on them, through you. |
| `find` | `false` leaves Ctrl+F and Ctrl+H to the browser. |
| `history` | `steps` kept (100), the `pause` that parts two stretches of typing (1000 ms) and the steps to `start` from. Or `{ undo, redo, canUndo, canRedo }` of a host that keeps the steps itself. |
| `storePicture` | Puts a pasted or chosen picture in your own store and gives its `src`. Without it, the picture is in the document. |
| `releasePicture` | Told of a `src` from `storePicture` that nothing holds any more: not the document, a step to undo or redo, nor the last copy. |
| `confirmPaste` | Answers for a paste that loses something. Without it, the editor asks. |
| `view` | `pages` shows the sheets as they print, `flow` one sheet as wide as there is room. `auto`, the default, shows pages unless they would be too small to read, as on a phone. |
| `zoom` | The size the pages are seen at, 1 being paper's. Without it, as wide as there is room. Never changes what is printed. |
| `title` | The name a PDF is saved under. |
| `decoratePage` | Draws something on each page beside the document, such as a watermark. |
| `paragraphMark` | `(annotations, { blockId, index }) => string \| null`: what is drawn at the end of a paragraph's first line for what you noted on it, such as an exercise's points. Here, in the preview and on paper, never in the words, a copy or a Word file. Its room is `--ne-note-room` (14 mm). A table's cells hold no annotations. Keep the same function until what it says changes. |
| `onPages` | Told what each page holds, and what does not fit one. |

A `ref` gives `focus`, `undo`, `redo`, `format`, `insertText`, `run` (any
command), `selectMore`, `find`, `print`, `getState` and `getHistory`: the same commands
as the bar and the keys.

**Keys** are Word's: Ctrl+B, I and U, Ctrl+Z and Y, Ctrl+[ and ] for the size,
Tab for a tab (over several paragraphs, a step in; Shift+Tab leaves the text),
Ctrl+M for the indent, Ctrl+Space for plain words, Ctrl+Enter for a new page,
Shift+Enter for a soft break, Ctrl+P to print, Ctrl+F and Ctrl+H to find and replace, Ctrl+Shift+V
for words alone. Ctrl+A takes a text, and again the whole document. They work
with the Arabic layout on.

| In a table, or on a picture | |
| --- | --- |
| Tab, Shift+Tab | The next cell, the one before. After the last, a new row. |
| Arrows | From a cell's edge to the next cell, and out of the table. With Shift, over several cells. |
| Escape | Out of the table, after it. |
| Alt+↑, Alt+↓ | Moves the table or the picture past a paragraph. Alt+Shift moves paragraphs too. |
| Alt+Shift+←, Alt+Shift+→ | A narrower or wider column, or picture. |
| Alt+F10 | To the tools of the table or picture. Escape comes back. |

**Looks** are CSS variables on the editor or above it: `--ne-font`, `--ne-size`,
`--ne-line-height` and `--ne-gap` for the words, `--ne-ink` and `--ne-paper`
for the sheet, `--ne-surface`, `--ne-text`, `--ne-border`, `--ne-accent` and
`--ne-desk` around it, `--ne-muted` for the names of the ribbon's groups and
`--ne-field` behind the fields of the tools. The colours of the tools never
reach the sheet: a dark ribbon keeps a white page, on screen and on paper.
Every rule is under `.najm-editor`. A document with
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

### Tables and pictures

The bar inserts them. With one selected, its tools stand at the foot of the
editor: rows and columns, merged cells, a header row, widths and heights,
shading and borders; a picture's size, side, crop and frame, words beside
it, or its place at the foot of the page or over the words. A cell
holds words as a text does, with pictures over and under them.

A picture over the words (`over: 'front'`, or `'behind'` them) takes no room.
Its `inset` says where: `left` in per cent of the writing's width, `top` in mm
from the top of the block after it, below zero to begin above. Where nothing of
it is seen, a press writes in the words under it.

A table says how it is drawn in `look`: the line around it and those inside it
(`{ width, color }`, in points), the room in its cells (`padding`, in mm, each
side) and where words stand in a taller cell (`vertical`). `cellLooks` has what
one cell has of its own, `lines: { bottom: null }` for none there. Where two
cells meet, the thicker of their two lines is drawn, as in Word. `borders` still
says which lines there are. A Word file brings them and a copy to Word has them
again; the bar has no tools for them yet, and choosing borders there takes the
place of the cells' own lines.

A table or a picture is dragged by its grip, and a line shows where it goes. A
mouse takes a line between two columns or under a row, and a finger the grips
of the cell the caret is in. Each drag is one step, and Escape gives it up.
Everything dragged has a button and keys too. With a `toolbar` of your own,
`state.table` and `state.picture` say what is selected, and `commands` has
`resize`, `insertPicture` and `open('table' | 'picture' | 'crop' | 'page')`.

A crop keeps the whole picture: only what is shown changes. One that cannot be
shown says so in its place, and is kept as it is.

### Shapes and text boxes

With `ribbon` enabled, choose **Insert → Shapes** or **Text Box**. Click for a
default size or drag to size the drawing. Hold Shift for equal sides or to
constrain a line to 45° steps. The editor places it in the document flow near
the pointer and aligns it left, centre or right. Select **Lock Drawing Mode**
before choosing a shape to repeat it. Escape ends drawing.

Double-click a drawing or choose **Shape Format → Edit shape** to change the
shape, text, rotation, fill, opacity and outline. The preview is local until
Apply. Use the picture handles and arrangement tools for sizing, movement
and wrapping. Recently used shapes last for the current editor session.

A drawing uses an ordinary image block. Its PNG holds both the visible pixels
and a small validated record of the editable settings, including its text.
Keep the original PNG bytes to retain editing. Image optimisation or rewriting
the image in another application may discard that record. The built-in DOCX
exporter and importer preserve it. Word sees a picture. Text in the picture
is not searchable document text, and independent floating layers are not
supported.

### Pages and printing

`NDocumentPages` shows a document on its pages with nothing of an editor, for a
preview or to print without one. Its ref has `print`.

```tsx
<NDocumentPages ref={pages} value={letter} host={host} zoom={0.7} title="Letter 12" />;

const problems = await pages.current.print(); // [] once it has gone to the printer
if (problems.length && agreed) await pages.current.print({ anyway: true });
```

What is printed is what was shown when `print` was called: its document, host,
title, marks, extensions, fonts and language. Shown something else while the
print is made, the pages keep drawing what was asked until it has gone, so a
pupil's copy asked for never becomes the key shown after it.

A document that is not right is never printed: `print` fails at once with a
`DocumentError`, and the editor's `print()` gives `false`. Pages taken away
while a print waits for them fail it with an `AbortError`, and an editor closed
while it asks about printing answers `false`. One print of the same pages at a
time: another fails with an `InvalidStateError`.

- The editor, the preview and the paper share one layout. A text is cut between
  two lines, a table between two rows with its header repeated, and rows joined
  by a cell stay together while a page can hold them.
- Pages are never part of the document, and laying them out again is no step to
  undo. They follow the words, the sheet, the fonts and the pictures.
- What is taller than a page is never cut off in silence: the editor says so,
  and printing first asks. So does a picture that cannot be
  shown, or a block this host does not draw.
- The sheet, its margins, its running lines and its page numbers are the
  document's `page`, changed by the `page` command or the bar's « Page setup ».
- `EditorHost.firstPageHeader: false` leaves the running header off the first
  page. An extension's `layout` says it begins a page or stays with the next
  block. A host's block is printed as its extension draws it; one with no
  drawing and no words shows a placeholder, and printing asks first.
- Printing opens the browser's own window, where « Save as PDF » is. Choose no
  margins and a scale of 100 % there if the browser was set otherwise.
- **What prints** is the sheets as drawn, copied into a frame of their own with
  the page's stylesheets, so a host's block prints with its own CSS. One page of
  paper is one sheet, its size and margins the document's: the host's own
  `@media print` rules still apply inside the sheets, but cannot change the
  paper, hide the sheets or add the page around them.
- `dealPages`, `pageRoom` and `pageNumber` are the same rules without a browser.

### The ribbon

```tsx
<NDocumentEditor value={value} onChange={setValue} ribbon />
<NDocumentEditor value={value} onChange={setValue} ribbon={{ folded: true }} />
```

A word processor's ribbon in place of the small bar: Home, Insert, Layout and
Review tabs over two rows of tools in named groups, and a tab of its own while a
table, a picture or a block of the host's is selected. The small bar stays the
default.

- **Keys**: Alt+F10 goes to the tabs, the arrows along them (the other way in
  right-to-left), Home and End to the ends, Arrow Down into the tools, Escape
  back to the words. Ctrl+F1 folds it to its tabs; a tab then shows its tools
  over the page until one is used.
- **Home** is laid out as in Word: Clipboard (paste, with or without the
  formatting, cut, copy, the format painter), Font (a font field to search, a
  size in points that takes `11,5` or `11.5`, larger and smaller, clear, bold,
  italic, underline, strikethrough, subscript and superscript, highlight and
  font colour), Paragraph (lists, indents,
  direction, alignment, line spacing: the editor's steps, Word's 1.0, 1.15,
  1.5 and 2.0, and « Line spacing options… », which opens the paragraph's
  dialog), Styles and Editing. The fields show
  what is at the caret, and say when it is the document's own, several at once
  or a font not offered. Enter sets once, Escape leaves it as it was, and the
  words get the keyboard back. Words in a cell keep Home; the table's tab is
  offered beside it.
- **File**, first on the line of the tabs, lists your actions, the editor's
  Print, and your recent documents and templates when you give some. You open,
  save and name files; the editor only lists what you give:

  ```tsx
  ribbon={{ file: {
    actions: [
      { key: 'new', label: 'Nouveau document', run: create },
      { key: 'open', label: 'Ouvrir un fichier Word…', run: chooseWordFile },
      { key: 'save', label: 'Enregistrer maintenant', run: flush, enabled: status === 'dirty', keys: 'Ctrl+S' },
      { key: 'copy', label: 'Enregistrer une copie Word', run: saveWordCopy },
    ],
    recent: documents.map((each) => ({ key: each.id, label: each.title, detail: each.when, run: () => open(each.id) })),
  }, checks: [{ key: 'points', label: 'Vérifier le barème', run: checkPoints }] }}
  ```

  `/editor/write` in the playground opens a Word file there: read in the
  browser, shown with what it loses before anything changes, then put in the
  document's place or at the caret as one step to undo.
- **Insert** chooses a table's size on a grid, by the pointer or the arrows and
  Enter, with « Insert a table… » under it for any size typed. **Paste** keeps
  the formatting, matches the destination's (the words keep their emphasis,
  lists and direction, and take the font, size and colour where they go), or
  keeps the words only. **Review** has Find and Replace (Ctrl+F, Ctrl+H), your
  checks, and the keys listed (Ctrl+/).
- **Narrower**, groups are put away in a menu each, the least used first.
- **On a phone** (under 600 pixels), the line of the tabs keeps your things and
  the document's name, and the tools go to the foot of the editor, over the
  keyboard: a list of the tabs, undo, redo and Insert over bold, italic,
  underline, the size, alignment, lists and More, each a finger wide. More
  opens a sheet in three parts, Text, Paragraph and Page, each saying what it
  changes (the words selected, what is typed next, the paragraphs, the whole
  document) before it is changed. The line written stays in sight over the
  tools when the keyboard opens, a sheet opens or the phone turns. For one
  column to write in and the A4 pages to look at, give `view="flow"` or
  `view="pages"` from a switch of yours (`below`): the editor comes back to the
  same place, and changing the view changes nothing in the document. The View
  tab and its zooms choose a view too: `onView` tells you the one seen, so
  that your switch says the same (`onView={(seen) => setPages(seen === 'pages')}`). A table
  wider than the screen scrolls inside itself.
- **A writing screen.** With `layout="fill"` in a box as tall as the window,
  your own things on the line of the tabs and a status bar, the tools never
  scroll out of reach:

  ```tsx
  <div style={{ position: 'fixed', inset: 0 }}>
    <NDocumentEditor ref={editor} value={value} onChange={setValue} documentId={id} layout="fill"
      ribbon={{ start: <BackAndFile />, title: <NameField />, end: <><SaveState /><PrintButton /></> }}
      status={{ end: <SaveState /> }} />
  </div>
  ```

  Things you put there keep their own keys: Ctrl+B in your name field is yours,
  and Escape there is yours to handle first. To take the first key on a new
  document, call `editor.current.focus()` once it is drawn, as
  `/editor/write` in the playground does: never on a phone, before its keyboard
  is asked for, nor when the reader has gone somewhere else already.
- **Layout and View.** Layout has the margins, the orientation and the size as
  Word names them, each with its sizes, and Page setup for others; the header,
  the footer and the page numbers (a double click on the top or the foot of a
  page opens them too). View has pages or writing, the zoom (100 %, the page's
  width, one page), the ruler, the navigation pane and the focus mode. Nothing
  in View changes the document. On the rulers, the margins are dragged at
  their edges and the paragraph's indents by Word's markers, each one step to
  undo. Where the two rulers meet, a button goes through Word's tab stops
  (left, centred, right, decimal, bar); a press on the ruler places one, a stop
  is dragged to move it and off the ruler to take it away, on every paragraph
  selected. `run({ type: 'format', format: { tabStop: { from, to } } })` does the
  same: `to` alone places, `from` alone takes away, both move. The status bar has a zoom slider; the
  percentage goes back to the page's width. Your own lines go in the
  navigation pane, each taking the reader to its block:

  ```tsx
  <NDocumentEditor value={value} onChange={setValue} ribbon status ruler
    outline={{ groups: [{ key: 'check', label: 'À vérifier', items: [{ key: 'q2', label: 'Question 2 sans barème', blockId: 'q2', tone: 'warning' }] }] }}
    onFocusMode={(on) => setChromeHidden(on)} />
  ```

- **Printing a copy.** `print({ preview: true })` shows the pages, counted,
  before anything goes to the printer, and says first what will not print as
  it should. Give `document` to print another one, as a pupil's copy without
  its answers, and `label` to name it over the preview. Both are taken when
  asked, so opening the key while the pupil's copy is previewed or printed
  never puts the key on paper. A print cancelled while it is being made sends
  nothing, whatever is printed after; Print pressed twice sends once; the
  caret is back in the text once the printer window is done:

  ```ts
  await editor.current.print({ preview: true, document: pupilCopy(value), label: 'Copie de l’élève' });
  ```

- **Without a ribbon or a bar** (`toolbar={false}`), or with one of the host's
  (`toolbar={(state, commands) => …}`), the same state and commands draw any
  controls: `getState()` and `run()` on the handle.

### Saving

```tsx
const { status, dirty, flush } = useAutosave(value, (document) => save(document), { delay: 500, maxWait: 3000 });
```

One save at a time. `status` is `saved`, `dirty`, `saving` or `failed`. An
answer speaks only of the document it was sent: what was written since is still
to save. After a failure the edits stay, and go with the next one or `flush`.

When the same component goes from one document to another, give it `key`, the
document's id. What the last one had not saved is then sent with that one's own
`save`, never with the next one's, and the next one starts saved:

```tsx
const autosave = useAutosave(value, (document) => save(id, document), { key: id });
```

The saves of one document go one after the other, and an older value is never
sent after a newer one. With `key`, a document left with something unsaved or
on its way, or a component drawn anew for it, is taken up again where it was:
the save goes on, and a failure is said to the hook showing it now. Two tabs
are ordered by the server only: send a revision and refuse an older one there.

`enabled: false` stops saving by itself. What was shown when it turned false is
still sent, after any save on its way; what is written later is `dirty` until
`flush`, which sends what is shown when it is called, and nothing written after.

A document opened again may come from the server before this page's saves
have arrived there. That older copy is not saved over what was written:
`draft` holds what was, to show in its place.

```tsx
const { draft } = useAutosave(value, (document) => save(id, document), { key: id });
useEffect(() => { if (draft) setValue(draft); }, [draft]);
```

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
  blocks, cells (`{ blockId, cells }`), words of a cell (`{ blockId, cell, start,
  end }`), a picture in one (`{ blockId, cell, picture }`) or a place where a
  text would begin (`{ before }`).
- A paragraph's line height is one of the editor's steps (`spacing`:
  `compact`, `normal`, `airy`) or said exactly (`lineSpacing`): `{ lines: 1.15 }`
  is Word's « Multiple » (1 is its single line, by hundredths, 0.5 to 5),
  `{ pt: 18 }` its « Exactly » (by twentieths of a point, 1 to 400).
  `lineSpacing` is the one drawn where both are said; a command that sets one
  takes the other away. Older documents, with steps only, are read as before.
  `before` and `after` are the room around it, in points.
- A paragraph's indents are steps of 1.27 cm (`indent`, 1 to 6) or said
  exactly, as Word's, in points by twentieths: `indentStart` and `indentEnd`
  on its sides in its direction (the start of an Arabic line is on the
  right), `firstLine` from the start, below zero a hanging indent (in a list,
  where its marker stands). `indentStart` is the one drawn where both are
  said; a whole step is always said as `indent`. `paragraphIndents(layout)`
  gives the three as drawn. Older documents, with steps only, are read as before.
- `keepNext` is Word's « Keep with next »: the paragraph is never the last thing
  of a page, nor cut by its end. Several one after another go to a page with the
  first line, table or picture after the last; more than a page holds are cut all
  the same. It is ticked in the paragraph's dialog, and goes to Word and back.
  Enter at its end does not carry it on. A cell's paragraphs have none.
- The paragraph's dialog (« Paragraph options… » on Layout, « Line spacing
  options… » in the line spacing) says them in centimetres as Word's does:
  left and right, then a first line or a hanging indent and by how much; the
  room before and after in points; the line height; and a preview of the
  paragraph's own words as they would be. Of several paragraphs, a field they
  do not share is empty, and only what is typed is changed. Its command is
  `{ paragraph: {…}, indents: { outer?, firstLine? } }`: `outer` is where the
  line furthest out begins, Word's « Left », so that a left of 0 hanging by 36
  begins its first line at the margin and the others 36 points in.
- `format` takes a look for words (`bold`, `font`, `pt`, `highlight`…, and
  `{ toggle }` for `bold`, `italic`, `underline`, `strike`, `subscript` and
  `superscript`: on for all where it is on for some only), a
  paragraph's layout, `{ style }` to give words exactly one look (the format
  painter), or `{ preset }` to set a paragraph's layout and its words together.
  `getState().text.mixed` names what differs across the selection.
- The commands are `insertText`, `insertContent`, `delete`, `format`,
  `breakParagraph`, `breakPage`, `replace`, `insertTable`, `insertImage`,
  `table`, `picture`, `move`, `page` and `replaceDocument`.
- `tableState` and `pictureState` say what a table's tools or a picture's show.
- `findInDocument`, `copySelection`, `clipboardText`, `selectAll`,
  `stepSelection` and `recordStep`, `undoStep`, `redoStep` are what the editor
  itself uses.

## Blocks of the application

A host adds blocks of its own: an invoice's totals, a question, a signature. The
document holds their data and their place; everything else is the host's code,
given to each editor, never taken from a document.

```tsx
import type { EditorHost } from 'najm-editor';
import type { EditorExtension } from 'najm-editor/react';

// What it is: anywhere, with no React (also for Word files and the server).
const host: EditorHost = { extensions: { 'invoice.total': { version: 1, check, copy, text: totalWords } } };

// How it is drawn, and the tools it adds: for the editor only.
const totals: EditorExtension = {
  type: 'invoice.total',
  label: 'Invoice',
  render: ({ data, mode, selected, update, language }) => <Totals {...{ data, mode, selected, update, language }} />,
  tools: [{ id: 'insert', label: 'Invoice total', tab: 'insert', shortcut: 'Alt+Shift+T', run: (editor) => editor.run({ type: 'insertContent', content: { blocks: [newTotals()] } }) }],
};

<NDocumentEditor value={value} onChange={setValue} host={host} extensions={[totals]} ribbon />;
```

In the repository, `apps/playground` shows an invoice at `/editor/invoice`.

- **`render`** draws it in three modes: `edit`, `read` and `print` (a preview,
  paper, and where pages are measured; each should take the same room).
  `selected` says it is selected alone. `update(data, typing?)` changes its data
  as one step to undo, checked by its definition's `check`; changes with the
  same `typing` name soon after one another are one step. A field of the host's
  inside it keeps its keys and its focus.
- **`tools`** are on the ribbon's Insert tab unless `tab` says Home, Layout,
  Review (a check of the document), `selected`: on a tab of its own while one
  is selected, or `host:<id>`: on a tab of yours (`ribbon.tabs`), always there.
  An extension with that `tab` has its `selected` tools on it too, first: it
  opens when one is selected, and stays only if the person chose it. With the small bar they
  are at its end, and those of `selected` at the bottom. `enabled` and `pressed`
  read the editor's state; `state.extension` is the block selected, if any.
  Several stand in named groups when each says its `group`: the groups come in
  the order they are first named, two tools to a column, and the last ones are
  put away first where there is no room. `caption` writes a shorter name beside
  the icon (`null`: the icon alone); the whole one is still said, in the tooltip,
  and written in a phone's sheet. `number(state)` gives a number to set in place
  of a button, `{ value, min, max, step, less, more }`: `run` is then told the
  one `asked` for, by a step or as it is `typed`.
- **Keys** need Ctrl or Alt. A type given twice, a type with no definition in
  `host.extensions`, a tool given twice, and keys already the editor's or
  another tool's throw an `ExtensionSetupError` that lists them all, before
  anything is drawn. `checkExtensions(list, host)` says the same without
  throwing.
- **Nothing is lost.** A drawing that throws shows the placeholder. Without its
  extension, a block is drawn as its definition's `text`, else as the
  placeholder; without its definition it is kept as it was written, and no edit
  may drop or change it. A document can say it holds a type; it can never
  bring the code for it.
- **The same without React**: the command
  `{ type: 'extension', blockId, data, typing? }`, and a definition's `place`
  (whether the block may stand at an index once put or moved there, such as a
  total that is always last).

## Word files

`najm-editor/docx` reads and writes `.docx`, in a browser or a script. Bytes go
in and a document comes out; nothing is sent or fetched, not even a picture the
file only links to. Load it when a Word file is first asked for.

```ts
import { redrawPicture } from 'najm-editor/react';

const { importDocx, exportDocx } = await import('najm-editor/docx');

// A proposal: show it with NDocumentPages, and its notices, before anything changes.
const { document, notices } = await importDocx(await file.arrayBuffer(), { host, signal, onProgress, preparePicture: redrawPicture });
editor.current.run({ type: 'replaceDocument', document }); // one step to undo

const { bytes, notices: changed } = await exportDocx(letter, { host, title: 'Letter 12', signal, onProgress, preparePicture: redrawPicture });
```

- **To insert it in a document instead**, read the file with `into: letter`. It
  then follows that document's language and sheet, and
  `{ type: 'insertContent', content: { blocks: document.blocks } }` puts it at
  the caret.
- **`notices`** say what was changed or left out, each with a `kind`, a
  `severity` (`info`, `warning`, `loss`), how many times, where, and what the
  person can do. Show words of your own by `kind`: `message` is for developers.
- **A file that cannot be opened** throws a `DocxError` with a `reason`:
  `legacy`, `encrypted`, `macro`, `notDocx`, `damaged`, `tooLarge`, `tooLong` or
  `empty`. `legacy` is a `.doc` of Word 97-2003: ask the person to open it in
  Word and save it as « Word document (.docx) ».
- **`limits`** bound the file, what it unpacks to, its parts, its pictures and
  how deep it goes. Each is checked before the work it bounds.
- **A host's own blocks** are written as their `text`, and said. One that has
  none, or that the host does not know, stops the export (`locked`) unless
  `leaveOut` is set. So does a picture that cannot be read, or that is of a kind
  Word does not show and `preparePicture` does not redraw (`pictures`, with
  each one's block in `detail.pictures`). The error lists everything at once,
  blocks and pictures. Ask the person, then export again with `leaveOut` set to
  that `detail`: only what it lists is left out, each block known by its id,
  type, version and data (`content`), each picture by its block,
  its cell, its source (`asset`) and its words, and counted; a document changed
  since, or a picture that cannot be read now and could before, stops again
  with the new list. `extensions`, keyed by type, does more for each:
  `write` gives the text, tables and pictures it is in Word; `keep: true` puts
  its data in the file as well, unseen in Word, so that it comes back whole
  when its words were not changed there; `read` rebuilds the data from what
  Word has when they were. Without `read`, or when it gives nothing valid, the
  words are kept as text and said (`extensionChanged`). Keep is off unless
  asked: what is kept goes wherever the file goes, and anyone who unpacks it
  can read it, an answer key as well as a total.
- **`preparePicture`** makes a picture ready to keep, or stores it. Without it,
  PNG, JPEG and WebP pictures are kept as they are and the others left out.
  `redrawPicture` is the browser's: it converts what the browser can read, cuts
  what Word cut, and leaves alone a picture that needs nothing.
- The file says nothing of who wrote it, when, or with what.

### What is kept

A file written here and opened again is the same document, however many times.
One from Word keeps what a document can hold:

| | Examples |
| --- | --- |
| **As it was** | Words, soft breaks, blank lines. Bold, italic, underline, strikethrough (double as single), words raised or lowered (« 1er », « Mme »), colours, highlight, fonts and sizes. Alignment, direction, indents, the room before and after paragraphs, line spacing as Word says it (lines, or exactly in points). Tab stops, drawn at their places, with their leaders and bars. Headings as bold words of their size. « 1. » and bulleted lists. Tables with joined cells, shading, column widths and rows, the thickness and colour of their lines, the room in their cells and words at the top, middle or bottom of them. Pictures with their size, side and words beside them. Page size, margins, page breaks, a default header table with embedded pictures or one header line, one footer line, page numbers. Fractions, powers, indices and roots, as `3/4` and `x^2` |
| **Simplified, and said** | A document with upright and sideways pages takes the first section's sheet. Columns follow one another. « a) » or « Article 1 » numbers become words. A table in a table is joined to it. Lines, arrows and shapes without words become pictures, a drawing to change where the editor has a tool for it. A text box follows its paragraph. Rows of supported rounded labels and callouts become styled cells. Page borders use one style on all four edges. Floating tables and pictures use the text flow; only drawn shapes, and pictures from the editor's own files, stay over the words or behind them. Another picture over the words stands after them. Tracked changes are read as accepted. A link keeps its words. A table style's shading is left out. Double and dashed lines become plain ones |
| **Left out, and said** | Comments, footnotes, charts, unsupported drawn shapes, objects of other programs, equations beyond the above, linked pictures, headers of the first or even pages only. Where a thing stood among words, a mark stays: `[…]`, or what `mark` gives |
| **Refused** | `.doc`, passwords, macros, damaged files, files past the limits |

Two small things change without a notice. Two texts in a row come back as one,
without the 1.5 mm between them. A block's id is a new one.

Line spacing is read as Word says it, never rounded to one of the editor's
steps: Word's single line comes back as `{ lines: 1 }`, 1.5 lines as
`{ lines: 1.5 }`, « Exactly 18 pt » as `{ pt: 18 }`. « At least » is kept as
« exactly », and said once (`lineAtLeast`).

A number raised or lowered is mathematics, in Word as in the papers written
there: « m² » or « H₂O » comes back with the characters ² and ₂, which look the
same and which the editor's mathematics reads as a power and an index. Words
raised or lowered keep that look.

### In Word itself

Seen in desktop Word on Windows, with the letters of the repository's `test/word-letters.ts`,
apart from the automated tests: the files open with no complaint, and can be
edited, saved and printed. Titles, lists, joined and shaded tables, cropped and
turned pictures, equations (in Arabic lines too), running lines and « 1 / 2 »
are where they should be. Word differs in two ways. It breaks lines by its own
rules, so a page may end a line sooner or later, most of all beside a picture. It
leaves no gap between a table and a picture that follows it. Do not promise the
same page to the pixel: print from the editor for that.

`test/fixtures/fr-word.docx` and `ar-word.docx` are those letters after a person's
changes in Word. `test/fixtures/word.ps1` makes them again.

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
  loadAsset: async (src) => {
    const answer = await fetch(`/files/${src.slice(6)}`);
    return { mediaType: answer.headers.get('content-type')!, bytes: new Uint8Array(await answer.arrayBuffer()) };
  },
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
- **A text may go with an extension**: `goesWith(blockId, document)` gives the
  id of the block a text belongs to, such as a question's words over its answer
  lines. With the caret in that text, `state.extension` is that block, and its
  `selected` tools are offered beside Home.
- **An extension** may say whether it can be deleted (`removable`), what a style
  does to it (`format`), its words in a copy (`text`) and where it may stand
  (`place`). Its look and tools are its `EditorExtension`, in React. A block
  that cannot be deleted stays a block of its type under its id: no change
  puts another block in its place. A change that would leave one where it
  cannot stand is refused, whether it was put or moved there or something was
  put around it; one that came in a document already elsewhere stops nothing.
- **`math: false`** leaves « 3/4 » and « x^2 » as typed, for ordinary prose.
- **Pictures** are `data:` URLs of PNG, JPEG or WebP unless `resolveAsset` says
  otherwise. A `blob:` or `file:` address is always refused: it would mean
  nothing once the page is closed. Keep no link that expires either.
- **A picture's bytes** come from `loadAsset(src, host)`, with its type and its
  size in pixels. It reads `data:` URLs itself, asks the host's `loadAsset` for
  the rest, and throws when one cannot be given: before an export, not after.
  `assetsIn(block)` lists the pictures a block holds.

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

## Develop

Run from the repository root.

```sh
bun run --cwd packages/najm-editor typecheck
bun run --cwd packages/najm-editor build
bun run --cwd packages/najm-editor test
bun run --cwd packages/najm-editor test:browser
bun run --cwd packages/najm-editor test:consumers
```

The tests install the built package in a folder of its own, so build first.
`test:browser` drives the built editor in Chromium, as a person does. With
`REACT_ROOT` set to a folder that has another `react` and `react-dom`, it checks
that version. `test:consumers` installs an archive of the package outside the
repository, for the examples (`examples/README.md`).
`integration/playground/run.ts --url <address>` checks the editor's pages of a
running playground under Next.

### A release

From a clean, committed checkout, after the version and the changelog are
reviewed together:

```sh
bun scripts/publish-package.ts najm-editor --pack-only --skip-whoami
bun run --cwd packages/najm-editor test:consumers --tarball <the archive> --results <the archive>.results.json
```

The first builds and tests the package, checks the public API, packs it, and
writes the commit beside the archive (`.commit`). Keep the archive, its commit
and its results together: a release publishes that archive, and no other:

```sh
bun scripts/publish-package.ts najm-editor --publish-tarball <the archive>
bun scripts/publish-package.ts najm-editor --verify-published <version>
```
