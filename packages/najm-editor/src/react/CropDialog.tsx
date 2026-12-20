import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { wholeShape, type PictureState } from '../commands/objects';
import { resolveAsset, type EditorHost } from '../document/host';
import type { ImageCrop } from '../document/model';
import { NO_CROP } from '../document/picture';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

type Side = keyof ImageCrop;
const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
/** The least that is kept across and down, in per cent of the picture. */
const LEAST = 5;
const HANDLES: readonly (readonly Side[])[] = [['left'], ['top'], ['right'], ['bottom'], ['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']];
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * Which part of a picture is shown. Nothing is cut for good: the picture is
 * kept whole. One that cannot be loaded cannot be cut either, and says so.
 */
export function CropDialog({ picture, host, accept, onCrop, onCancel, messages: m }: {
  picture: PictureState; host: EditorHost;
  /** Whether the document takes the part left. */
  accept: (crop: ImageCrop | null) => boolean;
  onCrop: (crop: ImageCrop | null) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [crop, setCrop] = useState<ImageCrop>(picture.crop ?? NO_CROP);
  const src = resolveAsset(picture.src, host);
  const [found, setFound] = useState<'waiting' | 'shown' | 'missing'>(src === null ? 'missing' : 'waiting');
  const cut = Object.values(crop).some((side) => side > 0) ? crop : null;
  const right = accept(cut);
  const taken = (from: ImageCrop, side: Side, value: number): ImageCrop => ({ ...from, [side]: tenth(Math.max(0, Math.min(100 - LEAST - from[OPPOSITE[side]], value))) });

  const press = (event: PointerEvent<HTMLElement>, sides: readonly Side[]) => {
    if (event.button !== 0 || !stage.current) return;
    event.preventDefault();
    event.currentTarget.focus();
    const { width, height } = stage.current.getBoundingClientRect();
    const [x, y, from, handle] = [event.clientX, event.clientY, crop, event.currentTarget];
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = (now) => {
      const [across, down] = [((now.clientX - x) * 100) / width, ((now.clientY - y) * 100) / height];
      setCrop(sides.reduce((next, side) => taken(next, side, from[side] + (side === 'left' ? across : side === 'right' ? -across : side === 'top' ? down : -down)), from));
    };
    handle.onlostpointercapture = () => { handle.onpointermove = null; };
  };
  const onKeyDown = (event: KeyboardEvent, side: Side) => {
    const across = side === 'left' || side === 'right';
    const by = event.key === (across ? 'ArrowRight' : 'ArrowDown') ? 1 : event.key === (across ? 'ArrowLeft' : 'ArrowUp') ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    setCrop(taken(crop, side, crop[side] + (side === 'left' || side === 'top' ? by : -by) * (event.shiftKey ? 5 : 1)));
  };
  const names = { left: m.cropLeft, top: m.cropTop, right: m.cropRight, bottom: m.cropBottom };

  return (
    <Dialog title={m.crop} onCancel={onCancel}>
      {found === 'missing' ? <p className="ne-note" role="alert">{m.pictureMissing}</p> : (
        <>
          <p className="ne-note">{m.cropHint}</p>
          <div ref={stage} className="ne-stage" dir="ltr" style={{ aspectRatio: wholeShape(picture) }}>
            <img src={src ?? undefined} alt={m.picture} draggable={false} onLoad={() => setFound('shown')} onError={() => setFound('missing')} />
            <div className="ne-crop" style={{ left: `${crop.left}%`, top: `${crop.top}%`, right: `${crop.right}%`, bottom: `${crop.bottom}%` }}>
              {HANDLES.map((sides) => {
                const [side] = sides;
                // An edge has the keyboard too; a corner is two of them.
                const own = sides.length > 1 ? { 'aria-hidden': true } : {
                  role: 'slider', tabIndex: 0, 'aria-label': names[side], 'aria-valuemin': 0, 'aria-valuemax': 100 - LEAST - crop[OPPOSITE[side]], 'aria-valuenow': crop[side],
                  'aria-orientation': side === 'left' || side === 'right' ? 'horizontal' as const : 'vertical' as const, onKeyDown: (event: KeyboardEvent) => onKeyDown(event, side),
                };
                return <span key={sides.join()} data-crop={sides.join(' ')} onPointerDown={(event) => press(event, sides)} {...own} />;
              })}
            </div>
          </div>
          {!right && <p className="ne-note" role="alert">{m.cropThin}</p>}
        </>
      )}
      <div>
        {found !== 'missing' && <button type="button" disabled={!cut} onClick={() => setCrop(NO_CROP)}>{m.cropWhole}</button>}
        <button type="button" onClick={onCancel}>{m.cancel}</button>
        <button type="button" className="ne-main" disabled={found !== 'shown' || !right} onClick={() => onCrop(cut)}>{m.cropApply}</button>
      </div>
    </Dialog>
  );
}
