import { describe, expect, it } from 'bun:test';
import { ExtensionSetupError, checkExtensions, parseKeys, pressed, setUpExtensions, type EditorExtension } from '../src/react/extensions';
import { foldLastFirst, ownGroups } from '../src/react/Ribbon';
import type { ToolItem } from '../src/react/items';
import { host } from './letter';

const tool = (id: string, shortcut?: string) => ({ id, label: id, run: () => {}, ...(shortcut ? { shortcut } : {}) });
const total = (tools: EditorExtension['tools']): EditorExtension => ({ type: 'invoice.total', label: 'Total', tools });

describe('the groups of a host’s tools', () => {
  const item = (label: string): ToolItem => ({ kind: 'button', label, run: () => {} });
  const names = (groups: ReturnType<typeof ownGroups>) => groups.map(({ label, rows }) => [label, ...rows.map((row) => row.map((each) => each && each.label).join())]);

  it('are in the order first named, down each column; tools that name none are the extension’s', () => {
    expect(names(ownGroups('own', 'Total', ['a', 'b', 'c'].map((label) => ({ item: item(label) }))))).toEqual([['Total', 'a,b', 'c']]);
    const groups = ownGroups('own', 'Total', [{ group: 'Add', item: item('a') }, { item: item('b') }, { group: 'Add', item: item('c') }, { group: 'Add', item: item('d') }]);
    expect(names(groups)).toEqual([['Add', 'a,d', 'c'], ['Total', 'b', '']]);
    expect(new Set(groups.map(({ key }) => key)).size).toBe(2);
    expect(ownGroups('own', 'Total', [])).toEqual([]);
  });

  it('are put away from the last, never the first or one of a single tool', () => {
    const of = (name: string, count: number) => Array.from({ length: count }, (_, index) => ({ group: name, item: item(`${name}${index}`) }));
    expect(foldLastFirst(ownGroups('own', 'Total', [...of('one', 3), ...of('two', 2), ...of('three', 1), ...of('four', 2)])).map(({ fold }) => fold)).toEqual([undefined, 2, undefined, 1]);
  });
});

describe('the extensions an editor is given', () => {
  it('reads keys as an event says them', () => {
    expect(parseKeys('Ctrl+Shift+T')).toEqual({ mod: true, shift: true, alt: false, key: 't' });
    expect(parseKeys('alt + shift + i')).toEqual({ mod: false, shift: true, alt: true, key: 'i' });
    expect(parseKeys('Ctrl++')).toEqual({ mod: true, shift: false, alt: false, key: '+' });
    expect(parseKeys('Ctrl+Space')?.key).toBe(' ');
    for (const wrong of ['', 'Ctrl+', 'Ctrl+Shift', 'Ctrl+AB', 'Hyper+T', 'Ctrl+T+U']) expect(parseKeys(wrong)).toBeNull();
    const keys = parseKeys('Ctrl+Alt+T')!;
    expect(pressed(keys, { ctrlKey: true, metaKey: false, shiftKey: false, altKey: true }, 't')).toBe(true);
    expect(pressed(keys, { ctrlKey: false, metaKey: true, shiftKey: false, altKey: true }, 't')).toBe(true);
    expect(pressed(keys, { ctrlKey: true, metaKey: false, shiftKey: true, altKey: true }, 't')).toBe(false);
  });

  it('says each mistake once, before anything is drawn', () => {
    expect(checkExtensions([total([tool('add', 'Ctrl+Alt+T'), tool('remove')])], host)).toEqual([]);
    expect(checkExtensions([total([]), total([])], host)).toEqual(['invoice.total is given twice']);
    expect(checkExtensions([{ type: 'invoice.other', label: 'Other' }], host)).toEqual(['invoice.other has no definition in host.extensions']);
    expect(checkExtensions([total([tool('add'), tool('add')])], host)).toEqual(['the tool invoice.total add is given twice']);
    expect(checkExtensions([total([tool('add', 'Ctrl+B'), tool('find', 'ctrl+f'), tool('fold', 'Ctrl+F1')])], host)).toEqual([
      "Ctrl+B of invoice.total add is already the editor's own Bold",
      "ctrl+f of invoice.total find is already the editor's own Find",
      "Ctrl+F1 of invoice.total fold is already the editor's own Fold the ribbon",
    ]);
    expect(checkExtensions([total([tool('add', 'Shift+T'), tool('other', 'Ctrl+Hyper'), tool('one', 'Alt+Shift+T'), tool('two', 'Shift+Alt+T')])], host)).toEqual([
      'Shift+T of invoice.total add needs Ctrl or Alt: a plain key is for typing',
      'Ctrl+Hyper of invoice.total other is not keys the editor reads',
      'Shift+Alt+T of invoice.total two is already the keys of invoice.total one',
    ]);
    expect(() => setUpExtensions([total([]), total([])], host)).toThrow(ExtensionSetupError);
    expect(() => setUpExtensions([total([])], {})).toThrow('najm-editor cannot use the extensions given: invoice.total has no definition in host.extensions');
    const setup = setUpExtensions([total([tool('add', 'Ctrl+Alt+T')])], host);
    expect(setup.shortcuts.map((item) => item.tool.id)).toEqual(['add']);
    expect(setUpExtensions(undefined, {}).byType.size).toBe(0);
  });
});
