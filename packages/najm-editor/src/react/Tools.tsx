import type { ReactNode } from 'react';
import type { PictureChange, TableChange } from '../commands/objects';
import { ICONS } from './icons';
import { SHADES, type EditorMessages } from './messages';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/**
 * The tools of the table or the picture the selection is in. They stand at the
 * foot of the editor, always in sight: coming and going there, they do not
 * move the page under the pointer.
 */
export function Tools({ state: { table, picture }, commands, messages: m }: { state: EditorState; commands: EditorCommands; messages: EditorMessages }) {
  if (!table && !picture) return null;
  const button = (label: string, content: ReactNode, run: () => void, { pressed, enabled = true }: { pressed?: boolean; enabled?: boolean } = {}) => (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={!enabled} onMouseDown={(event) => event.preventDefault()} onClick={run}>{content}</button>
  );
  const shape = (change: TableChange) => () => { commands.run({ type: 'table', change }); };
  const turn = (change: PictureChange) => () => { commands.run({ type: 'picture', change }); };
  const move = <span>{button(m.moveUp, ICONS.up, () => commands.run({ type: 'move', to: -1 }))}{button(m.moveDown, ICONS.down, () => commands.run({ type: 'move', to: 1 }))}</span>;

  if (picture) {
    const { align, cell, wrap, canWrap, below } = picture;
    const side = (value: typeof align, label: string) => button(label, ICONS[value], turn({ align: value }), { pressed: align === value });
    return (
      <div className="ne-toolbar ne-tools" role="group" aria-label={m.picture}>
        <span>
          {button(m.pictureSmaller, '−', turn({ step: -1 }))}
          <output>{cell ? `${picture.width} mm` : `${Math.round(picture.width)} %`}</output>
          {button(m.pictureLarger, '+', turn({ step: 1 }))}
        </span>
        <span>{side('left', m.pictureLeft)}{side('center', m.pictureCenter)}{side('right', m.pictureRight)}</span>
        {cell ? <span>{button(m.pictureBelow, ICONS.below, turn({ below: !below }), { pressed: below })}</span> : (
          <>
            <span>{button(m.pictureWrap, ICONS.wrap, turn({ wrap: !wrap }), { pressed: wrap, enabled: wrap || canWrap })}{button(m.crop, ICONS.crop, () => commands.open('crop'), { pressed: picture.crop !== null })}</span>
            {move}
          </>
        )}
        <span>{button(m.deletePicture, ICONS.remove, () => commands.run({ type: 'delete' }))}</span>
      </div>
    );
  }
  const { header, canHeader, canMerge, canSplit, shade, borders, columns } = table!;
  const shades = m.shades.split('|');
  return (
    <div className="ne-toolbar ne-tools" role="group" aria-label={m.table}>
      <span>
        {button(m.rowAbove, ICONS.rowAbove, shape({ insert: 'row', at: 'before' }))}{button(m.rowBelow, ICONS.rowBelow, shape({ insert: 'row', at: 'after' }))}
        {button(m.columnBefore, ICONS.columnBefore, shape({ insert: 'column', at: 'before' }))}{button(m.columnAfter, ICONS.columnAfter, shape({ insert: 'column', at: 'after' }))}
      </span>
      <span>
        {button(m.deleteRow, ICONS.deleteRow, shape({ remove: 'row' }))}{button(m.deleteColumn, ICONS.deleteColumn, shape({ remove: 'column' }))}{button(m.deleteTable, ICONS.remove, shape({ remove: 'table' }))}
      </span>
      <span>{button(m.merge, ICONS.merge, shape({ merge: true }), { enabled: canMerge })}{button(m.split, ICONS.split, shape({ split: true }), { enabled: canSplit })}</span>
      <span>
        {button(m.narrower, ICONS.narrower, () => commands.resize({ width: -1 }), { enabled: columns > 1 })}{button(m.wider, ICONS.wider, () => commands.resize({ width: 1 }), { enabled: columns > 1 })}
        {button(m.evenColumns, ICONS.even, shape({ width: 'even' }), { enabled: columns > 1 })}
      </span>
      <span>
        {button(m.shorter, ICONS.shorter, () => commands.resize({ height: -1 }))}{button(m.taller, ICONS.taller, () => commands.resize({ height: 1 }))}
        {button(m.autoHeight, ICONS.auto, shape({ height: null }), { enabled: table!.height !== null })}
      </span>
      <span>{button(m.header, ICONS.header, shape({ header: !header }), { pressed: header, enabled: canHeader })}</span>
      <span>
        <select title={m.shading} aria-label={m.shading} value={shade ?? ''} onChange={({ target }) => commands.run({ type: 'table', change: { shade: target.value || null } })}>
          <option value="">{shades[0]}</option>
          {SHADES.map((color, index) => <option key={color} value={color} style={{ backgroundColor: `#${color}`, color: '#111' }}>{shades[index + 1]}</option>)}
          {/* One a copy brought: shown as it is. */}
          {shade && !(SHADES as readonly string[]).includes(shade) && <option value={shade} style={{ backgroundColor: `#${shade}` }}>{`#${shade}`}</option>}
        </select>
        <select title={m.borders} aria-label={m.borders} value={borders} onChange={({ target }) => commands.run({ type: 'table', change: { borders: target.value as typeof borders } })}>
          <option value="all">{m.bordersAll}</option><option value="outside">{m.bordersOutside}</option><option value="rows">{m.bordersRows}</option><option value="none">{m.bordersNone}</option>
        </select>
      </span>
      <span>{button(m.insertPicture, ICONS.picture, () => commands.open('picture'))}</span>
      {move}
    </div>
  );
}
