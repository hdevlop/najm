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
  indent: string; outdent: string;
  /** The room between lines, and its four choices: none said, narrow, normal and wide. */
  spacing: string; spacingAuto: string; compact: string; normal: string; airy: string;
  selectMore: string;
  /** Before what is selected over several blocks: « Selected: Paragraphs 2, Tables 1 ». */
  selected: string; paragraphs: string; tables: string; pictures: string; others: string;
  find: string; next: string; previous: string; notFound: string; matchCase: string; wholeWord: string;
  replaceWith: string; replace: string; replaceAll: string;
  /** Before how many were replaced, and how many had no room for the new words. */
  replaced: string; noRoom: string;
  close: string; cancel: string;
  /** Asked before a paste that loses something, and what it loses. */
  pasteTitle: string; pasteAnyway: string; pasteTable: string; pasteObjects: string; pasteSimplified: string; pasteTextOnly: string;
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
    leftToRight: 'Left to right', rightToLeft: 'Right to left',
    indent: 'Increase indent', outdent: 'Decrease indent', spacing: 'Line spacing', spacingAuto: 'Automatic', compact: 'Narrow', normal: 'Normal', airy: 'Wide',
    selectMore: 'Select more', selected: 'Selected:', paragraphs: 'Paragraphs', tables: 'Tables', pictures: 'Pictures', others: 'Other blocks',
    find: 'Find', next: 'Next', previous: 'Previous', notFound: 'Not found', matchCase: 'Match case', wholeWord: 'Whole words',
    replaceWith: 'Replace with', replace: 'Replace', replaceAll: 'Replace all', replaced: 'Replaced:', noRoom: 'No room:', close: 'Close', cancel: 'Cancel',
    pasteTitle: 'Some of this cannot be pasted as it was:', pasteAnyway: 'Paste anyway', pasteTable: 'A table comes as plain text.',
    pasteObjects: 'Pictures or objects that cannot be read are left out.', pasteSimplified: 'Part of the formatting is left out.', pasteTextOnly: 'Only the words come, without formatting.', text: 'Document text', pageBreak: 'New page', picture: 'Picture',
    unknownBlock: 'This part cannot be shown here. It is kept as it is.', invalid: 'This document cannot be shown.',
  },
  fr: {
    toolbar: 'Mise en forme', undo: 'Annuler', redo: 'Rétablir', title: 'Titre', smaller: 'Texte plus petit', larger: 'Texte plus grand', bold: 'Gras', italic: 'Italique', underline: 'Souligné',
    bullets: 'Liste à puces', numbers: 'Liste numérotée', alignLeft: 'Aligner à gauche', alignCenter: 'Centrer', alignRight: 'Aligner à droite', justify: 'Justifier',
    leftToRight: 'De gauche à droite', rightToLeft: 'De droite à gauche',
    indent: 'Augmenter le retrait', outdent: 'Diminuer le retrait', spacing: 'Interligne', spacingAuto: 'Automatique', compact: 'Serré', normal: 'Normal', airy: 'Large',
    selectMore: 'Étendre la sélection', selected: 'Sélection :', paragraphs: 'Paragraphes', tables: 'Tableaux', pictures: 'Images', others: 'Autres blocs',
    find: 'Rechercher', next: 'Suivant', previous: 'Précédent', notFound: 'Introuvable', matchCase: 'Respecter la casse', wholeWord: 'Mots entiers',
    replaceWith: 'Remplacer par', replace: 'Remplacer', replaceAll: 'Tout remplacer', replaced: 'Remplacés :', noRoom: 'Sans place :', close: 'Fermer', cancel: 'Annuler',
    pasteTitle: 'Une partie ne peut pas être collée telle quelle :', pasteAnyway: 'Coller quand même', pasteTable: 'Un tableau est collé comme du texte.',
    pasteObjects: 'Les images ou objets illisibles sont laissés de côté.', pasteSimplified: 'Une partie de la mise en forme est laissée de côté.', pasteTextOnly: 'Seuls les mots sont collés, sans mise en forme.', text: 'Texte du document', pageBreak: 'Nouvelle page', picture: 'Image',
    unknownBlock: 'Cette partie ne peut pas être affichée ici. Elle est conservée telle quelle.', invalid: 'Ce document ne peut pas être affiché.',
  },
  ar: {
    toolbar: 'التنسيق', undo: 'تراجع', redo: 'إعادة', title: 'عنوان', smaller: 'نص أصغر', larger: 'نص أكبر', bold: 'غامق', italic: 'مائل', underline: 'تسطير',
    bullets: 'قائمة نقطية', numbers: 'قائمة مرقمة', alignLeft: 'محاذاة إلى اليسار', alignCenter: 'توسيط', alignRight: 'محاذاة إلى اليمين', justify: 'ضبط',
    leftToRight: 'من اليسار إلى اليمين', rightToLeft: 'من اليمين إلى اليسار',
    indent: 'زيادة المسافة البادئة', outdent: 'إنقاص المسافة البادئة', spacing: 'تباعد الأسطر', spacingAuto: 'تلقائي', compact: 'ضيق', normal: 'عادي', airy: 'واسع',
    selectMore: 'توسيع التحديد', selected: 'المحدد:', paragraphs: 'الفقرات', tables: 'الجداول', pictures: 'الصور', others: 'كتل أخرى',
    find: 'بحث', next: 'التالي', previous: 'السابق', notFound: 'لا توجد نتائج', matchCase: 'مطابقة حالة الأحرف', wholeWord: 'كلمات كاملة',
    replaceWith: 'استبدال بـ', replace: 'استبدال', replaceAll: 'استبدال الكل', replaced: 'تم استبدال:', noRoom: 'لا متسع:', close: 'إغلاق', cancel: 'إلغاء',
    pasteTitle: 'لا يمكن لصق جزء من هذا كما كان:', pasteAnyway: 'لصق على أي حال', pasteTable: 'يُلصق جدول كنص.',
    pasteObjects: 'تُترك الصور أو الكائنات التي لا يمكن قراءتها.', pasteSimplified: 'يُترك جزء من التنسيق.', pasteTextOnly: 'تُلصق الكلمات وحدها دون تنسيق.', text: 'نص المستند', pageBreak: 'صفحة جديدة', picture: 'صورة',
    unknownBlock: 'لا يمكن عرض هذا الجزء هنا. وهو محفوظ كما هو.', invalid: 'لا يمكن عرض هذا المستند.',
  },
  es: {
    toolbar: 'Formato', undo: 'Deshacer', redo: 'Rehacer', title: 'Título', smaller: 'Texto más pequeño', larger: 'Texto más grande', bold: 'Negrita', italic: 'Cursiva', underline: 'Subrayado',
    bullets: 'Lista con viñetas', numbers: 'Lista numerada', alignLeft: 'Alinear a la izquierda', alignCenter: 'Centrar', alignRight: 'Alinear a la derecha', justify: 'Justificar',
    leftToRight: 'De izquierda a derecha', rightToLeft: 'De derecha a izquierda',
    indent: 'Aumentar sangría', outdent: 'Reducir sangría', spacing: 'Interlineado', spacingAuto: 'Automático', compact: 'Estrecho', normal: 'Normal', airy: 'Amplio',
    selectMore: 'Ampliar la selección', selected: 'Seleccionado:', paragraphs: 'Párrafos', tables: 'Tablas', pictures: 'Imágenes', others: 'Otros bloques',
    find: 'Buscar', next: 'Siguiente', previous: 'Anterior', notFound: 'Sin resultados', matchCase: 'Distinguir mayúsculas', wholeWord: 'Palabras completas',
    replaceWith: 'Reemplazar por', replace: 'Reemplazar', replaceAll: 'Reemplazar todo', replaced: 'Reemplazados:', noRoom: 'Sin espacio:', close: 'Cerrar', cancel: 'Cancelar',
    pasteTitle: 'Una parte no se puede pegar tal cual:', pasteAnyway: 'Pegar de todos modos', pasteTable: 'Una tabla se pega como texto.',
    pasteObjects: 'Las imágenes u objetos ilegibles se omiten.', pasteSimplified: 'Se omite parte del formato.', pasteTextOnly: 'Solo se pegan las palabras, sin formato.', text: 'Texto del documento', pageBreak: 'Nueva página', picture: 'Imagen',
    unknownBlock: 'Esta parte no se puede mostrar aquí. Se conserva tal cual.', invalid: 'Este documento no se puede mostrar.',
  },
};

/** The language of a locale, without its region: `fr-MA` is `fr`. */
export const languageOf = (locale: string) => locale.toLowerCase().split('-')[0];
export const directionOf = (locale: string) => (['ar', 'fa', 'he', 'ps', 'ur'].includes(languageOf(locale)) ? 'rtl' : 'ltr');
export const messagesFor = (locale: string, own?: Partial<EditorMessages>): EditorMessages => ({ ...(MESSAGES[languageOf(locale) as keyof typeof MESSAGES] ?? MESSAGES.en), ...own });
