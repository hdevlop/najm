import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportDocx } from '../../src/docx';
import { wordLetter } from '../word-letters';

/** The letters as Word files, in the folder given: what `word.ps1` opens. */
const folder = process.argv[2];
if (!folder) throw new Error('bun test/fixtures/word.ts <folder>');
for (const language of ['fr', 'ar'] as const) writeFileSync(join(folder, `${language}.docx`), (await exportDocx(wordLetter(language))).bytes);
