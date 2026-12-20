/** The editor's own words. A host gives its own for any of them (`messages`). */
export interface EditorMessages {
  /** Names the bar, for someone who does not see it. */
  toolbar: string;
  undo: string; redo: string;
  title: string; smaller: string; larger: string;
  bold: string; italic: string; underline: string;
  bullets: string; numbers: string;
  alignLeft: string; alignCenter: string; alignRight: string; justify: string;
  leftToRight: string; rightToLeft: string;
  /** Names a place to write. */
  text: string;
  /** Over a paragraph that begins a new page. */
  pageBreak: string;
  picture: string;
  /** In place of a block the host does not know. */
  unknownBlock: string;
  /** In place of a document that cannot be shown. */
  invalid: string;
}

export const MESSAGES: Readonly<Record<'en' | 'fr' | 'ar' | 'es', EditorMessages>> = {
  en: {
    toolbar: 'Formatting', undo: 'Undo', redo: 'Redo', title: 'Title', smaller: 'Smaller text', larger: 'Larger text', bold: 'Bold', italic: 'Italic', underline: 'Underline',
    bullets: 'Bulleted list', numbers: 'Numbered list', alignLeft: 'Align left', alignCenter: 'Center', alignRight: 'Align right', justify: 'Justify',
    leftToRight: 'Left to right', rightToLeft: 'Right to left', text: 'Document text', pageBreak: 'New page', picture: 'Picture',
    unknownBlock: 'This part cannot be shown here. It is kept as it is.', invalid: 'This document cannot be shown.',
  },
  fr: {
    toolbar: 'Mise en forme', undo: 'Annuler', redo: 'Rétablir', title: 'Titre', smaller: 'Texte plus petit', larger: 'Texte plus grand', bold: 'Gras', italic: 'Italique', underline: 'Souligné',
    bullets: 'Liste à puces', numbers: 'Liste numérotée', alignLeft: 'Aligner à gauche', alignCenter: 'Centrer', alignRight: 'Aligner à droite', justify: 'Justifier',
    leftToRight: 'De gauche à droite', rightToLeft: 'De droite à gauche', text: 'Texte du document', pageBreak: 'Nouvelle page', picture: 'Image',
    unknownBlock: 'Cette partie ne peut pas être affichée ici. Elle est conservée telle quelle.', invalid: 'Ce document ne peut pas être affiché.',
  },
  ar: {
    toolbar: 'التنسيق', undo: 'تراجع', redo: 'إعادة', title: 'عنوان', smaller: 'نص أصغر', larger: 'نص أكبر', bold: 'غامق', italic: 'مائل', underline: 'تسطير',
    bullets: 'قائمة نقطية', numbers: 'قائمة مرقمة', alignLeft: 'محاذاة إلى اليسار', alignCenter: 'توسيط', alignRight: 'محاذاة إلى اليمين', justify: 'ضبط',
    leftToRight: 'من اليسار إلى اليمين', rightToLeft: 'من اليمين إلى اليسار', text: 'نص المستند', pageBreak: 'صفحة جديدة', picture: 'صورة',
    unknownBlock: 'لا يمكن عرض هذا الجزء هنا. وهو محفوظ كما هو.', invalid: 'لا يمكن عرض هذا المستند.',
  },
  es: {
    toolbar: 'Formato', undo: 'Deshacer', redo: 'Rehacer', title: 'Título', smaller: 'Texto más pequeño', larger: 'Texto más grande', bold: 'Negrita', italic: 'Cursiva', underline: 'Subrayado',
    bullets: 'Lista con viñetas', numbers: 'Lista numerada', alignLeft: 'Alinear a la izquierda', alignCenter: 'Centrar', alignRight: 'Alinear a la derecha', justify: 'Justificar',
    leftToRight: 'De izquierda a derecha', rightToLeft: 'De derecha a izquierda', text: 'Texto del documento', pageBreak: 'Nueva página', picture: 'Imagen',
    unknownBlock: 'Esta parte no se puede mostrar aquí. Se conserva tal cual.', invalid: 'Este documento no se puede mostrar.',
  },
};

/** The language of a locale, without its region: `fr-MA` is `fr`. */
export const languageOf = (locale: string) => locale.toLowerCase().split('-')[0];
export const directionOf = (locale: string) => (['ar', 'fa', 'he', 'ps', 'ur'].includes(languageOf(locale)) ? 'rtl' : 'ltr');
export const messagesFor = (locale: string, own?: Partial<EditorMessages>): EditorMessages => ({ ...(MESSAGES[languageOf(locale) as keyof typeof MESSAGES] ?? MESSAGES.en), ...own });
