import { pictureTools, tableTools, ToolControl, type ToolItem } from './items';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/**
 * The tools of the table or the picture the selection is in, or of the host's
 * block selected (`own`). They stand at the foot of the editor, always in
 * sight: coming and going there, they do not move the page under the pointer.
 */
export function Tools({ state, commands, messages: m, own }: { state: EditorState; commands: EditorCommands; messages: EditorMessages; own?: { label: string; items: readonly ToolItem[] } }) {
  const span = (...items: (ToolItem | null)[]) => <span>{items.map((item, index) => item && <ToolControl key={index} item={item} />)}</span>;
  const picture = pictureTools(state, commands, m);
  if (picture) {
    const p = picture;
    return (
      <div className="ne-toolbar ne-tools" role="group" aria-label={m.picture}>
        {span(p.smaller, p.width, p.larger)}
        {span(p.left, p.center, p.right)}
        {p.below ? span(p.below) : span(p.wrap, p.over, p.foot, p.border, p.crop)}
        {p.moveUp && span(p.moveUp, p.moveDown)}
        {span(p.remove)}
      </div>
    );
  }
  const table = tableTools(state, commands, m);
  if (table) {
    const t = table;
    return (
      <div className="ne-toolbar ne-tools" role="group" aria-label={m.table}>
        {span(t.rowAbove, t.rowBelow, t.columnBefore, t.columnAfter)}
        {span(t.deleteRow, t.deleteColumn, t.deleteTable)}
        {span(t.merge, t.split)}
        {span(t.narrower, t.wider, t.evenColumns)}
        {span(t.shorter, t.taller, t.autoHeight)}
        {span(t.header)}
        {span(t.shading, t.borders)}
        {span(t.insertPicture)}
        {span(t.moveUp, t.moveDown)}
      </div>
    );
  }
  if (!own?.items.length) return null;
  return <div className="ne-toolbar ne-tools" role="group" aria-label={own.label}>{span(...own.items)}</div>;
}
