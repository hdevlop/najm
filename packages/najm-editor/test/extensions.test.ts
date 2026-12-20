import { describe, expect, it } from 'bun:test';
import { ExtensionSetupError, checkExtensions, parseKeys, pressed, setUpExtensions, type EditorExtension } from '../src/react/extensions';
import { host } from './letter';

const tool = (id: string, shortcut?: string) => ({ id, label: id, run: () => {}, ...(shortcut ? { shortcut } : {}) });
const total = (tools: EditorExtension['tools']): EditorExtension => ({ type: 'invoice.total', label: 'Total', tools });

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
