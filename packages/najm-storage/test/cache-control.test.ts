import { describe, expect, test } from 'bun:test';
import { FileCategory, StorageService, storage } from '../src';
import type { StorageConfig } from '../src';

/** A service over one stored image, with the cache options a test sets. */
function serviceWith(options: Pick<StorageConfig, 'cacheControl' | 'cacheMaxAge'> = {}) {
  const service = new StorageService() as any;
  service.config = { ...options, preview: { enabled: true, defaultQuality: 80, maxDimension: 2048 } };
  service.provider = {
    async get() { return Buffer.from([1, 2, 3]); },
    async getInfo() {
      return {
        namespace: 'students', filePath: 'a1_avatar.png', mimeType: 'image/png', size: 3,
        category: FileCategory.IMAGE, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
    },
    async getPreview() { return new Uint8Array([1, 2]); },
  };
  service.validator = {
    resolveTarget: (namespace: string, filePath: string) => ({ namespace, filePath }),
    ensureFileExists: (data: unknown) => data,
    resolveMimeType: () => 'image/png',
  };
  return service as StorageService;
}

async function headers(service: StorageService) {
  const file = await service.serveFile('students', 'a1_avatar.png');
  const preview = await service.servePreview('students', 'a1_avatar.png', { width: 64 });
  return [file.headers.get('Cache-Control'), preview?.headers.get('Cache-Control')];
}

describe('Cache-Control of served files and previews', () => {
  test('by default neither a shared cache nor the browser keeps them', async () => {
    expect(await headers(serviceWith())).toEqual(['private, no-store', 'private, no-store']);
  });

  test('an application opts public files into caching with cacheControl', async () => {
    const cacheControl = 'public, max-age=31536000, immutable';
    expect(await headers(serviceWith({ cacheControl }))).toEqual([cacheControl, cacheControl]);
  });

  test('a cacheControl function decides per file', async () => {
    const seen: Array<{ namespace: string; filePath: string }> = [];
    const service = serviceWith({
      cacheControl: (file) => {
        seen.push(file);
        return file.namespace === 'logos' ? 'public, max-age=3600' : 'private, no-store';
      },
    });
    expect(await headers(service)).toEqual(['private, no-store', 'private, no-store']);
    expect(seen[0]).toEqual({ namespace: 'students', filePath: 'a1_avatar.png' });
    expect((await service.serveFile('logos', 'school.png')).headers.get('Cache-Control')).toBe('public, max-age=3600');
  });

  test('the deprecated cacheMaxAge still means public caching when it is set', async () => {
    expect(await headers(serviceWith({ cacheMaxAge: 600 }))).toEqual(['public, max-age=600', 'public, max-age=600']);
  });

  test('cacheControl wins over cacheMaxAge', async () => {
    expect(await headers(serviceWith({ cacheControl: 'private, max-age=60', cacheMaxAge: 600 })))
      .toEqual(['private, max-age=60', 'private, max-age=60']);
  });

  test('the plugin adds no lifetime of its own', () => {
    const config = storage({ guards: [] }).config as StorageConfig;
    expect(config.cacheControl).toBeUndefined();
    expect(config.cacheMaxAge).toBeUndefined();
  });
});
