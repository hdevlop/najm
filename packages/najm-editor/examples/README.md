# najm-editor examples

Two applications that use the package and nothing else: no workspace, alias,
provider or server of Najm. Each names `najm-editor` as an ordinary dependency.

| Folder | What it shows |
| --- | --- |
| `headless` | A script for Bun or Node 20+, with no React and no browser: a letter checked from JSON, taken to Word and back, and a file changed in Word read with its notices. `types.ts` is the same with types, and no DOM ones. |
| `react` | A React app built for production by Bun: a letter with the ribbon and an invoice total of its own (`invoice.tsx`), saved in the browser, opened again, printed and saved for Word, the Word conversion loaded only then. It works with React 18.2 and 19. |

## Run one

Copy the folder anywhere. Once the package is published, `bun install` there is
all it needs. Before that, use an archive of it (`npm pack` in
`packages/najm-editor`, after its build, or a release candidate's archive):
the example names version 0.1.0, which the registry does not have yet, so take
that name away and add the archive in its place.

```sh
bun remove najm-editor
bun add ./najm-editor-0.1.0.tgz

# headless
bun check.mjs && node check.mjs
bunx tsc -p tsconfig.json

# react
bun run types && bun run build && bun run serve   # then open the address it prints
```

## Check both, as a release does

```sh
bun run --cwd packages/najm-editor build
bun run --cwd packages/najm-editor test:consumers --tarball <archive.tgz> --results <results.json>
```

Without `--tarball` it packs the built package itself. It copies both examples
into folders of their own outside the repository, installs the archive there
with Bun, and checks what the archive holds, the script on Bun and Node, and
the React app with React 19.2 and 18.2: its types, its production bundle (Word
conversion out of the first one, one React, its styles), and the editor driven
in Chromium. The results file records the archive's SHA-256 and the commit it
was packed from.
