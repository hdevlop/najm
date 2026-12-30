import { Component, memo, type ReactNode } from 'react';
import { defined, type EditorHost } from '../document/host';
import type { ExtensionBlock, Json } from '../document/model';
import { UnknownView } from './blocks';
import type { Shift } from './measure';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/** What a block of the host's is drawn with. */
export interface ExtensionViewProps {
  block: ExtensionBlock;
  data: Json;
  /** `edit`: in an editor that writes; `read`: in one that does not; `print`: in a preview, on paper, and where pages are measured. Each should take the same room. */
  mode: 'edit' | 'read' | 'print';
  /** Selected alone in the editor. */
  selected: boolean;
  /** Its data changed, as one step to undo, checked by its definition. `typing`: changes of one name soon after one another are one step. False when refused or reading. */
  update: (data: Json, typing?: string) => boolean;
  /** The document's language, to write numbers and dates in. */
  language: string;
}

/** A number a tool sets: its two buttons go a step less and a step more, and it is typed between them. */
export interface ToolNumber {
  value: number;
  min: number;
  max: number;
  /** 1 unless said. */
  step?: number;
  /** What its two buttons are called, in the language of the editor's own words. */
  less: string;
  more: string;
}

/** A tab of the host's in the ribbon (`ribbon.tabs`), as its blocks' tools name it: `host:` and its id. */
export type HostTabKey = `host:${string}`;

/** A command a block of the host's adds to the editor. */
export interface ExtensionTool {
  /** Unique in its extension. */
  id: string;
  /** Its name, in the language of the editor's own words: it is said and shown. */
  label: string;
  /** What is written beside its icon where its name is long: the name is still said, and in its tooltip. `null`: its icon alone. */
  caption?: string | null;
  icon?: ReactNode;
  /**
   * The group of its tab it stands in, by its name: groups come in the order
   * they are first named, each in columns of two tools. None: the extension's own.
   */
  group?: string;
  /** A number in place of a button. `null`: none to set now. `run` is told the one asked for. */
  number?: (state: EditorState) => ToolNumber | null;
  /** The ribbon's tab it is on, `insert` unless said; `review`: a check of the document; `selected`: shown while its block is selected alone; `host:<id>`: a tab of the host's own (`ribbon.tabs`), or `insert` where the ribbon has none of that name. */
  tab?: 'home' | 'insert' | 'layout' | 'review' | 'selected' | HostTabKey;
  /** Its keys, as `Ctrl+Shift+T` or `Alt+Shift+I`. Ctrl (⌘ on a Mac) or Alt is needed: a plain key is for typing. */
  shortcut?: string;
  enabled?: (state: EditorState) => boolean;
  pressed?: (state: EditorState) => boolean;
  /** `asked`: of a `number`, the one asked for, within its bounds; `typed`: as it is typed, so that a host may take the digits of one number as one step to undo. */
  run: (editor: EditorCommands, state: EditorState, asked?: { value: number; typed: boolean }) => void;
}

/**
 * The React side of a block of the host's: its look and its tools. What it is
 * and what it may hold is its `ExtensionDefinition`, in `host.extensions`,
 * under the same type. Without this the block is still kept, shown as the
 * words its definition gives, or as a placeholder.
 */
export interface EditorExtension {
  type: string;
  /** Its name in the language of the editor's own words: its group in the ribbon, its tab while selected. */
  label: string;
  /**
   * The tab of the host's own its `selected` tools are on, first in it, in place of a tab that comes and goes
   * with the block. Selecting the block alone opens it, and what is selected next goes back to the tab before,
   * unless a person chose it: then it stays.
   */
  tab?: HostTabKey;
  render?: (props: ExtensionViewProps) => ReactNode;
  tools?: readonly ExtensionTool[];
}

/** What a host gave that the editor cannot use: a programming mistake, said once, before anything is drawn. */
export class ExtensionSetupError extends Error {
  override name = 'ExtensionSetupError';
  constructor(readonly problems: readonly string[]) {
    super(`najm-editor cannot use the extensions given: ${problems.join('; ')}`);
  }
}

export type Keys = { mod: boolean; shift: boolean; alt: boolean; key: string };
/** The editor's own keys: no extension takes them. */
const OWN_KEYS: readonly [string, string][] = [
  ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Ctrl+Y', 'Redo'], ['Ctrl+B', 'Bold'], ['Ctrl+I', 'Italic'], ['Ctrl+U', 'Underline'],
  ['Ctrl+]', 'Larger text'], ['Ctrl+[', 'Smaller text'], ['Ctrl+>', 'Larger text'], ['Ctrl+<', 'Smaller text'], ['Ctrl+M', 'Indent'], ['Ctrl+Shift+M', 'Outdent'],
  ['Ctrl+Space', 'Plain words'], ['Ctrl+Enter', 'New page'], ['Ctrl+A', 'Select all'], ['Ctrl+F', 'Find'], ['Ctrl+H', 'Replace'], ['Ctrl+P', 'Print'],
  ['Ctrl+C', 'Copy'], ['Ctrl+X', 'Cut'], ['Ctrl+V', 'Paste'], ['Ctrl+Shift+V', 'Paste as words'], ['Alt+F10', 'The bar'], ['Ctrl+F1', 'Fold the ribbon'],
  ['Alt+ArrowUp', 'Move up'], ['Alt+ArrowDown', 'Move down'], ['Alt+Shift+ArrowUp', 'Move up'], ['Alt+Shift+ArrowDown', 'Move down'],
  ['Alt+Shift+ArrowLeft', 'Narrower'], ['Alt+Shift+ArrowRight', 'Wider'],
];
const NAMED = new Map(['space', 'enter', 'escape', 'tab', 'backspace', 'delete', 'home', 'end', 'pageup', 'pagedown', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ...Array.from({ length: 12 }, (_, index) => `f${index + 1}`)].map((name) => [name, name === 'space' ? ' ' : name]));

/** `Ctrl+Shift+T` as the keys an event says; null when it is not one. */
export function parseKeys(text: string): Keys | null {
  const parts = text.split('+').map((part) => part.trim()).filter(Boolean);
  if (text.trim().endsWith('++')) parts.push('+');
  const keys: Keys = { mod: false, shift: false, alt: false, key: '' };
  for (const [index, part] of parts.entries()) {
    const name = part.toLowerCase();
    if (index < parts.length - 1) {
      if (name === 'ctrl' || name === 'cmd' || name === 'mod' || name === 'meta') keys.mod = true;
      else if (name === 'shift') keys.shift = true;
      else if (name === 'alt' || name === 'option') keys.alt = true;
      else return null;
    } else keys.key = NAMED.get(name) ?? (part.length === 1 ? name : '');
  }
  return keys.key ? keys : null;
}
const sameKeys = (a: Keys, b: Keys) => a.mod === b.mod && a.shift === b.shift && a.alt === b.alt && a.key === b.key;
/** Whether an event is these keys. `key`: the event's, as the editor reads it whatever the keyboard writes. */
export const pressed = (keys: Keys, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }, key: string) =>
  keys.mod === (event.ctrlKey || event.metaKey) && keys.shift === event.shiftKey && keys.alt === event.altKey && keys.key === key;

export type Shortcut = { keys: Keys; extension: EditorExtension; tool: ExtensionTool };
export interface ExtensionSetup { byType: ReadonlyMap<string, EditorExtension>; shortcuts: readonly Shortcut[] }
export const NO_EXTENSIONS: ExtensionSetup = { byType: new Map(), shortcuts: [] };

/**
 * What is wrong in the extensions an editor is given: a type given twice, or
 * that its host does not define; a tool's id given twice; keys that cannot be
 * read, are the editor's own, or another tool's. Nothing when all is right.
 */
export function checkExtensions(extensions: readonly EditorExtension[], host: EditorHost = {}): string[] {
  const problems: string[] = [];
  const types = new Set<string>();
  const taken: { keys: Keys; by: string }[] = OWN_KEYS.map(([text, name]) => ({ keys: parseKeys(text)!, by: `the editor's own ${name}` }));
  for (const extension of extensions) {
    const { type, tools = [] } = extension;
    if (types.has(type)) problems.push(`${type} is given twice`);
    types.add(type);
    if (!defined(host.extensions, type)) problems.push(`${type} has no definition in host.extensions`);
    const ids = new Set<string>();
    for (const tool of tools) {
      const name = `${type} ${tool.id}`;
      if (ids.has(tool.id)) problems.push(`the tool ${name} is given twice`);
      ids.add(tool.id);
      if (tool.shortcut === undefined) continue;
      const keys = parseKeys(tool.shortcut);
      if (!keys) { problems.push(`${tool.shortcut} of ${name} is not keys the editor reads`); continue; }
      if (!keys.mod && !keys.alt) { problems.push(`${tool.shortcut} of ${name} needs Ctrl or Alt: a plain key is for typing`); continue; }
      const other = taken.find((item) => sameKeys(item.keys, keys));
      if (other) problems.push(`${tool.shortcut} of ${name} is already ${other.by}`);
      else taken.push({ keys, by: `the keys of ${name}` });
    }
  }
  return problems;
}

/** The extensions, checked: throws an `ExtensionSetupError` saying all that is wrong. */
export function setUpExtensions(extensions: readonly EditorExtension[] | undefined, host: EditorHost): ExtensionSetup {
  if (!extensions?.length) return NO_EXTENSIONS;
  const problems = checkExtensions(extensions, host);
  if (problems.length) throw new ExtensionSetupError(problems);
  return {
    byType: new Map(extensions.map((extension) => [extension.type, extension])),
    shortcuts: extensions.flatMap((extension) => (extension.tools ?? []).flatMap((tool) => (tool.shortcut ? [{ keys: parseKeys(tool.shortcut)!, extension, tool }] : []))),
  };
}

/** A drawing that fails leaves the placeholder: the block is still kept as it is. */
class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const reading = () => false;
/** The host's drawing, called inside the guard so that what it throws is caught there. */
const Drawn = ({ draw, props }: { draw: NonNullable<EditorExtension['render']>; props: ExtensionViewProps }) => <>{draw(props)}</>;

/** A block of the host's: drawn by its extension, else as the words its definition gives, else as a placeholder. Its data is never lost. */
export const ExtensionView = memo(function ExtensionView({ block, host, setup, mode, language, words, selected = false, update = reading, shift }: {
  block: ExtensionBlock; host: EditorHost; setup: ExtensionSetup; mode: ExtensionViewProps['mode']; language: string;
  words: Pick<EditorMessages, 'unknownBlock'>; selected?: boolean; update?: ExtensionViewProps['update']; shift?: Shift;
}) {
  const style = shift?.push === undefined ? undefined : { marginTop: shift.push };
  const placeholder = <UnknownView id={block.id} type={block.type} messages={words} shift={shift} />;
  const known = defined(host.extensions, block.type);
  if (known?.version !== block.version) return placeholder;
  const view = setup.byType.get(block.type);
  if (view?.render) {
    return (
      <div className="ne-extension" data-block={block.id} data-type={block.type} style={style}>
        <Guard fallback={<span className="ne-unknown" role="note">{words.unknownBlock} <code dir="ltr">{block.type}</code></span>}>
          <Drawn draw={view.render} props={{ block, data: block.data, mode, selected, update, language }} />
        </Guard>
      </div>
    );
  }
  let text: string | undefined;
  // A host whose answer fails has no words for it.
  try { text = known.text?.(block.data); } catch { text = undefined; }
  if (!text) return placeholder;
  return <div className="ne-extension ne-extension-text" data-block={block.id} data-type={block.type} style={style}>{text}</div>;
});
