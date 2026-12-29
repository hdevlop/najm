import React from 'react';

/** Says that a listing goes on. Sorting and "select all" act on what is loaded, so it must not look like everything. */
export function MoreBar({ shown, loading, failed, onMore }: { shown: number; loading: boolean; failed: boolean; onMore: () => void }) {
  return (
    <div className="flex items-center justify-center gap-3 border-t border-border px-4 py-2 text-xs text-txt-muted" role="status">
      <span className={failed ? 'text-red-400' : undefined}>
        {failed ? 'The next items could not be loaded.' : `The first ${shown} items are loaded. Sorting and selecting act on these.`}
      </span>
      <button
        onClick={onMore}
        disabled={loading}
        className="rounded-lg bg-white/5 px-2.5 py-1.5 text-txt hover:bg-white/10 disabled:opacity-50"
      >
        {loading ? 'Loading…' : failed ? 'Try again' : 'Load more'}
      </button>
    </div>
  );
}
