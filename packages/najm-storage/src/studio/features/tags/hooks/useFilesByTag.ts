import { useTagApi } from '../api';
import { useListing } from '../../explorer/hooks/useListing';

export function useFilesByTag(namespace: string | null, tag: string) {
  const api = useTagApi();

  return useListing(namespace && tag ? `filesByTag:${namespace}:${tag}` : null, (cursor) => api.listFilesByTag(namespace!, tag, cursor));
}
