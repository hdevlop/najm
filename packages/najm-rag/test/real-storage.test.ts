// The files behind the knowledge sources, in najm-storage itself rather than a stand-in.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorageService, StorageValidator } from 'najm-storage';
import { LocalStorageProvider } from 'najm-storage/providers/LocalStorageProvider';
import { FileExtractor } from '../src/knowledge/FileExtractor';
import { createIngestion, createKnowledgeDb, fakeEmbedder } from './helpers/knowledgeDb';

const words = 'Le règlement intérieur de l’école.';
let folder: string;
let files: any;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'najm-rag-storage-'));
  const validator = Object.assign(new StorageValidator(), { config: {} });
  files = Object.assign(new StorageService(), {
    provider: new LocalStorageProvider(folder), validator, config: {}, log: { debug() {}, info() {}, warn() {}, error() {} },
  });
  Object.defineProperty(files, 'events', { value: { emit() {}, on() {} } });
});
afterAll(() => rm(folder, { recursive: true, force: true }));

async function knowledge() {
  const { sources } = await createKnowledgeDb();
  const ingestion = createIngestion(sources, fakeEmbedder(), files) as any;
  ingestion.extractor = Object.assign(new FileExtractor(), { storage: files });
  return { sources, ingestion };
}

describe('knowledge files in najm-storage', () => {
  test('an uploaded document is kept, read for its text, and deleted', async () => {
    const { sources, ingestion } = await knowledge();
    const result = await ingestion.ingestUpload({ file: new File([words], 'règlement.txt', { type: 'text/plain' }) });
    const source = (await sources.getSourceById(result.documentId))!;
    const path = join(folder, source.namespace, source.originalPath);

    expect(source.status).toBe('ready');
    expect(result.chunks).toBeGreaterThan(0);
    expect(await readFile(path, 'utf8')).toBe(words);

    await ingestion.deleteStoredFiles(source);
    expect(existsSync(path)).toBe(false);
    // Again: a source can be removed although its file is gone.
    await ingestion.deleteStoredFiles(source);
  });

  test('pasted text is kept as a file of its own', async () => {
    const { sources, ingestion } = await knowledge();
    const result = await ingestion.ingestText({ text: words, originalPath: 'Note', sourceType: 'text' });
    const source = (await sources.getSourceById(result.documentId))!;
    const { storedPath } = typeof source.metadata === 'string' ? JSON.parse(source.metadata) : source.metadata as any;

    expect(await readFile(join(folder, source.namespace, storedPath), 'utf8')).toBe(words);
    await ingestion.deleteStoredFiles(source);
    expect(existsSync(join(folder, source.namespace, storedPath))).toBe(false);
  });
});
