// The root and Word imports, as a script sees them: no DOM, no React types.
import { checkDocument, openDocument, type EditorDocument, type EditorHost, type ExtensionDefinition } from 'najm-editor';
import { exportDocx, importDocx, type DocxExtensions, type DocxNotice } from 'najm-editor/docx';

const total: ExtensionDefinition = { version: 1, check: (data) => (typeof data === 'number' ? [] : [{ message: 'a number' }]), text: (data) => `Total: ${String(data)}` };
const host: EditorHost = { extensions: { 'shop.total': total } };
const word: DocxExtensions = { 'shop.total': { keep: true } };

export async function convert(json: string): Promise<{ document: EditorDocument; notices: DocxNotice[] }> {
  const opened = openDocument(json, host);
  if (opened.status !== 'ready') throw new Error(opened.status);
  const problems = checkDocument(opened.document, host);
  if (problems.length) throw new Error(problems[0].message);
  const { bytes } = await exportDocx(opened.document, { host, extensions: word });
  return importDocx(bytes, { host, extensions: word });
}
// @ts-expect-error No browser here.
document.title;
