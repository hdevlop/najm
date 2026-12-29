import React, { useState } from 'react';
import { toast } from 'sonner';
import { Trash2, RotateCcw, X } from 'lucide-react';
import { NEmptyState, NConfirmDialog, useContextMenu, Button, NTable, NPageHeader } from 'najm-kit';
import { useTrash } from '../hooks/useTrash';
import { useTagCapabilities } from '../../tags/hooks/useTagCapabilities';
import { useApiClient } from '../../../lib/api';
import { formatBytes, formatRelativeTime } from '../../../lib/format';
import { FileThumbnail } from '../../explorer/components/FileThumbnail';
import type { FileInfo } from '../types';

export function TrashView() {
  const { data, error, isLoading, mutate } = useTrash();
  const { data: capabilities, known } = useTagCapabilities();
  const noTrash = known && !capabilities.trash;
  const api = useApiClient();
  const [restoring, setRestoring] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState<FileInfo | null>(null);
  const ctx = useContextMenu();

  const handleRestore = async (file: FileInfo) => {
    const key = `${file.namespace}/${file.filePath}`;
    setRestoring((prev) => new Set(prev).add(key));
    try {
      await api.post('/trash/restore', { namespace: file.namespace, path: file.filePath });
    } catch (e: any) {
      toast.error(e?.message ?? 'Restore failed');
    } finally {
      await mutate().catch(() => {});
      setRestoring((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleRemove = async () => {
    if (!confirmRemove) return;
    const file = confirmRemove;
    const key = `${file.namespace}/${file.filePath}`;
    setRemoving((prev) => new Set(prev).add(key));
    try {
      await api.post('/trash/purge', { namespace: file.namespace, path: file.filePath });
      setConfirmRemove(null);
    } catch (e: any) {
      toast.error(e?.message ?? 'Delete failed');
    } finally {
      await mutate().catch(() => {});
      setRemoving((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const removeBusy = confirmRemove
    ? removing.has(`${confirmRemove.namespace}/${confirmRemove.filePath}`)
    : false;

  const columns = React.useMemo<any[]>(() => [
    {
      accessorKey: 'filePath',
      header: 'Name',
      cell: ({ row }: any) => {
        const file = row.original as FileInfo;
        return (
          <div className="flex items-center gap-2">
            <FileThumbnail mimeType={file.mimeType} url={file.url} fileName={file.filePath} size="sm" />
            <span className="font-medium text-txt">{file.filePath.split('/').pop() ?? file.filePath}</span>
          </div>
        );
      },
    },
    {
      accessorKey: 'namespace',
      header: 'Bucket',
      cell: ({ row }: any) => <span className="text-txt-muted">{(row.original as FileInfo).namespace}</span>,
    },
    {
      accessorKey: 'size',
      header: 'Size',
      cell: ({ row }: any) => <span className="text-txt-muted">{formatBytes((row.original as FileInfo).size)}</span>,
    },
    {
      accessorKey: 'deletedAt',
      header: 'Deleted',
      cell: ({ row }: any) => {
        const file = row.original as FileInfo;
        return <span className="text-txt-muted">{file.deletedAt ? formatRelativeTime(file.deletedAt) : '-'}</span>;
      },
    },
    {
      id: 'trash-actions',
      header: 'Action',
      enableSorting: false,
      cell: ({ row }: any) => {
        const file = row.original as FileInfo;
        const key = `${file.namespace}/${file.filePath}`;
        const isRestoring = restoring.has(key);
        const isRemoving = removing.has(key);
        return (
          // Every column is as wide as the others: two buttons in words did not fit, and Restore was cut off.
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleRestore(file)}
              disabled={isRestoring || isRemoving}
              className="gap-1"
            >
              <RotateCcw size={12} />
              Restore
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmRemove(file)}
              disabled={isRestoring || isRemoving}
              aria-label="Delete forever"
              title="Delete forever"
            >
              <X size={12} />
            </Button>
          </div>
        );
      },
    },
  ], [removing, restoring]);

  return (
    <div className="flex h-full flex-col">
      <NPageHeader
        icon={Trash2}
        title="Trash"
        subtitle="Restore or permanently delete files"
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-5">
        <div className="min-h-0 flex-1 overflow-auto">
          <NTable<FileInfo, 'table'>
            data={data ?? []}
            columns={columns}
            loading={isLoading}
            error={error}
            getRowId={(file) => `${file.namespace}/${file.filePath}`}
            availableModes={['table']}
            mode="table"
            showCheckbox={false}
            showViewToggle={false}
            loadingText="Loading trash..."
            renderEmpty={() => (noTrash
              ? <NEmptyState icon={Trash2} title="This storage has no Trash" description="Files deleted here are deleted for good." />
              : <NEmptyState icon={Trash2} title="Trash is empty" description="Deleted files will appear here." />)}
            renderError={(err) => <NEmptyState icon={Trash2} title="Error" description={err?.message ?? 'Failed to load trash.'} />}
            onRowContextMenu={(e, file) => ctx.open(e, [
              { label: 'Restore', icon: RotateCcw, onSelect: () => void handleRestore(file) },
              { label: 'Delete forever', icon: X, danger: true, separatorBefore: true, onSelect: () => setConfirmRemove(file) },
            ])}
          />
        </div>
        {!!data?.length && (
          <div className="mt-2 px-1 text-[10px] text-txt-muted">
            Soft-deleted files remain here until permanently removed or restored.
          </div>
        )}
        {ctx.menu}
        <NConfirmDialog
          open={!!confirmRemove}
          onOpenChange={(open) => { if (!open) setConfirmRemove(null); }}
          onConfirm={handleRemove}
          title="Delete file permanently?"
          description={confirmRemove ? `This will permanently delete "${confirmRemove.filePath}". This action cannot be undone.` : 'This action cannot be undone.'}
          confirmLabel="Yes, delete"
          cancelLabel="Cancel"
          variant="destructive"
          loading={removeBusy}
        />
      </div>
    </div>
  );
}
