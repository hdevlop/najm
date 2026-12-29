import React, { useState } from 'react';
import { Check, Copy, X, AlertTriangle } from 'lucide-react';
import { useApiClient } from '../../../lib/api';
import { addSharedLink } from '../../../lib/sharedLinks';
import { ordinaryLink } from '../../../lib/links';
import { useStudio } from '../../../providers';
import { useTagCapabilities } from '../../tags/hooks/useTagCapabilities';
import type { PresignModalProps } from '../types';

/**
 * A link to one file. A storage that can sign one makes a link that expires;
 * any other offers the file's ordinary address, and says that it does not.
 */
export function PresignModal({ file, onClose }: PresignModalProps) {
  const api = useApiClient();
  const studio = useStudio();
  const { data: capabilities, known, error: unknown } = useTagCapabilities();
  const [ttl, setTtl] = useState(300);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const generate = async () => {
    setLoading(true);
    setError('');
    setUrl('');
    try {
      const res = await api.post<{ url: string }>(`/${file.namespace}/files/presign`, {
        path: file.filePath,
        method: 'GET',
        ttlSeconds: ttl,
      });
      setUrl(res.url);
      addSharedLink({
        id: `${file.namespace}/${file.filePath}/${Date.now()}`,
        url: res.url,
        namespace: file.namespace,
        filePath: file.filePath,
        createdAt: new Date().toISOString(),
        ttlSeconds: ttl,
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to generate URL');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-96 rounded-xl border border-white/10 bg-bg-elev-2 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="text-sm font-bold text-txt">{known && !capabilities.presign ? 'Link to this file' : 'Share File'}</div>
          <button onClick={onClose} className="text-txt-muted hover:text-txt" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {error && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            <AlertTriangle size={14} />
            {error}
          </div>
        )}

        {!known && <div className="text-xs text-txt-muted">{unknown ? 'The storage does not say which links it can make.' : 'Loading…'}</div>}
        {known && !capabilities.presign && (
          <>
            <p className="text-xs text-txt-muted">
              This link does not expire. It opens for whoever the storage lets read the file, and may ask them to sign in.
            </p>
            <LinkRow url={ordinaryLink(file, studio)} />
          </>
        )}

        {known && capabilities.presign && <><div className="mb-3">
          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">
            TTL (seconds)
          </label>
          <input
            type="range"
            min={60}
            max={86400}
            step={60}
            value={ttl}
            onChange={(e) => setTtl(Number(e.target.value))}
            className="w-full accent-brand"
          />
          <div className="text-xs text-txt-muted">{Math.floor(ttl / 60)} minutes</div>
        </div>

        <button
          onClick={generate}
          disabled={loading}
          className="w-full rounded-lg bg-brand py-2 text-sm font-medium text-white hover:bg-brand-dim disabled:opacity-50"
        >
          {loading ? 'Generating…' : 'Generate URL'}
        </button>

        {url && <LinkRow key={url} url={url} />}</>}
      </div>
    </div>
  );
}

function LinkRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Without a secure page there is no clipboard: the link can still be selected.
    await navigator.clipboard?.writeText(url).then(() => setCopied(true), () => {});
  };
  return (
    <div className="mt-3 flex items-center gap-2 rounded-lg bg-bg-elev-1 p-2">
      <code className="flex-1 select-all truncate text-[10px] text-txt-muted">{url}</code>
      <button onClick={copy} className="text-txt-muted hover:text-txt" aria-label="Copy URL">
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  );
}
