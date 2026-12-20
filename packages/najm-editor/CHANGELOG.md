# Changelog

## 0.1.0 - unreleased

- Selections over several blocks, of a whole block and of a table's cells, by
  mouse, keys and touch. Typing, formatting, cutting and pasting act on all of
  it as one step.
- Rich copy and paste, from Word, Google Docs and web pages, with tables and
  pictures. What would be lost is said first; a paste cancelled, failed or too
  late changes nothing. `storePicture` and `confirmPaste` are the host's.
- Find and replace, indentation and line spacing.
- `applyCommand` and its commands in the portable core, with `DocumentSelection`,
  refusals with a reason, `findInDocument`, `copySelection` and `clipboardText`.
- `useAutosave`, `keepHistory` and `openHistory`: edits kept after a failed
  save, late answers that claim nothing newer, and undo after opening again.
- A host can keep the undo steps itself, and turn mathematics off
  (`EditorHost.math`). `onRefused` receives a `reason` with its problems.
- A page drawn on a server takes no typing until its scripts run.
- `najm-editor/react`: `NDocumentEditor` writes and formats a document's texts,
  with undo, redo, input methods and a read-only view. It draws tables and
  pictures without editing them yet. Its document is the host's, which can
  refuse any change. `najm-editor/styles.css` is its look.
- Several editors on a page share nothing: caret, history and listeners belong
  to each one.
- A document's `defaults`: its font and size.
- `mathExpressions` and `leftToRight`: whole expressions, and those an Arabic
  line keeps from left to right.
- The document, schema version 1: `text`, `table`, `image` and `extension`
  blocks, on a page in millimetres. `createDocument`, `serializeDocument` and
  `openDocument` write and read it. `checkDocument` says what is wrong and where.
- A host brings its own blocks, paragraph annotations, limits, picture
  references and ids (`EditorHost`). Blocks it does not know are kept unchanged,
  with `lockedBlocks`, `checkChange`, `checkBlocks` and `copyBlocks`.
- A document of a later schema is never read as if understood. Its text is
  handed back to the character.
- `textOf`, `paragraphsOf` and `caretStop`: a text's offsets, its soft breaks
  and its caret by whole characters.
- `mathTokens`, with its `MathToken` and `MathPart` types: the fractions,
  powers, indices and roots in a plain text. Extracted from School's exam
  editor (`writingMath.ts` at e0747f37), with the same tokens and offsets.
- Nested brackets are read once each. In the original, every level doubled the
  time: twenty took a quarter of a second, thirty would take minutes.
