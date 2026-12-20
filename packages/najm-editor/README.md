# najm-editor

A Word-style document editor for any application. It is being extracted step by
step from the exam editor of School, where it is in use.

**Not published yet.** The package is private until its first release is
decided. Today it holds one module, the mathematics found in plain text.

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
| `najm-editor` | anywhere | The portable core: no DOM, no React, no dependency |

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
