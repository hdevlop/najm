import React from 'react';
import { Button, Input, NSheet } from 'najm-kit';
import { FolderInput } from 'lucide-react';
import type { MoveState } from '../types';
import { PathList } from './PathList';

interface Props {
  state: MoveState | null;
  onChange: (patch: Partial<MoveState>) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export function MoveSheet({ state, onChange, onSubmit, onClose }: Props) {
  const count = state?.paths.length ?? 0;
  return (
    <NSheet
      icon={FolderInput}
      open={!!state}
      onOpenChange={(v) => { if (!v && state && !state.busy) onClose(); }}
      title={`Move ${count} item${count === 1 ? '' : 's'}`}
      description="Enter destination folder (relative to bucket root). Leave empty to move to root."
      width={480}
      contentClassName="bg-bg-elev-1"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={state?.busy}>Cancel</Button>
          <Button onClick={onSubmit} disabled={state?.busy}>Move</Button>
        </div>
      }
    >
      <label className="block text-xs font-medium text-txt-muted mb-1">Destination folder</label>
      <Input
        autoFocus
        value={state?.dest ?? ''}
        onChange={(e) => onChange({ dest: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') onSubmit(); }}
        placeholder="path/to/folder/"
      />
      {state && state.paths.length > 0 && (
        <div className="mt-3"><PathList paths={state.paths} reasons={state.reasons} /></div>
      )}
      {state?.error && <p className="mt-2 text-xs text-red-400">{state.error}</p>}
    </NSheet>
  );
}
