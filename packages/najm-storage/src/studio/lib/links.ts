import type { SharedLink } from './sharedLinks';

/** The address of a file for anywhere outside this page. It never expires, and the storage's guards stay in front of it. */
export function ordinaryLink(file: { namespace: string; filePath: string; url?: string }, bases: { apiBase: string; storageApiBase: string }): string {
  const url = file.url
    ?? `${bases.storageApiBase}/${encodeURIComponent(file.namespace)}/files/serve/${file.filePath.split('/').map(encodeURIComponent).join('/')}`;
  // The API may be on another host than this page.
  return new URL(url, new URL(bases.apiBase, window.location.href)).href;
}

export function linkLifetime({ createdAt, ttlSeconds }: Pick<SharedLink, 'createdAt' | 'ttlSeconds'>, now = Date.now()): string {
  const minutes = Math.ceil((new Date(createdAt).getTime() + ttlSeconds * 1000 - now) / 60_000);
  return minutes > 0 ? `in ${minutes} min` : 'Expired';
}
