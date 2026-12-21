'use client';

import { createDocument, openDocument, serializeDocument, type EditorDocument } from 'najm-editor';
import { NDocumentEditor, useAutosave, type FileMenu, type FontStacks, type NamedStyle, type NDocumentEditorHandle } from 'najm-editor/react';
import 'najm-editor/styles.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { sample } from './sample';
import { useWord, type WordWords } from './word';

/**
 * A writing screen, as a word processor's window: one line with back, File,
 * the tabs, the document's name, how it is saved and Print; two rows of tools;
 * the pages, which alone scroll; a status bar at the foot. What to look at:
 *
 * 1. **The first key.** Open the blank draft and type at once, without a click.
 * 2. **Tools in reach.** Scroll the sample to page two, fold the ribbon (Ctrl+F1
 *    or the arrow): the tabs stay, and the caret stays in sight.
 * 3. **Nothing written by itself.** Opening, focusing, folding, changing the
 *    theme, zoom or language save nothing and add no undo step.
 * 4. **Back where you were.** Click somewhere in the sample, open the blank
 *    draft, come back: the caret is where it was. So after reloading the page.
 * 5. **The File menu.** New, a Word file opened (looked at first, with what it
 *    loses, then put in its place or at the caret as one step to undo), saved
 *    now or again, a copy for Word, Print; the documents of this browser and a
 *    template. Nothing of a Word file leaves the browser.
 *
 * The documents are kept in this browser only (localStorage). Nothing of this
 * page is the editor's: the line of the tabs and the status bar are given to it.
 */
/** `blank` and `sample` from the first visit; others as they are made. */
type Id = string;
type Locale = 'fr' | 'ar' | 'en' | 'es';
/** A document as opened: `stamp` changes each time one is opened, even the same again. */
type Opened = { id: Id; document: EditorDocument; title: string; isNew: boolean; stamp: number; owed?: boolean };
let opening = 0;
type Theme = 'charcoal' | 'light';

const WORDS: Record<Locale, {
  back: string; file: string; name: string; print: string;
  saved: string; saving: string; dirty: string; failed: string; retry: string; theme: string; charcoal: string; light: string;
  zoom: string; fit: string; language: string; untitled: string; sampleTitle: string; subtitle: string; instruction: string;
  writing: string; preview: string; more: string;
  newDoc: string; openWord: string; saveNow: string; saveCopy: string; sampleTemplate: string; word: WordWords;
}> = {
  fr: {
    back: 'Retour', file: 'Fichier', name: 'Nom du document', print: 'Imprimer',
    saved: 'Enregistré', saving: 'Enregistrement…', dirty: 'Modifié', failed: 'Échec de l’enregistrement', retry: 'Réessayer', theme: 'Thème', charcoal: 'Sombre', light: 'Clair',
    zoom: 'Zoom', fit: 'Ajuster', language: 'Langue de l’interface', untitled: 'Sans titre', sampleTitle: 'Mathématiques · 6e A', subtitle: 'Sous-titre', instruction: 'Consigne',
    writing: 'Écriture', preview: 'Aperçu A4', more: 'Plus',
    newDoc: 'Nouveau document', openWord: 'Ouvrir un fichier Word…', saveNow: 'Enregistrer maintenant', saveCopy: 'Enregistrer une copie Word', sampleTemplate: 'Devoir bilingue (exemple)',
    word: { reading: 'Lecture du fichier Word…', writingWord: 'Écriture du fichier Word…', stop: 'Arrêter', openTitle: 'Ouvrir', replace: 'Remplacer le document', insertHere: 'Insérer au curseur', cancel: 'Annuler', nothingLost: 'Rien n’est perdu.', lost: 'Laissé de côté', toCheck: 'À vérifier', kept: 'Conservé autrement', replaced: 'Document remplacé. Ctrl+Z rétablit le précédent.', inserted: 'Inséré. Ctrl+Z l’enlève.', notTaken: 'Le document ne l’a pas accepté : cliquez où il doit aller.', incomplete: 'La copie Word sera sans :', pictures: 'image(s)', blocks: 'bloc(s)', saveWithout: 'Enregistrer sans eux', savedCopy: 'Copie Word enregistrée.', failed: { legacy: 'C’est un ancien fichier Word (.doc) : ouvrez-le dans Word et enregistrez-le en .docx.', encrypted: 'Ce fichier est protégé par un mot de passe.', notDocx: 'Ce fichier n’est pas un document Word (.docx).', damaged: 'Ce fichier est endommagé.', tooLarge: 'Ce fichier est trop volumineux.', empty: 'Ce fichier ne contient rien à ouvrir.', other: 'Ce fichier n’a pas pu être lu. Votre document n’a pas changé.' } },
  },
  ar: {
    back: 'رجوع', file: 'ملف', name: 'اسم المستند', print: 'طباعة',
    saved: 'تم الحفظ', saving: 'جارٍ الحفظ…', dirty: 'معدَّل', failed: 'تعذّر الحفظ', retry: 'إعادة المحاولة', theme: 'المظهر', charcoal: 'داكن', light: 'فاتح',
    zoom: 'التكبير', fit: 'ملاءمة', language: 'لغة الواجهة', untitled: 'بدون عنوان', sampleTitle: 'الرياضيات · السادس أ', subtitle: 'عنوان فرعي', instruction: 'تعليمة',
    writing: 'الكتابة', preview: 'معاينة A4', more: 'المزيد',
    newDoc: 'مستند جديد', openWord: 'فتح ملف Word…', saveNow: 'حفظ الآن', saveCopy: 'حفظ نسخة Word', sampleTemplate: 'فرض ثنائي اللغة (نموذج)',
    word: { reading: 'قراءة ملف Word…', writingWord: 'كتابة ملف Word…', stop: 'إيقاف', openTitle: 'فتح', replace: 'استبدال المستند', insertHere: 'إدراج عند المؤشر', cancel: 'إلغاء', nothingLost: 'لا يضيع شيء.', lost: 'متروك', toCheck: 'للتحقق', kept: 'محفوظ بطريقة أخرى', replaced: 'تم استبدال المستند. Ctrl+Z يعيد السابق.', inserted: 'تم الإدراج. Ctrl+Z يزيله.', notTaken: 'لم يقبله المستند: انقر حيث يجب أن يوضع.', incomplete: 'ستكون نسخة Word بدون:', pictures: 'صورة', blocks: 'كتلة', saveWithout: 'الحفظ بدونها', savedCopy: 'تم حفظ نسخة Word.', failed: { legacy: 'هذا ملف Word قديم (.doc): افتحه في Word واحفظه بصيغة .docx.', encrypted: 'هذا الملف محمي بكلمة مرور.', notDocx: 'هذا الملف ليس مستند Word (.docx).', damaged: 'هذا الملف تالف.', tooLarge: 'هذا الملف كبير جدا.', empty: 'لا يحتوي هذا الملف على شيء.', other: 'تعذّرت قراءة الملف. لم يتغيّر مستندك.' } },
  },
  en: {
    back: 'Back', file: 'File', name: 'Document name', print: 'Print',
    saved: 'Saved', saving: 'Saving…', dirty: 'Changed', failed: 'Could not save', retry: 'Try again', theme: 'Theme', charcoal: 'Dark', light: 'Light',
    zoom: 'Zoom', fit: 'Fit', language: 'Interface language', untitled: 'Untitled', sampleTitle: 'Mathematics · Year 6 A', subtitle: 'Subtitle', instruction: 'Instruction',
    writing: 'Writing', preview: 'A4 preview', more: 'More',
    newDoc: 'New document', openWord: 'Open a Word file…', saveNow: 'Save now', saveCopy: 'Save a Word copy', sampleTemplate: 'Bilingual test (sample)',
    word: { reading: 'Reading the Word file…', writingWord: 'Writing the Word file…', stop: 'Stop', openTitle: 'Open', replace: 'Replace the document', insertHere: 'Insert at the caret', cancel: 'Cancel', nothingLost: 'Nothing is lost.', lost: 'Left out', toCheck: 'To check', kept: 'Kept another way', replaced: 'Document replaced. Ctrl+Z brings back the previous one.', inserted: 'Inserted. Ctrl+Z takes it out.', notTaken: 'The document did not take it: click where it goes.', incomplete: 'The Word copy will be without:', pictures: 'picture(s)', blocks: 'block(s)', saveWithout: 'Save without them', savedCopy: 'Word copy saved.', failed: { legacy: 'This is an old Word file (.doc): open it in Word and save it as .docx.', encrypted: 'This file is protected by a password.', notDocx: 'This file is not a Word document (.docx).', damaged: 'This file is damaged.', tooLarge: 'This file is too large.', empty: 'This file holds nothing to open.', other: 'The file could not be read. Your document has not changed.' } },
  },
  es: {
    back: 'Volver', file: 'Archivo', name: 'Nombre del documento', print: 'Imprimir',
    saved: 'Guardado', saving: 'Guardando…', dirty: 'Modificado', failed: 'No se pudo guardar', retry: 'Reintentar', theme: 'Tema', charcoal: 'Oscuro', light: 'Claro',
    zoom: 'Zoom', fit: 'Ajustar', language: 'Idioma de la interfaz', untitled: 'Sin título', sampleTitle: 'Matemáticas · 6.º A', subtitle: 'Subtítulo', instruction: 'Consigna',
    writing: 'Escritura', preview: 'Vista A4', more: 'Más',
    newDoc: 'Documento nuevo', openWord: 'Abrir un archivo de Word…', saveNow: 'Guardar ahora', saveCopy: 'Guardar una copia de Word', sampleTemplate: 'Examen bilingüe (ejemplo)',
    word: { reading: 'Leyendo el archivo de Word…', writingWord: 'Escribiendo el archivo de Word…', stop: 'Detener', openTitle: 'Abrir', replace: 'Reemplazar el documento', insertHere: 'Insertar en el cursor', cancel: 'Cancelar', nothingLost: 'No se pierde nada.', lost: 'Omitido', toCheck: 'Para revisar', kept: 'Conservado de otra forma', replaced: 'Documento reemplazado. Ctrl+Z recupera el anterior.', inserted: 'Insertado. Ctrl+Z lo quita.', notTaken: 'El documento no lo aceptó: haga clic donde debe ir.', incomplete: 'La copia de Word quedará sin:', pictures: 'imagen(es)', blocks: 'bloque(s)', saveWithout: 'Guardar sin ellos', savedCopy: 'Copia de Word guardada.', failed: { legacy: 'Es un archivo de Word antiguo (.doc): ábralo en Word y guárdelo como .docx.', encrypted: 'Este archivo está protegido con contraseña.', notDocx: 'Este archivo no es un documento de Word (.docx).', damaged: 'Este archivo está dañado.', tooLarge: 'Este archivo es demasiado grande.', empty: 'Este archivo no contiene nada que abrir.', other: 'No se pudo leer el archivo. Su documento no ha cambiado.' } },
  },
};

/** Narrower than a phone held upright turned sideways: the editor puts its tools at the foot. */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 599px)');
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

/** The tools' colours only: the sheet stays white with black words, as on paper. */
const THEMES: Record<Theme, CSSProperties> = {
  charcoal: {
    colorScheme: 'dark', '--ne-surface': '#262626', '--ne-text': '#f4f4f5', '--ne-border': '#3f3f46', '--ne-desk': '#3a3a3d',
    '--ne-muted': '#a1a1aa', '--ne-field': '#1c1c1e', '--ne-accent': '#93c5fd',
  } as CSSProperties,
  light: {
    colorScheme: 'light', '--ne-surface': '#f8fafc', '--ne-text': '#1f2937', '--ne-border': '#d1d5db', '--ne-desk': '#e5e7eb',
    '--ne-muted': '#6b7280', '--ne-field': '#ffffff', '--ne-accent': '#2563eb',
  } as CSSProperties,
};
const ZOOMS = [undefined, 0.75, 1, 1.25] as const;
/** The fonts this page offers, each with what stands in for it where it is not installed. */
const FONTS: FontStacks = {
  'Times New Roman': '"Times New Roman", Tinos, "Liberation Serif", serif',
  Arial: 'Arial, Arimo, "Liberation Sans", sans-serif',
  Calibri: 'Calibri, Carlito, sans-serif',
  Cambria: 'Cambria, Caladea, serif',
  Georgia: 'Georgia, serif',
  'Comic Sans MS': '"Comic Sans MS", "Comic Neue", cursive',
  'Courier New': '"Courier New", Cousine, monospace',
  'Traditional Arabic': '"Traditional Arabic", "Noto Naskh Arabic", serif',
  'Simplified Arabic': '"Simplified Arabic", "Noto Sans Arabic", sans-serif',
};
/** Two styles of the page's own, after Normal and Title: as School adds « Sous-titre » and « Consigne ». */
const stylesOf = (words: (typeof WORDS)[Locale]): NamedStyle[] => [
  { key: 'subtitle', label: words.subtitle, preset: { style: { bold: true, pt: 13 } }, preview: { fontWeight: 700 } },
  { key: 'instruction', label: words.instruction, preset: { style: { italic: true } }, preview: { fontStyle: 'italic' } },
];

// ---- What this browser keeps -------------------------------------------------
const KEY = 'najm-write';
type Kept = { text: string; title: string };
const read = <T,>(name: string): T | null => {
  try { const text = localStorage.getItem(`${KEY}:${name}`); return text ? JSON.parse(text) as T : null; } catch { return null; }
};
/** A document and its name: throws when the browser does not keep it (full, refused), so that it is said and tried again. */
const store = (name: string, value: unknown) => { localStorage.setItem(`${KEY}:${name}`, JSON.stringify(value)); };
/** The page's own settings, the caret, the list of documents: lost, they cost nothing written. */
const write = (name: string, value: unknown) => { try { store(name, value); } catch { /* full or refused: the page goes on */ } };
const forget = (name: string) => { try { if (localStorage.getItem(`${KEY}:${name}`) !== null) localStorage.removeItem(`${KEY}:${name}`); } catch { /* refused */ } };

const blank = () => createDocument({ language: 'fr', blocks: [] });
const fresh = (id: Id): EditorDocument => (id === 'sample' ? sample() : blank());
/** A document of this browser: its id and name, newest first. */
type Recent = { id: Id; title: string; at: number };
const recentList = () => (read<Recent[]>('recent') ?? []).filter((each) => typeof each?.id === 'string');
const remember = (id: Id, title: string) => write('recent', [{ id, title, at: Date.now() }, ...recentList().filter((each) => each.id !== id)].slice(0, 8));
function load(id: Id, words: (typeof WORDS)[Locale], made?: EditorDocument): Opened {
  // What the page was left with, unsaved (see `leaving`): it is the document now, kept as such.
  const left = made ? null : read<Kept>(`unsaved:${id}`);
  let owed = false;
  if (left) {
    try { store(`doc:${id}`, left); forget(`unsaved:${id}`); } catch { owed = true; }
  }
  const kept = made ? null : left ?? read<Kept>(`doc:${id}`);
  const opened = kept && openDocument(kept.text);
  if (kept && opened && opened.status === 'ready') return { id, document: opened.document, title: kept.title, isNew: false, stamp: ++opening, owed };
  const title = id === 'sample' || made?.blocks.length ? words.sampleTitle : words.untitled;
  const document = made ?? fresh(id);
  // A template is kept as it is given, untouched: its id would reopen nothing otherwise. A blank page is not written.
  if (made?.blocks.length) {
    try { store(`doc:${id}`, { text: serializeDocument(document), title } satisfies Kept); } catch { owed = true; }
  }
  return { id, document, title, isNew: true, stamp: ++opening, owed };
}
const newId = () => `doc-${Date.now().toString(36)}`;

export default function WritePage() {
  const [locale, setLocale] = useState<Locale>('fr');
  const [theme, setTheme] = useState<Theme>('charcoal');
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(undefined);
  const [open, setOpen] = useState<Opened | null>(null);
  const words = WORDS[locale];

  // Read after the page is drawn: the server has no browser storage to read.
  useEffect(() => {
    const settings = read<{ id?: Id; locale?: Locale; theme?: Theme }>('settings') ?? {};
    if (settings.locale && settings.locale in WORDS) setLocale(settings.locale);
    if (settings.theme === 'light' || settings.theme === 'charcoal') setTheme(settings.theme);
    const id = typeof settings.id === 'string' && settings.id ? settings.id : 'blank';
    setOpen(load(id, WORDS[settings.locale && settings.locale in WORDS ? settings.locale : 'fr']));
  }, []);
  useEffect(() => { if (open) write('settings', { id: open.id, locale, theme }); }, [open, locale, theme]);

  if (!open) return <div className="fixed inset-0" style={{ background: THEMES[theme]['--ne-desk' as keyof CSSProperties] as string }} />;
  return (
    <Writing key="writing" open={open} setOpen={setOpen} locale={locale} setLocale={setLocale} theme={theme} setTheme={setTheme} zoom={zoom} setZoom={setZoom} />
  );
}

function Writing({ open, setOpen, locale, setLocale, theme, setTheme, zoom, setZoom }: {
  open: Opened;
  setOpen: (open: Opened) => void;
  locale: Locale; setLocale: (locale: Locale) => void; theme: Theme; setTheme: (theme: Theme) => void;
  zoom: (typeof ZOOMS)[number]; setZoom: (zoom: (typeof ZOOMS)[number]) => void;
}) {
  const words = WORDS[locale];
  const styles = useMemo(() => stylesOf(words), [words]);
  const editor = useRef<NDocumentEditorHandle>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { id, document: value } = open;
  const [title, setTitle] = useState(open.title);
  const [menu, setMenu] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // A phone: one column to write in, the A4 pages to look at, and the settings in the menu.
  const narrow = useNarrow();
  const [preview, setPreview] = useState(false);

  const titleRef = useRef(title);
  titleRef.current = title;
  const valueRef = useRef(value);
  valueRef.current = value;
  // One save owner: this hook, for this document's id. A refusal fails the save: said, and tried again.
  const { status, flush } = useAutosave(value, async (document) => {
    store(`doc:${id}`, { text: serializeDocument(document), title: titleRef.current } satisfies Kept);
    // Kept as it is shown: what was put aside on leaving is behind it.
    if (document === valueRef.current) forget(`unsaved:${id}`);
  }, { key: id, delay: 600 });
  /** The document's record is not as shown: its name, or a template's first copy, was refused. */
  const [owed, setOwed] = useState(Boolean(open.owed));
  const owedRef = useRef(owed);
  owedRef.current = owed;
  const statusRef = useRef(status);
  statusRef.current = status;
  /** Everything of this document kept: its words, then its record if that is owed. False when the browser refused. */
  const keep = useCallback(async () => {
    if (!(await flush())) return false;
    if (!owedRef.current) return true;
    try {
      store(`doc:${id}`, { text: serializeDocument(valueRef.current), title: titleRef.current } satisfies Kept);
      forget(`unsaved:${id}`);
    } catch { return false; }
    owedRef.current = false;
    setOwed(false);
    return true;
  }, [flush, id]);
  /** Said, with Retry: the words, or the record of the document, not kept. */
  const failed = status === 'failed' || (owed && status !== 'saving');

  // The name is not the document: changing it is kept at once and is no step to undo.
  const rename = (next: string) => {
    setTitle(next);
    titleRef.current = next;
    remember(id, next);
    const kept = read<Kept>(`doc:${id}`);
    try { store(`doc:${id}`, { text: kept?.text ?? serializeDocument(value), title: next } satisfies Kept); } catch { owedRef.current = true; setOwed(true); }
  };

  // Leaving with something unsaved (a reload, a tab closed, a phone putting the page away): what is
  // shown is put aside at once, by its own key so that no save on its way writes over it, and is the
  // document when it is opened again. Nothing is written for a document as it was saved.
  useEffect(() => {
    const leaving = () => {
      if (statusRef.current === 'saved' && !owedRef.current) { forget(`unsaved:${id}`); return; }
      write(`unsaved:${id}`, { text: serializeDocument(valueRef.current), title: titleRef.current } satisfies Kept);
    };
    const hidden = () => { if (document.visibilityState === 'hidden') leaving(); };
    window.addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', leaving); document.removeEventListener('visibilitychange', hidden); };
  }, [id]);

  // Where the caret was in each document, to put it back on reopening.
  const keepCaret = useCallback(() => {
    const selection = editor.current?.getState().selection;
    if (selection) write(`caret:${id}`, selection);
  }, [id]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(keepCaret, 300); };
    document.addEventListener('selectionchange', later);
    window.addEventListener('pagehide', keepCaret);
    return () => { clearTimeout(timer); document.removeEventListener('selectionchange', later); window.removeEventListener('pagehide', keepCaret); };
  }, [keepCaret]);

  // The first key goes to the page: on a desktop, once the editor is drawn, unless
  // the reader has gone somewhere already or a dialog is open. A phone waits for a tap.
  useEffect(() => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    const frameId = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !frame.current?.contains(active)) return;
      if (frame.current?.querySelector('dialog[open]')) return;
      const caret = open.isNew ? null : read<Parameters<NDocumentEditorHandle['focus']>[0]>(`caret:${id}`);
      editor.current?.focus(caret ?? undefined);
    });
    return () => cancelAnimationFrame(frameId);
    // Once each time a document is opened: not again as it is written in.
  }, [open.stamp]);

  /** Another document: one of this browser, or a new one, blank or from a template. */
  async function switchTo(next: Id, made?: EditorDocument) {
    setMenu(false);
    keepCaret();
    // What was written is kept before another document is shown: refused, this one stays, with Retry.
    if (!(await keep())) return;
    const loaded = load(next, words, made);
    remember(loaded.id, loaded.title);
    setTitle(loaded.title);
    owedRef.current = Boolean(loaded.owed);
    setOwed(Boolean(loaded.owed));
    setOpen(loaded);
  }
  useEffect(() => { remember(id, titleRef.current); }, [id]);

  const wordFiles = useWord({ editor, value, title, words: words.word, opened: open.stamp });
  const recent = recentList().filter((each) => each.id !== id).slice(0, 5);
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const file: FileMenu = {
    label: words.file,
    actions: [
      { key: 'new', label: words.newDoc, run: () => void switchTo(newId(), blank()) },
      { key: 'open', label: words.openWord, run: wordFiles.open, enabled: !wordFiles.busy },
      failed
        ? { key: 'save', label: words.retry, detail: words.failed, run: () => void keep() }
        : { key: 'save', label: words.saveNow, run: () => void keep(), enabled: status === 'dirty', keys: 'Ctrl+S' },
      { key: 'copy', label: words.saveCopy, run: wordFiles.saveCopy, enabled: !wordFiles.busy },
    ],
    recent: recent.map((each) => ({ key: each.id, label: each.title || words.untitled, detail: when.format(each.at), run: () => void switchTo(each.id) })),
    templates: [{ key: 'sample', label: words.sampleTemplate, run: () => void switchTo(newId(), sample()) }],
  };
  // Ctrl+S: saved now, not the browser's own « save the page ».
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') { event.preventDefault(); void keep(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keep]);

  // The File menu closes on Escape, on a press elsewhere, or once used.
  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node && menuButton.current?.parentElement?.contains(event.target))) setMenu(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [menu]);
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]'));
    const at = items.indexOf(event.target as HTMLElement);
    if (event.key === 'Escape') { event.preventDefault(); setMenu(false); menuButton.current?.focus(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };
  useEffect(() => { if (menu) menuButton.current?.parentElement?.querySelector<HTMLElement>('[role=menuitem]')?.focus(); }, [menu]);

  const saying = status === 'saving' ? words.saving : failed ? words.failed : status === 'dirty' ? words.dirty : words.saved;
  const control = 'h-7 rounded border border-[color:var(--ne-border)] bg-[color:var(--ne-field)] px-1 text-xs';

  const settings = (
    <>
      <label className="flex items-center gap-1">
        <span>{words.theme}</span>
        <select className={control} value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
          <option value="charcoal">{words.charcoal}</option>
          <option value="light">{words.light}</option>
        </select>
      </label>
      <label className="flex items-center gap-1">
        <span className="sr-only">{words.language}</span>
        <select className={control} aria-label={words.language} value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
          <option value="fr">Français</option>
          <option value="ar">العربية</option>
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </label>
    </>
  );
  const fileMenu = (
    <span className="relative h-full">
      <button ref={menuButton} type="button" aria-haspopup="menu" aria-expanded={menu} aria-label={narrow ? words.more : undefined} title={narrow ? words.more : undefined}
        onClick={() => setMenu(!menu)} style={{ height: '100%' }}>{narrow ? <span aria-hidden="true" className="text-lg leading-none">⋯</span> : words.file}</button>
      {menu && (
        <div role="menu" aria-label={narrow ? words.more : words.file} onKeyDown={onMenuKey}
          className={`absolute top-full z-10 mt-1 flex min-w-56 flex-col rounded-md border border-[color:var(--ne-border)] bg-[color:var(--ne-surface)] p-1 shadow-lg ${narrow ? '[inset-inline-end:0]' : '[inset-inline-start:0]'}`}>
          <div className="flex flex-col gap-2 px-3 py-1 text-xs">{settings}</div>
        </div>
      )}
    </span>
  );
  const mode = (on: boolean, label: string) => (
    <button type="button" aria-pressed={on === preview} onMouseDown={(event) => event.preventDefault()} onClick={() => setPreview(on)}
      className={`!h-8 rounded-md !px-3 text-sm ${on === preview ? 'bg-[color:color-mix(in_srgb,var(--ne-accent)_16%,transparent)] font-semibold' : ''}`}>{label}</button>
  );

  return (
    <div ref={frame} className="fixed inset-0" style={THEMES[theme]}>
      <NDocumentEditor
        ref={editor}
        value={value}
        documentId={`${id}:${open.stamp}`}
        onChange={(document) => setOpen({ ...open, document })}
        locale={locale}
        layout="fill"
        view={narrow ? (preview ? 'pages' : 'flow') : 'auto'}
        zoom={narrow ? undefined : zoom}
        title={title}
        fonts={FONTS}
        styles={styles}
        ribbon={{
          start: (
            <>
              <Link href="/editor" className="grid h-full place-items-center px-2 text-lg leading-none" aria-label={words.back} title={words.back}>
                <span aria-hidden="true">{locale === 'ar' ? '→' : '←'}</span>
              </Link>
            </>
          ),
          title: (
            <input aria-label={words.name} value={title} onChange={(event) => rename(event.target.value)} spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); editor.current?.focus(); }
              }}
              className={`w-full max-w-80 truncate rounded border border-transparent bg-transparent px-2 py-0.5 text-sm font-semibold text-inherit hover:border-[color:var(--ne-border)] focus:border-[color:var(--ne-accent)] focus:outline-none ${narrow ? 'text-start' : 'text-center'}`} />
          ),
          end: (
            <>
              <span role="status" className="px-2 text-xs opacity-80">{saying}</span>
              {failed && <button type="button" onClick={() => void keep()}>{words.retry}</button>}
              {!narrow && <button type="button" aria-label={words.print} title={words.print} onClick={() => void editor.current?.print()}>{words.print}</button>}
              {narrow && fileMenu}
            </>
          ),
          file,
          ...(narrow ? { below: <div role="group" aria-label={words.preview} className="flex gap-1">{mode(false, words.writing)}{mode(true, words.preview)}</div> } : {}),
        }}
        status={narrow ? false : {
          end: (
            <>
              <label className="flex items-center gap-1">
                <span>{words.zoom}</span>
                <select className={control} value={String(zoom ?? 'fit')} onChange={(event) => setZoom(event.target.value === 'fit' ? undefined : Number(event.target.value) as (typeof ZOOMS)[number])}>
                  {ZOOMS.map((each) => <option key={String(each ?? 'fit')} value={String(each ?? 'fit')}>{each === undefined ? words.fit : `${Math.round(each * 100)} %`}</option>)}
                </select>
              </label>
              {settings}
            </>
          ),
        }}
      />
      {wordFiles.ui}
    </div>
  );
}
