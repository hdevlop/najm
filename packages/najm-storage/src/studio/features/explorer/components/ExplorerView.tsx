import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { toast } from 'sonner';
import { Archive, FolderPlus, Trash2, Copy, Link, Share2, Move, Tag, UploadCloud, X } from 'lucide-react';
import { NPageHeader, NBulkActionsBar, type NBulkAction } from 'najm-kit';

import { useObjects } from '../hooks/useObjects';
import { useSelection } from '../hooks/useSelection';
import { FileBrowser, type FileRow } from './FileBrowser';
import type { SortingState } from '@tanstack/react-table';
import type { SortKey, SortDir, FileItem } from '../types';
import { Breadcrumb } from './Breadcrumb';
import { MoreBar } from './MoreBar';
import { PreviewSheet } from '../../preview/components/PreviewSheet';
import { FilePropertiesSheet } from '../../preview/components/FilePropertiesSheet';

import { useExplorerMutations } from '../hooks/useExplorerMutations';
import { useExplorerClipboard } from '../hooks/useExplorerClipboard';
import { useExplorerDialogs } from '../hooks/useExplorerDialogs';
import { useExplorerContextMenu } from '../hooks/useExplorerContextMenu';
import { useBackgroundContextMenu } from '../hooks/useBackgroundContextMenu';
import { useUploadManager } from '../hooks/useUploadManager';
import { NConfirmDialog } from 'najm-kit';
import { NewFolderSheet } from './NewFolderSheet';
import { RenameSheet } from './RenameSheet';
import { MoveSheet } from './MoveSheet';
import { PathList } from './PathList';
import { UploadSheet } from './UploadSheet';
import { TrashDialog } from '../../trash/components/TrashDialog';
import { PasteConflictDialog } from './PasteConflictDialog';
import { PresignModal } from '../../presign/components/PresignModal';
import { TagEditorSheet } from '../../tags/components/TagEditorSheet';
import { useTagCapabilities } from '../../tags/hooks/useTagCapabilities';
import { useFilesByTag } from '../../tags/hooks/useFilesByTag';

interface Props {
  bucket: string;
  view: 'list' | 'grid';
  onViewChange: (v: 'list' | 'grid') => void;
  prefix: string;
  onPrefixChange: (p: string) => void;
}

const NONE: never[] = [];

export function ExplorerView({ bucket, view, onViewChange, prefix, onPrefixChange }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [shareFile, setShareFile] = useState<FileItem | null>(null);
  const [tagPaths, setTagPaths] = useState<string[] | null>(null);

  const objects = useObjects(tagFilter ? null : bucket, prefix);
  const tagged = useFilesByTag(tagFilter ? bucket : null, tagFilter ?? '');
  const listing = tagFilter ? tagged : objects;
  const { mutate } = objects;
  const { mutate: mutateTagFilter } = tagged;
  const refresh = useCallback(() => { mutate(); mutateTagFilter(); }, [mutate, mutateTagFilter]);

  const files = (listing.data?.files ?? NONE) as FileItem[];
  const folders = listing.data?.folders ?? NONE;
  const isLoadingEffective = tagFilter ? !tagged.data : objects.isLoading;
  const { data: capabilities, known: capabilitiesKnown } = useTagCapabilities();
  const { selected, clear, setAll } = useSelection();

  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [propertiesFile, setPropertiesFile] = useState<FileItem | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const sorting = useMemo<SortingState>(
    () => (sortKey ? [{ id: sortKey, desc: sortDir === 'desc' }] : []),
    [sortKey, sortDir],
  );
  const [uploadOpen, setUploadOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);

  const existingPaths = useMemo(() => [...files.map((f) => f.filePath), ...folders], [files, folders]);
  const mutations = useExplorerMutations(bucket, refresh);
  const clipboard = useExplorerClipboard(mutations, prefix, existingPaths);
  const dialogs   = useExplorerDialogs({
    prefix, mutations, onSelectionChange: setAll,
    permanentDelete: capabilitiesKnown && !capabilities.trash,
  });
  const uploads   = useUploadManager(bucket, prefix, refresh);

  const openUpload = useCallback(() => setUploadOpen(true), []);

  const cutPaths = useMemo(
    () => clipboard.clipboard?.mode === 'cut' ? new Set(clipboard.clipboard.paths) : undefined,
    [clipboard.clipboard],
  );

  const selectAll = useCallback(() => {
    const keys = [...folders, ...files.map((f) => f.filePath)];
    setAll(keys);
  }, [folders, files, setAll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'a') return;
      const t = e.target as HTMLElement | null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      e.preventDefault();
      selectAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectAll]);

  const onSortChange = useCallback((k: SortKey) => {
    if (sortKey === k) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setSortDir('asc'); }
  }, [sortKey, sortDir]);

  const handleSortingChange = useCallback((state: SortingState) => {
    const next = state[0];
    if (next) {
      setSortKey(next.id as SortKey);
      setSortDir(next.desc ? 'desc' : 'asc');
    }
  }, []);

  const ctx = useExplorerContextMenu({
    files, selected, dialogs, clipboard, mutations,
    sortKey, sortDir, onSortChange, onSelectAll: selectAll,
    onUploadClick: openUpload,
    view, onViewChange,
    onProperties: (file) => setPropertiesFile(file),
    onShareFile: (file) => setShareFile(file),
    onTagFile: (file) => setTagPaths([file.filePath]),
    capabilities,
    bucket,
  });

  useBackgroundContextMenu(rootRef, ctx.openBackground);

  const { openItem } = ctx;
  const handleRowContextMenu = useCallback((e: React.MouseEvent, row: FileRow) => {
    openItem(e, { key: row.key, isFolder: row.isFolder });
  }, [openItem]);
  const handleModeChange = useCallback((mode: 'table' | 'cards') => onViewChange(mode === 'cards' ? 'grid' : 'list'), [onViewChange]);

  const handleNavigate = useCallback((key: string, isFolder: boolean) => {
    if (isFolder) onPrefixChange(key);
    else setPreviewFile(files.find((f) => f.filePath === key) ?? null);
  }, [files, onPrefixChange]);

  const handleTagFilter = useCallback((tagName: string) => {
    setTagFilter(tagName === tagFilter ? null : tagName);
  }, [tagFilter]);

  const handleDragMove = useCallback(async (sourcePath: string, targetFolder: string) => {
    const name = sourcePath.split('/').pop()!;
    const to = `${targetFolder}${name}`;
    const currentFolder = sourcePath.includes('/')
      ? sourcePath.slice(0, sourcePath.lastIndexOf('/') + 1)
      : '';
    if (to === sourcePath || targetFolder === currentFolder) return;
    try {
      await mutations.move(sourcePath, to);
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? 'Move failed');
    }
  }, [mutations, refresh]);

  const handleBatchAction = useCallback((action: string) => {
    const paths = Array.from(selected) as string[];
    if (!paths.length) return;
    if (action === 'delete') dialogs.delete.open(paths);
    else if (action === 'move') dialogs.move.open(paths);
    else if (action === 'copy') {
      clipboard.copy(paths);
      clear();
      toast.success(`${paths.length} item${paths.length === 1 ? '' : 's'} copied — paste in another folder`);
    }
    else if (action === 'tag') {
      if (!capabilities?.tags) {
        toast.info('Tags are not available for this storage provider');
        return;
      }
      setTagPaths(paths);
    }
    else if (action === 'share') {
      if (paths.length > 1) {
        toast.info('Select a single file: a link opens one file');
        return;
      }
      const file = files.find(f => f.filePath === paths[0]);
      if (!file) { toast.info('Folders have no link: select a file'); return; }
      setShareFile(file);
    }
  }, [selected, dialogs, clipboard, clear, files, capabilities?.tags]);

  return (
    <div ref={rootRef} className="flex h-full flex-col">
      <NPageHeader
        icon={Archive}
        title={bucket ?? 'Bucket Explorer'}
        subtitle="Files and folders"
        actions={
          <>
            {capabilities.trash && <button
              onClick={() => setTrashOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-txt hover:bg-white/10"
              aria-label="Open trash"
              title="Trash"
            >
              <Trash2 size={14} /> Trash
            </button>}
            <button
              onClick={dialogs.newFolder.open}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-txt hover:bg-white/10"
              aria-label="Create new folder"
            >
              <FolderPlus size={14} /> New folder
            </button>
            <button
              onClick={openUpload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1.5 text-xs text-white hover:bg-brand/90"
              aria-label="Upload files"
            >
              <UploadCloud size={14} /> Upload
            </button>
          </>
        }
      />
      <div className="border-b border-border px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Breadcrumb prefix={prefix} onNavigate={onPrefixChange} />
          {tagFilter && (
            <span className="inline-flex items-center gap-1 rounded-md bg-brand/15 px-2 py-0.5 text-xs font-medium text-brand">
              Tag: {tagFilter}
              <button onClick={() => setTagFilter(null)} className="ml-0.5 hover:text-white" aria-label="Clear tag filter">
                <X size={12} />
              </button>
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 overflow-hidden">
          <FileBrowser
            files={files}
            folders={folders}
            namespace={bucket}
            mode={view === 'grid' ? 'cards' : 'table'}
            onModeChange={handleModeChange}
            selected={selected}
            onSelectAll={setAll}
            onNavigate={handleNavigate}
            cutPaths={cutPaths}
            onRowContextMenu={handleRowContextMenu}
            onMoveToFolder={handleDragMove}
            loading={isLoadingEffective}
            onTagFilter={handleTagFilter}
            sorting={sorting}
            onSortingChange={handleSortingChange}
          />
        </div>
      </div>
      {listing.hasMore && (
        <MoreBar shown={files.length + folders.length} loading={listing.isLoadingMore} failed={!!listing.error} onMore={listing.loadMore} />
      )}
      {selected.size > 0 && (
        <div className="relative h-0 w-full">
          <NBulkActionsBar
            count={selected.size}
            variant="floating"
            onClear={clear}
            onAction={handleBatchAction}
            actions={[
              { id: 'move',   label: 'Move',   icon: Move } as NBulkAction,
              { id: 'copy',   label: 'Copy',   icon: Copy } as NBulkAction,
              ...(capabilities?.tags ? [{ id: 'tag', label: 'Tag', icon: Tag } as NBulkAction] : []),
              (capabilities.presign ? { id: 'share', label: 'Share', icon: Share2 } : { id: 'share', label: 'Get link', icon: Link }) as NBulkAction,
              { id: 'delete', label: 'Delete', icon: Trash2, danger: true } as NBulkAction,
            ]}
          />
        </div>
      )}

      {ctx.menu}
      <PreviewSheet file={previewFile} files={files} onClose={() => setPreviewFile(null)} onNavigate={(f) => setPreviewFile(f)} />
      <FilePropertiesSheet file={propertiesFile} onClose={() => setPropertiesFile(null)} />

      <NewFolderSheet state={dialogs.newFolder.state} prefix={prefix} onChange={dialogs.newFolder.change} onSubmit={dialogs.newFolder.submit} onClose={dialogs.newFolder.close} />
      <RenameSheet    state={dialogs.rename.state}    onChange={dialogs.rename.change}    onSubmit={dialogs.rename.submit}    onClose={dialogs.rename.close} />
      <MoveSheet      state={dialogs.move.state}      onChange={dialogs.move.change}      onSubmit={dialogs.move.submit}      onClose={dialogs.move.close} />
      <PasteConflictDialog
        state={clipboard.conflict}
        onReplace={() => clipboard.resolveConflict('replace')}
        onSkip={() => clipboard.resolveConflict('skip')}
        onKeepBoth={() => clipboard.resolveConflict('keep-both')}
        onCancel={() => clipboard.resolveConflict('cancel')}
      />
      <NConfirmDialog
        open={!!dialogs.delete.state}
        onOpenChange={(open) => { if (!open && !dialogs.delete.state?.busy) dialogs.delete.close(); }}
        onConfirm={dialogs.delete.submit}
        title={`Delete ${dialogs.delete.state?.paths.length ?? 0} item${(dialogs.delete.state?.paths.length ?? 0) === 1 ? '' : 's'}${dialogs.delete.state?.permanent ? ' permanently' : ''}?`}
        description={dialogs.delete.state?.permanent
          ? 'This storage has no Trash: the files are deleted for good and cannot be restored.'
          : 'Files will be moved to Trash where you can restore them or remove them permanently.'}
        confirmLabel={dialogs.delete.state?.permanent ? 'Delete permanently' : 'Delete'}
        cancelLabel="Cancel"
        variant="destructive"
        loading={dialogs.delete.state?.busy ?? false}
      >
        {dialogs.delete.state && <PathList paths={dialogs.delete.state.paths} reasons={dialogs.delete.state.reasons} />}
        {dialogs.delete.state?.error && <p className="mt-2 text-xs text-red-400">{dialogs.delete.state.error}</p>}
      </NConfirmDialog>
      <UploadSheet    open={uploadOpen} onOpenChange={setUploadOpen} prefix={prefix} manager={uploads} />
      <TrashDialog    open={trashOpen}  onOpenChange={(open) => { setTrashOpen(open); if (!open) refresh(); }} />
      {shareFile && <PresignModal file={shareFile} onClose={() => setShareFile(null)} />}
      {tagPaths && tagPaths.length > 0 && (
        <TagEditorSheet
          open={!!tagPaths}
          namespace={bucket}
          paths={tagPaths}
          onClose={() => setTagPaths(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
