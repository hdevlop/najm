import { useApiClient } from '../../../lib/api';
import type { ListResult } from '../types';
import { useListing } from './useListing';

export function useObjects(namespace: string | null, prefix = '') {
  const api = useApiClient();

  return useListing(namespace ? `objects:${namespace}:${prefix}` : null, (cursor) => {
    const qs = new URLSearchParams();
    if (prefix) qs.set('prefix', prefix);
    qs.set('delimiter', '/');
    if (cursor) qs.set('cursor', cursor);
    return api.get<ListResult>(`/${namespace}/files?${qs}`);
  }, { keepPreviousData: true });
}
