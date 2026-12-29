import React, { useState } from 'react';
import { Link, Copy, Trash2, ExternalLink, X } from 'lucide-react';
import { NEmptyState, NTable, Button, NConfirmDialog, NPageHeader } from 'najm-kit';
import { useSharedLinks } from '../hooks/useSharedLinks';
import { useTagCapabilities } from '../../tags/hooks/useTagCapabilities';
import { linkLifetime } from '../../../lib/links';
import { formatRelativeTime } from '../../../lib/format';
import type { SharedLink } from '../types';

export function SharedLinksView() {
  const { data, remove, clear } = useSharedLinks();
  const { data: capabilities, known } = useTagCapabilities();
  // Up to 4.2 such a storage gave ordinary links and kept them here with a lifetime they never had.
  const neverExpire = known && !capabilities.presign;
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (link: SharedLink) => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const columns = React.useMemo<any[]>(() => [
    {
      accessorKey: 'filePath',
      header: 'File',
      cell: ({ row }: any) => {
        const link = row.original as SharedLink;
        return (
          <div className="flex items-center gap-2">
            <span className="font-medium text-txt">{link.filePath.split('/').pop() ?? link.filePath}</span>
          </div>
        );
      },
    },
    {
      accessorKey: 'namespace',
      header: 'Bucket',
      cell: ({ row }: any) => <span className="text-txt-muted">{(row.original as SharedLink).namespace}</span>,
    },
    {
      accessorKey: 'createdAt',
      header: 'Created',
      cell: ({ row }: any) => {
        const link = row.original as SharedLink;
        return <span className="text-txt-muted">{formatRelativeTime(link.createdAt)}</span>;
      },
    },
    {
      accessorKey: 'ttlSeconds',
      header: 'Expires',
      cell: ({ row }: any) => {
        const link = row.original as SharedLink;
        return <span className="text-txt-muted">{neverExpire ? 'Does not expire' : linkLifetime(link)}</span>;
      },
    },
    {
      id: 'actions',
      header: 'Action',
      enableSorting: false,
      cell: ({ row }: any) => {
        const link = row.original as SharedLink;
        const isCopied = copiedId === link.id;
        return (
          // Every column is as wide as the others: three buttons in words do not fit.
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleCopy(link)}
              className="gap-1"
            >
              <Copy size={12} />
              {isCopied ? 'Copied' : 'Copy'}
            </Button>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open"
              title="Open"
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ExternalLink size={12} />
            </a>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => remove(link.id)}
              aria-label="Remove"
              title="Remove"
            >
              <X size={12} />
            </Button>
          </div>
        );
      },
    },
  ], [copiedId, remove, neverExpire]);

  return (
    <div className="flex h-full flex-col">
      <NPageHeader
        icon={Link}
        title="Shared"
        subtitle={neverExpire ? 'This storage cannot make links that expire' : 'Links that expire, made in this browser'}
        actions={
          data.length > 0 ? (
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)} className="gap-1">
              <Trash2 size={12} />
              Clear all
            </Button>
          ) : undefined
        }
      />
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <NTable<SharedLink, 'table'>
          data={data}
          columns={columns}
          loading={false}
          getRowId={(link) => link.id}
          className="px-0 py-0"
          headerClassName="bg-bg-elev-2"
          classNames={{
            content: 'border-white/15 bg-bg-elev-1 shadow-[0_0_0_1px_rgba(255,255,255,0.04)]',
            tableHeader: '[&_tr]:border-white/15',
            pagination: 'border-t border-white/10 pt-3 text-txt-muted',
            row: 'border-white/10 hover:bg-white/[0.03]',
          }}
          availableModes={['table']}
          mode="table"
          showCheckbox={false}
          showViewToggle={false}
          loadingText="Loading shared links..."
          renderEmpty={() => (
            <NEmptyState
              icon={Link}
              title="No shared links"
              description={neverExpire
                ? 'This storage gives ordinary links only: "Get link" in the file explorer. They do not expire and are not kept here.'
                : 'Links you share from the file explorer appear here.'}
            />
          )}
        />
      </div>
      <NConfirmDialog
        open={confirmClear}
        onOpenChange={(open) => { if (!open) setConfirmClear(false); }}
        onConfirm={() => { clear(); setConfirmClear(false); }}
        title="Clear all shared links?"
        description="This will remove all tracked shared links from your browser. This action cannot be undone."
        confirmLabel="Clear all"
        cancelLabel="Cancel"
        variant="destructive"
      />
    </div>
  );
}
