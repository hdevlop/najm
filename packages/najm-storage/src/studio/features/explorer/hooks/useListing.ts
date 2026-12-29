import { useCallback, useMemo } from 'react';
import useSWRInfinite from 'swr/infinite';
import type { FileInfo, ListResult } from '../types';

/**
 * The pages of one listing, read one after another as `loadMore` asks for them
 * and shown as one. Another `key` begins again at its first page; `mutate()`
 * reads every page shown again.
 */
export function useListing(key: string | null, read: (cursor: string | null) => Promise<ListResult>, options: { keepPreviousData?: boolean } = {}) {
  const { data: pages, error, size, setSize, mutate, isLoading, isValidating } = useSWRInfinite<ListResult>(
    (index: number, previous: ListResult | null) => {
      if (!key || (index > 0 && !previous?.nextCursor)) return null;
      return [key, index > 0 ? previous!.nextCursor : null];
    },
    ([, cursor]: [string, string | null]) => read(cursor),
    { ...options, revalidateIfStale: true, revalidateOnFocus: false, revalidateFirstPage: false },
  );

  const data = useMemo<ListResult | undefined>(() => {
    if (!pages) return undefined;
    // A file renamed between two pages can be in both: it is shown once.
    const files = new Map<string, FileInfo>();
    const folders = new Set<string>();
    for (const page of pages) {
      for (const file of page.files) files.set(file.filePath, file);
      for (const folder of page.folders ?? []) folders.add(folder);
    }
    return { files: [...files.values()], folders: [...folders], nextCursor: pages.at(-1)?.nextCursor ?? null };
  }, [pages]);

  const loaded = pages?.length ?? 0;
  const loadMore = useCallback(() => { void setSize(loaded + 1); }, [setSize, loaded]);

  return {
    data,
    error,
    mutate,
    isLoading,
    /** Whether the server has more than what is shown. */
    hasMore: !isLoading && !!data?.nextCursor,
    loadMore,
    isLoadingMore: isValidating && size > loaded,
  };
}
