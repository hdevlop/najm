import { languageOf } from '../document/direction';

/** The editor's own words. A host gives its own for any of them (`messages`). */
export interface EditorMessages {
  /** Names the bar, for someone who does not see it. */
  toolbar: string;
  undo: string; redo: string;
  title: string; smaller: string; larger: string;
  bold: string; italic: string; underline: string; strike: string; subscript: string; superscript: string;
  bullets: string; numbers: string;
  alignLeft: string; alignCenter: string; alignRight: string; justify: string;
  leftToRight: string; rightToLeft: string;
  indent: string; outdent: string;
  /** The markers of a paragraph's indents on the ruler, as Word names them: its first line, hanging, left and right. */
  indentFirstLine: string; indentHanging: string; indentLeft: string; indentRight: string;
  /** The selector where the rulers meet, the kinds of tab stop it goes through, and what is said of one dragged off the ruler. */
  tabSelector: string; tabLeft: string; tabCenter: string; tabRight: string; tabDecimal: string; tabBar: string; tabRemove: string;
  /** The Tab key, in the list of keys. */
  tabInsert: string;
  /** The room between lines, and its four choices: none said, narrow, normal and wide. */
  spacing: string; spacingAuto: string; compact: string; normal: string; airy: string;
  spacingOptions: string; paragraphSpacing: string; spaceBefore: string; spaceAfter: string; lineMultiple: string; lineExactly: string; lineAt: string; keepNext: string; between: string;
  /** The paragraph dialog: the button that opens it, its indents (the first line's or the hanging one, and by how much), and its preview, with words for an empty paragraph. */
  paragraphOptions: string; indents: string; indentSpecial: string; indentNone: string; indentBy: string; paragraphPreview: string; sampleText: string;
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
  insertTable: string; insertPicture: string; rows: string; columns: string; insert: string;
  table: string; cells: string;
  /** Names a cell: `{row}` and `{column}` are its numbers. */
  cell: string;
  rowAbove: string; rowBelow: string; columnBefore: string; columnAfter: string; deleteRow: string; deleteColumn: string;
  deleteTable: string; merge: string; split: string; header: string; narrower: string; wider: string;
  evenColumns: string; shorter: string; taller: string; autoHeight: string; borders: string; bordersAll: string;
  bordersOutside: string; bordersRows: string; bordersNone: string; shading: string; shadingOptions: string; frame: string; pictureSmaller: string; pictureLarger: string;
  pictureLeft: string; pictureCenter: string; pictureRight: string; pictureWrap: string; pictureFoot: string; pictureOver: string; pictureBorder: string; pictureBelow: string; crop: string;
  cropHint: string; cropWhole: string; cropApply: string; cropThin: string; cropLeft: string; cropTop: string;
  cropRight: string; cropBottom: string; deletePicture: string; pictureMissing: string; moveUp: string; moveDown: string;
  pageSetup: string; print: string; paperSize: string; orientation: string; portrait: string; landscape: string;
  margins: string; marginTop: string; marginRight: string; marginBottom: string; marginLeft: string; pageHeader: string; pageFooter: string;
  pageNumbers: string; numbersAuto: string; numbersTotal: string; numbersOnly: string; numbersNone: string; pageNoRoom: string; apply: string;
  /** Something does not fit one page; `{page}` is the number of the page it is on, here and in what is said before printing. */
  tooTall: string; show: string;
  printTitle: string; printAnyway: string; printTooTall: string; printMissing: string; printUnknown: string;
  /** The colours of cells, in the order of `SHADES`, none first, between bars. */
  shades: string;
  /** The ribbon, its tabs, the names of its groups, and its fold. */
  ribbon: string; home: string; layout: string; history: string; font: string; paragraph: string; editing: string; page: string;
  /** The status bar, and where it says which page is in sight: « Page {page} of {pages} ». */
  status: string; pageOf: string;
  /** The Home tab: the clipboard, the font, styles, and what is said of a font or a size. */
  clipboard: string; paste: string; pasteOptions: string; pasteKeep: string; pasteText: string; pasteDenied: string;
  cut: string; copy: string; painter: string; painterHint: string;
  fontName: string; fontSize: string; clearFormat: string; highlight: string; highlightOptions: string; noHighlight: string;
  textColor: string; textColorOptions: string; automatic: string;
  /** The colours of words, in the order of `TEXT_COLORS`, and Word's highlights, in the order of `HIGHLIGHTS`, between bars. */
  colors: string; highlights: string;
  styles: string; normalStyle: string; fromDocument: string; missingFont: string; mixedFonts: string; mixedSizes: string;
  needsText: string; noIndent: string;
  /** On a phone: the button for the rest of the tools, and the sheet's sections. */
  more: string; alignment: string; lists: string; textSection: string; paragraphSection: string; pageSection: string;
  /** What a section of the sheet changes, said before it is changed. */
  selectedText: string; atCaret: string; thisParagraph: string; selectedParagraphs: string; wholeDocument: string;
  /** Writing on a phone, as one column, and the A4 pages: for the host's switch between them. */
  writing: string; preview: string;
  fold: string; unfold: string; rowsColumns: string; size: string; look: string; arrange: string; position: string; remove: string;
  /** The paste that takes the font, size and colour of where it goes. */
  pasteMerge: string;
  /** A table's size on the grid, `{columns}` × `{rows}`, and the dialog for another. */
  tableSize: string; insertTableMore: string;
  /** The Review tab: its groups, the keys listed, and what some keys do. */
  /** The Insert tab's name, where it is not the verb: « Insertion » in French. */
  insertTab: string;
  review: string; checks: string; help: string; keyboardHelp: string; selectAll: string; toTools: string; backToText: string;
  /** The File menu, and its sections the host fills. */
  file: string; recent: string; templates: string;
  /** The View tab: how the document is seen, how large, the ruler, the focus mode and the navigation pane. */
  view: string; views: string; pagesView: string; flowView: string; zoom: string; zoomIn: string; zoomOut: string; zoomActual: string;
  pageWidth: string; onePage: string; zoomReset: string; showGroup: string; formattingMarks: string; ruler: string; focusMode: string; leaveFocus: string;
  /** Said of the ruler: `{width}`, `{start}` and `{end}` in millimetres. */
  rulerSaid: string;
  rulerHighSaid: string;
  navigation: string; headings: string; results: string; moreResults: string; searchDocument: string; noHeadings: string;
  /** The Layout tab's menus: margins named as Word names them, with their sizes; other sizes in the dialog. */
  marginsMenu: string; marginsNormal: string; marginsNarrow: string; marginsModerate: string; marginsWide: string; marginsCustom: string;
  /** `{n}` mm on every side, or each side in turn: `{top}`, `{bottom}`, `{left}`, `{right}`. */
  allSides: string; sides: string;
  sizeMore: string; headerFooter: string; headerFooterGroup: string;
  /** Before printing: what is seen, and how many pages. */
  printPreview: string; pageCount: string; pageCountOne: string;
}

export const MESSAGES: Readonly<Record<'en' | 'fr' | 'ar' | 'es', EditorMessages>> = {
  en: {
    clipboard: 'Clipboard', paste: 'Paste', pasteOptions: 'Paste options', pasteKeep: 'Keep the formatting', pasteText: 'Keep the text only', pasteDenied: 'This browser does not let the page read the clipboard: press Ctrl+V.', cut: 'Cut', copy: 'Copy', painter: 'Format painter', painterHint: 'Click once to paint one selection, twice to keep painting; Escape stops.', fontName: 'Font', fontSize: 'Font size', clearFormat: 'Clear formatting', highlight: 'Highlight', highlightOptions: 'Highlight colours', noHighlight: 'No colour', textColor: 'Font colour', textColorOptions: 'Font colours', automatic: 'Automatic', colors: 'Dark red|Red|Orange|Yellow|Light green|Green|Light blue|Blue|Dark blue|Purple|Grey|Black', highlights: 'Yellow|Bright green|Turquoise|Pink|Light grey|Red|Blue|Dark yellow|Green|Teal|Violet|Dark red|Dark blue|Dark grey|Black', styles: 'Styles', normalStyle: 'Normal', fromDocument: 'From the document', missingFont: 'Not offered here: drawn in the document’s font', mixedFonts: 'Several fonts', mixedSizes: 'Several sizes', needsText: 'Put the caret in some text first', noIndent: 'Not indented', toolbar: 'Formatting', undo: 'Undo', redo: 'Redo', title: 'Title', smaller: 'Smaller text', larger: 'Larger text', bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', subscript: 'Subscript', superscript: 'Superscript',
    bullets: 'Bulleted list', numbers: 'Numbered list', alignLeft: 'Align left', alignCenter: 'Center', alignRight: 'Align right', justify: 'Justify',
    leftToRight: 'Left to right', rightToLeft: 'Right to left',
    indent: 'Increase indent', indentFirstLine: 'First line indent', indentHanging: 'Hanging indent', indentLeft: 'Left indent', indentRight: 'Right indent', tabSelector: 'Tab type', tabLeft: 'Left tab', tabCenter: 'Center tab', tabRight: 'Right tab', tabDecimal: 'Decimal tab', tabBar: 'Bar tab', tabRemove: 'Remove the tab', tabInsert: 'Tab (Shift+Tab leaves the text)', outdent: 'Decrease indent', spacing: 'Line spacing', spacingAuto: 'Automatic', spacingOptions: 'Line spacing options…', paragraphSpacing: 'Paragraph spacing', paragraphOptions: 'Paragraph options…', indents: 'Indents', indentSpecial: 'Special', indentNone: '(none)', indentBy: 'By', paragraphPreview: 'Preview', sampleText: 'Sample text, to show how the paragraph is laid out on the page.', spaceBefore: 'Before', spaceAfter: 'After', lineMultiple: 'Multiple', lineExactly: 'Exactly', lineAt: 'At', keepNext: 'Keep with next', between: 'From {min} to {max}', compact: 'Narrow', normal: 'Normal', airy: 'Wide',
    selectMore: 'Select more', selected: 'Selected:', paragraphs: 'Paragraphs', tables: 'Tables', pictures: 'Pictures', others: 'Other blocks',
    find: 'Find', next: 'Next', previous: 'Previous', notFound: 'Not found', matchCase: 'Match case', wholeWord: 'Whole words',
    replaceWith: 'Replace with', replace: 'Replace', replaceAll: 'Replace all', replaced: 'Replaced:', noRoom: 'No room:', close: 'Close', cancel: 'Cancel',
    pasteTitle: 'Some of this cannot be pasted as it was:', pasteAnyway: 'Paste anyway', pasteTable: 'A table comes as plain text.',
    pasteObjects: 'Pictures or objects that cannot be read are left out.', pasteSimplified: 'Part of the formatting is left out.', pasteTextOnly: 'Only the words come, without formatting.', text: 'Document text', pageBreak: 'New page', picture: 'Picture',
    unknownBlock: 'This part cannot be shown here. It is kept as it is.', invalid: 'This document cannot be shown.',
    insertTable: 'Insert a table', insertPicture: 'Insert a picture', rows: 'Rows', columns: 'Columns', insert: 'Insert', table: 'Table', cells: 'Cells',
    cell: 'Row {row}, column {column}', rowAbove: 'Add a row above', rowBelow: 'Add a row below', columnBefore: 'Add a column before', columnAfter: 'Add a column after', deleteRow: 'Delete row', deleteColumn: 'Delete column',
    deleteTable: 'Delete table', merge: 'Merge cells', split: 'Split cell', header: 'Header row', narrower: 'Narrower column', wider: 'Wider column', evenColumns: 'Even columns',
    shorter: 'Shorter row', taller: 'Taller row', autoHeight: 'Automatic height', borders: 'Borders', bordersAll: 'All borders', bordersOutside: 'Outside only', bordersRows: 'Horizontal lines',
    bordersNone: 'No borders', shading: 'Shading', shadingOptions: 'Shading colours', frame: 'Box', shades: 'No shading|Light grey|Grey|Light yellow|Yellow|Light blue|Light green|Light red|Light purple', pictureSmaller: 'Smaller picture', pictureLarger: 'Larger picture', pictureLeft: 'Picture on the left', pictureCenter: 'Picture in the middle',
    pictureRight: 'Picture on the right', pictureWrap: 'Text beside the picture', pictureFoot: 'At the foot of the page', pictureOver: 'Over the text', pictureBorder: 'Frame around the picture', pictureBelow: 'Picture under the words', crop: 'Crop the picture', cropHint: 'Drag the frame’s edges or corners. The whole picture is kept.', cropWhole: 'Whole picture', cropApply: 'Crop',
    cropThin: 'The part kept is too thin.', cropLeft: 'Left edge', cropTop: 'Top edge', cropRight: 'Right edge', cropBottom: 'Bottom edge', deletePicture: 'Delete the picture', pictureMissing: 'This picture cannot be shown.',
    moveUp: 'Move up', moveDown: 'Move down',
    pageSetup: 'Page setup', print: 'Print', orientation: 'Orientation', portrait: 'Portrait', landscape: 'Landscape', marginTop: 'Top',
    marginRight: 'Right', marginBottom: 'Bottom', marginLeft: 'Left', margins: 'Margins, in millimetres', paperSize: 'Paper', pageHeader: 'Line at the top',
    pageFooter: 'Line at the foot', pageNumbers: 'Page numbers', numbersAuto: 'When there are several', numbersTotal: '1 / 3', numbersOnly: '1', numbersNone: 'None',
    pageNoRoom: 'These margins leave no room to write.', apply: 'Apply', tooTall: 'Something on page {page} is taller than a page. Make it smaller or split it.', show: 'Show it', printTitle: 'Some of this will not print as it should:', printAnyway: 'Print anyway',
    printTooTall: 'Taller than its page (page {page}).', printMissing: 'A picture cannot be shown (page {page}).', printUnknown: 'Content this application cannot show (page {page}).',
    pasteMerge: 'Match the destination formatting', tableSize: '{columns} × {rows} table', insertTableMore: 'Insert a table…', insertTab: 'Insert', review: 'Review', checks: 'Checks', help: 'Help', keyboardHelp: 'Keyboard shortcuts', selectAll: 'Select all', toTools: 'Go to the tools', backToText: 'Back to the text', file: 'File', recent: 'Recent', templates: 'Templates',
    view: 'View', views: 'Views', pagesView: 'Pages', flowView: 'Writing', zoom: 'Zoom', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomActual: '100%', pageWidth: 'Page width', onePage: 'One page', zoomReset: 'Back to the page width', showGroup: 'Show', formattingMarks: 'Formatting marks', ruler: 'Ruler', focusMode: 'Focus', leaveFocus: 'Leave focus mode', rulerSaid: 'Ruler: writing {width} mm wide, margins of {start} mm and {end} mm', rulerHighSaid: 'Vertical ruler: writing {height} mm high, margins of {top} mm and {bottom} mm', navigation: 'Navigation', headings: 'Headings', results: 'Results', moreResults: 'Show {count} more', searchDocument: 'Search the document', noHeadings: 'No headings yet: give a paragraph the Title style.', marginsMenu: 'Margins', marginsNormal: 'Normal', marginsNarrow: 'Narrow', marginsModerate: 'Moderate', marginsWide: 'Wide', marginsCustom: 'Custom margins…', allSides: '{n} mm on each side', sides: 'Top {top}, bottom {bottom}, left {left}, right {right} mm', sizeMore: 'More paper sizes…', headerFooter: 'Header and footer…', headerFooterGroup: 'Header and footer', printPreview: 'Print preview', pageCount: '{pages} pages', pageCountOne: '1 page',
    more: 'More', alignment: 'Alignment', lists: 'Lists', textSection: 'Text', paragraphSection: 'Paragraph', pageSection: 'Page', selectedText: 'The words selected', atCaret: 'What you type next', thisParagraph: 'This paragraph', selectedParagraphs: 'The paragraphs selected', wholeDocument: 'The whole document', writing: 'Writing', preview: 'A4 preview', ribbon: 'Ribbon', home: 'Home', layout: 'Layout', history: 'History', font: 'Font', paragraph: 'Paragraph', editing: 'Editing', page: 'Page', status: 'Status bar', pageOf: 'Page {page} of {pages}', fold: 'Collapse the ribbon', unfold: 'Keep the ribbon open', rowsColumns: 'Rows and columns', size: 'Size', look: 'Look', arrange: 'Arrange', position: 'Position', remove: 'Delete',
  },
  fr: {
    clipboard: 'Presse-papiers', paste: 'Coller', pasteOptions: 'Options de collage', pasteKeep: 'Conserver la mise en forme', pasteText: 'Conserver uniquement le texte', pasteDenied: 'Ce navigateur ne laisse pas la page lire le presse-papiers : appuyez sur Ctrl+V.', cut: 'Couper', copy: 'Copier', painter: 'Reproduire la mise en forme', painterHint: 'Un clic pour une sélection, deux pour continuer ; Échap arrête.', fontName: 'Police', fontSize: 'Taille de police', clearFormat: 'Effacer la mise en forme', highlight: 'Surligner', highlightOptions: 'Couleurs de surlignage', noHighlight: 'Aucune couleur', textColor: 'Couleur de police', textColorOptions: 'Couleurs de police', automatic: 'Automatique', colors: 'Rouge foncé|Rouge|Orange|Jaune|Vert clair|Vert|Bleu clair|Bleu|Bleu foncé|Violet|Gris|Noir', highlights: 'Jaune|Vert vif|Turquoise|Rose|Gris clair|Rouge|Bleu|Jaune foncé|Vert|Bleu-vert|Violet|Rouge foncé|Bleu foncé|Gris foncé|Noir', styles: 'Styles', normalStyle: 'Normal', fromDocument: 'Celle du document', missingFont: 'Non proposée ici : affichée dans la police du document', mixedFonts: 'Plusieurs polices', mixedSizes: 'Plusieurs tailles', needsText: 'Placez d’abord le curseur dans du texte', noIndent: 'Aucun retrait', toolbar: 'Mise en forme', undo: 'Annuler', redo: 'Rétablir', title: 'Titre', smaller: 'Texte plus petit', larger: 'Texte plus grand', bold: 'Gras', italic: 'Italique', underline: 'Souligné', strike: 'Barré', subscript: 'Indice', superscript: 'Exposant',
    bullets: 'Liste à puces', numbers: 'Liste numérotée', alignLeft: 'Aligner à gauche', alignCenter: 'Centrer', alignRight: 'Aligner à droite', justify: 'Justifier',
    leftToRight: 'De gauche à droite', rightToLeft: 'De droite à gauche',
    indent: 'Augmenter le retrait', indentFirstLine: 'Retrait de première ligne', indentHanging: 'Retrait négatif', indentLeft: 'Retrait à gauche', indentRight: 'Retrait à droite', tabSelector: 'Type de tabulation', tabLeft: 'Tabulation gauche', tabCenter: 'Tabulation centrée', tabRight: 'Tabulation droite', tabDecimal: 'Tabulation décimale', tabBar: 'Tabulation barre', tabRemove: 'Retirer la tabulation', tabInsert: 'Tabulation (Maj+Tab sort du texte)', outdent: 'Diminuer le retrait', spacing: 'Interligne', spacingAuto: 'Automatique', spacingOptions: 'Options d’interligne…', paragraphSpacing: 'Espacement du paragraphe', paragraphOptions: 'Options de paragraphe…', indents: 'Retraits', indentSpecial: 'Spécial', indentNone: '(aucun)', indentBy: 'De', paragraphPreview: 'Aperçu', sampleText: 'Exemple de texte, pour montrer la mise en forme du paragraphe sur la page.', spaceBefore: 'Avant', spaceAfter: 'Après', lineMultiple: 'Multiple', lineExactly: 'Exactement', lineAt: 'De', keepNext: 'Garder avec le suivant', between: 'De {min} à {max}', compact: 'Serré', normal: 'Normal', airy: 'Large',
    selectMore: 'Étendre la sélection', selected: 'Sélection :', paragraphs: 'Paragraphes', tables: 'Tableaux', pictures: 'Images', others: 'Autres blocs',
    find: 'Rechercher', next: 'Suivant', previous: 'Précédent', notFound: 'Introuvable', matchCase: 'Respecter la casse', wholeWord: 'Mots entiers',
    replaceWith: 'Remplacer par', replace: 'Remplacer', replaceAll: 'Tout remplacer', replaced: 'Remplacés :', noRoom: 'Sans place :', close: 'Fermer', cancel: 'Annuler',
    pasteTitle: 'Une partie ne peut pas être collée telle quelle :', pasteAnyway: 'Coller quand même', pasteTable: 'Un tableau est collé comme du texte.',
    pasteObjects: 'Les images ou objets illisibles sont laissés de côté.', pasteSimplified: 'Une partie de la mise en forme est laissée de côté.', pasteTextOnly: 'Seuls les mots sont collés, sans mise en forme.', text: 'Texte du document', pageBreak: 'Nouvelle page', picture: 'Image',
    unknownBlock: 'Cette partie ne peut pas être affichée ici. Elle est conservée telle quelle.', invalid: 'Ce document ne peut pas être affiché.',
    insertTable: 'Insérer un tableau', insertPicture: 'Insérer une image', rows: 'Lignes', columns: 'Colonnes', insert: 'Insérer', table: 'Tableau', cells: 'Cellules',
    cell: 'Ligne {row}, colonne {column}', rowAbove: 'Ajouter une ligne au-dessus', rowBelow: 'Ajouter une ligne en dessous', columnBefore: 'Ajouter une colonne avant', columnAfter: 'Ajouter une colonne après', deleteRow: 'Supprimer la ligne', deleteColumn: 'Supprimer la colonne',
    deleteTable: 'Supprimer le tableau', merge: 'Fusionner les cellules', split: 'Fractionner la cellule', header: 'Ligne d’en-tête', narrower: 'Colonne moins large', wider: 'Colonne plus large', evenColumns: 'Colonnes de même largeur',
    shorter: 'Ligne moins haute', taller: 'Ligne plus haute', autoHeight: 'Hauteur automatique', borders: 'Bordures', bordersAll: 'Toutes les bordures', bordersOutside: 'Contour seulement', bordersRows: 'Lignes horizontales',
    bordersNone: 'Aucune bordure', shading: 'Trame de fond', shadingOptions: 'Couleurs de trame', frame: 'Encadrer', shades: 'Sans trame|Gris clair|Gris|Jaune clair|Jaune|Bleu clair|Vert clair|Rouge clair|Violet clair', pictureSmaller: 'Image plus petite', pictureLarger: 'Image plus grande', pictureLeft: 'Image à gauche', pictureCenter: 'Image au milieu',
    pictureRight: 'Image à droite', pictureWrap: 'Texte à côté de l’image', pictureFoot: 'En bas de la page', pictureOver: 'Par-dessus le texte', pictureBorder: 'Cadre autour de l’image', pictureBelow: 'Image sous les mots', crop: 'Rogner l’image', cropHint: 'Faites glisser les bords ou les coins du cadre. L’image entière est conservée.', cropWhole: 'Image entière', cropApply: 'Rogner',
    cropThin: 'La partie gardée est trop étroite.', cropLeft: 'Bord gauche', cropTop: 'Bord haut', cropRight: 'Bord droit', cropBottom: 'Bord bas', deletePicture: 'Supprimer l’image', pictureMissing: 'Cette image ne peut pas être affichée.',
    moveUp: 'Monter', moveDown: 'Descendre',
    pageSetup: 'Mise en page', print: 'Imprimer', orientation: 'Orientation', portrait: 'Portrait', landscape: 'Paysage', marginTop: 'Haut',
    marginRight: 'Droite', marginBottom: 'Bas', marginLeft: 'Gauche', margins: 'Marges, en millimètres', paperSize: 'Papier', pageHeader: 'Ligne en haut',
    pageFooter: 'Ligne en bas', pageNumbers: 'Numéros de page', numbersAuto: 'S’il y en a plusieurs', numbersTotal: '1 / 3', numbersOnly: '1', numbersNone: 'Aucun',
    pageNoRoom: 'Ces marges ne laissent pas de place pour écrire.', apply: 'Appliquer', tooTall: 'Un élément de la page {page} est plus haut qu’une page. Réduisez-le ou divisez-le.', show: 'Le montrer', printTitle: 'Une partie ne s’imprimera pas comme il faut :', printAnyway: 'Imprimer quand même',
    printTooTall: 'Plus haut que sa page (page {page}).', printMissing: 'Une image ne peut pas être affichée (page {page}).', printUnknown: 'Un contenu que cette application ne peut pas afficher (page {page}).',
    pasteMerge: 'Fusionner avec la mise en forme de destination', tableSize: 'Tableau {columns} × {rows}', insertTableMore: 'Insérer un tableau…', insertTab: 'Insertion', review: 'Révision', checks: 'Vérifications', help: 'Aide', keyboardHelp: 'Raccourcis clavier', selectAll: 'Tout sélectionner', toTools: 'Aller aux outils', backToText: 'Revenir au texte', file: 'Fichier', recent: 'Récents', templates: 'Modèles',
    view: 'Affichage', views: 'Vues', pagesView: 'Page', flowView: 'Écriture', zoom: 'Zoom', zoomIn: 'Zoom avant', zoomOut: 'Zoom arrière', zoomActual: '100 %', pageWidth: 'Largeur de la page', onePage: 'Une page', zoomReset: 'Revenir à la largeur de la page', showGroup: 'Afficher', formattingMarks: 'Marques de mise en forme', ruler: 'Règle', focusMode: 'Mode Focus', leaveFocus: 'Quitter le mode Focus', rulerSaid: 'Règle : zone d’écriture de {width} mm, marges de {start} mm et {end} mm', rulerHighSaid: 'Règle verticale : zone d’écriture de {height} mm de haut, marges de {top} mm et {bottom} mm', navigation: 'Navigation', headings: 'Titres', results: 'Résultats', moreResults: 'Afficher {count} de plus', searchDocument: 'Rechercher dans le document', noHeadings: 'Aucun titre : appliquez le style Titre à un paragraphe.', marginsMenu: 'Marges', marginsNormal: 'Normales', marginsNarrow: 'Étroites', marginsModerate: 'Modérées', marginsWide: 'Larges', marginsCustom: 'Marges personnalisées…', allSides: '{n} mm de chaque côté', sides: 'Haut {top}, bas {bottom}, gauche {left}, droite {right} mm', sizeMore: 'Autres tailles de papier…', headerFooter: 'En-tête et pied de page…', headerFooterGroup: 'En-tête et pied de page', printPreview: 'Aperçu avant impression', pageCount: '{pages} pages', pageCountOne: '1 page',
    more: 'Plus', alignment: 'Alignement', lists: 'Listes', textSection: 'Texte', paragraphSection: 'Paragraphe', pageSection: 'Page', selectedText: 'Le texte sélectionné', atCaret: 'Ce que vous tapez ensuite', thisParagraph: 'Ce paragraphe', selectedParagraphs: 'Les paragraphes sélectionnés', wholeDocument: 'Tout le document', writing: 'Écriture', preview: 'Aperçu A4', ribbon: 'Ruban', home: 'Accueil', layout: 'Mise en page', history: 'Historique', font: 'Police', paragraph: 'Paragraphe', editing: 'Modification', page: 'Page', status: 'Barre d’état', pageOf: 'Page {page} sur {pages}', fold: 'Réduire le ruban', unfold: 'Épingler le ruban', rowsColumns: 'Lignes et colonnes', size: 'Taille', look: 'Apparence', arrange: 'Organiser', position: 'Position', remove: 'Supprimer',
  },
  ar: {
    clipboard: 'الحافظة', paste: 'لصق', pasteOptions: 'خيارات اللصق', pasteKeep: 'الاحتفاظ بالتنسيق', pasteText: 'الاحتفاظ بالنص فقط', pasteDenied: 'هذا المتصفح لا يسمح للصفحة بقراءة الحافظة: اضغط Ctrl+V.', cut: 'قص', copy: 'نسخ', painter: 'نسخ التنسيق', painterHint: 'نقرة لتحديد واحد، ونقرتان للمتابعة؛ Escape للإيقاف.', fontName: 'الخط', fontSize: 'حجم الخط', clearFormat: 'مسح التنسيق', highlight: 'تمييز', highlightOptions: 'ألوان التمييز', noHighlight: 'بلا لون', textColor: 'لون الخط', textColorOptions: 'ألوان الخط', automatic: 'تلقائي', colors: 'أحمر داكن|أحمر|برتقالي|أصفر|أخضر فاتح|أخضر|أزرق فاتح|أزرق|أزرق داكن|بنفسجي|رمادي|أسود', highlights: 'أصفر|أخضر زاهٍ|فيروزي|وردي|رمادي فاتح|أحمر|أزرق|أصفر داكن|أخضر|أزرق مخضر|بنفسجي|أحمر داكن|أزرق داكن|رمادي داكن|أسود', styles: 'الأنماط', normalStyle: 'عادي', fromDocument: 'خط المستند', missingFont: 'غير متوفر هنا: يُعرض بخط المستند', mixedFonts: 'عدة خطوط', mixedSizes: 'عدة أحجام', needsText: 'ضع المؤشر داخل نص أولا', noIndent: 'بلا إزاحة', toolbar: 'التنسيق', undo: 'تراجع', redo: 'إعادة', title: 'عنوان', smaller: 'نص أصغر', larger: 'نص أكبر', bold: 'غامق', italic: 'مائل', underline: 'تسطير', strike: 'يتوسطه خط', subscript: 'منخفض', superscript: 'مرتفع',
    bullets: 'قائمة نقطية', numbers: 'قائمة مرقمة', alignLeft: 'محاذاة إلى اليسار', alignCenter: 'توسيط', alignRight: 'محاذاة إلى اليمين', justify: 'ضبط',
    leftToRight: 'من اليسار إلى اليمين', rightToLeft: 'من اليمين إلى اليسار',
    indent: 'زيادة المسافة البادئة', indentFirstLine: 'مسافة بادئة للسطر الأول', indentHanging: 'مسافة بادئة معلّقة', indentLeft: 'مسافة بادئة يسرى', indentRight: 'مسافة بادئة يمنى', tabSelector: 'نوع علامة الجدولة', tabLeft: 'علامة جدولة يسرى', tabCenter: 'علامة جدولة وسطى', tabRight: 'علامة جدولة يمنى', tabDecimal: 'علامة جدولة عشرية', tabBar: 'علامة جدولة شريطية', tabRemove: 'إزالة علامة الجدولة', tabInsert: 'مسافة جدولة (Shift+Tab للخروج من النص)', outdent: 'إنقاص المسافة البادئة', spacing: 'تباعد الأسطر', spacingAuto: 'تلقائي', spacingOptions: 'خيارات تباعد الأسطر…', paragraphSpacing: 'تباعد الفقرة', paragraphOptions: 'خيارات الفقرة…', indents: 'المسافات البادئة', indentSpecial: 'خاص', indentNone: '(بلا)', indentBy: 'بمقدار', paragraphPreview: 'معاينة', sampleText: 'نص تجريبي يبيّن شكل الفقرة على الصفحة.', spaceBefore: 'قبل', spaceAfter: 'بعد', lineMultiple: 'متعدد', lineExactly: 'بالضبط', lineAt: 'بمقدار', keepNext: 'الإبقاء مع الفقرة التالية', between: 'من {min} إلى {max}', compact: 'ضيق', normal: 'عادي', airy: 'واسع',
    selectMore: 'توسيع التحديد', selected: 'المحدد:', paragraphs: 'الفقرات', tables: 'الجداول', pictures: 'الصور', others: 'كتل أخرى',
    find: 'بحث', next: 'التالي', previous: 'السابق', notFound: 'لا توجد نتائج', matchCase: 'مطابقة حالة الأحرف', wholeWord: 'كلمات كاملة',
    replaceWith: 'استبدال بـ', replace: 'استبدال', replaceAll: 'استبدال الكل', replaced: 'تم استبدال:', noRoom: 'لا متسع:', close: 'إغلاق', cancel: 'إلغاء',
    pasteTitle: 'لا يمكن لصق جزء من هذا كما كان:', pasteAnyway: 'لصق على أي حال', pasteTable: 'يُلصق جدول كنص.',
    pasteObjects: 'تُترك الصور أو الكائنات التي لا يمكن قراءتها.', pasteSimplified: 'يُترك جزء من التنسيق.', pasteTextOnly: 'تُلصق الكلمات وحدها دون تنسيق.', text: 'نص المستند', pageBreak: 'صفحة جديدة', picture: 'صورة',
    unknownBlock: 'لا يمكن عرض هذا الجزء هنا. وهو محفوظ كما هو.', invalid: 'لا يمكن عرض هذا المستند.',
    insertTable: 'إدراج جدول', insertPicture: 'إدراج صورة', rows: 'الصفوف', columns: 'الأعمدة', insert: 'إدراج', table: 'جدول', cells: 'الخلايا',
    cell: 'الصف {row}، العمود {column}', rowAbove: 'إضافة صف في الأعلى', rowBelow: 'إضافة صف في الأسفل', columnBefore: 'إضافة عمود قبله', columnAfter: 'إضافة عمود بعده', deleteRow: 'حذف الصف', deleteColumn: 'حذف العمود',
    deleteTable: 'حذف الجدول', merge: 'دمج الخلايا', split: 'تقسيم الخلية', header: 'صف العناوين', narrower: 'عمود أضيق', wider: 'عمود أعرض', evenColumns: 'أعمدة متساوية',
    shorter: 'صف أقصر', taller: 'صف أعلى', autoHeight: 'ارتفاع تلقائي', borders: 'الحدود', bordersAll: 'كل الحدود', bordersOutside: 'الإطار الخارجي فقط', bordersRows: 'خطوط أفقية',
    bordersNone: 'بدون حدود', shading: 'لون الخلفية', shadingOptions: 'ألوان الخلفية', frame: 'تأطير', shades: 'بدون لون|رمادي فاتح|رمادي|أصفر فاتح|أصفر|أزرق فاتح|أخضر فاتح|أحمر فاتح|بنفسجي فاتح', pictureSmaller: 'صورة أصغر', pictureLarger: 'صورة أكبر', pictureLeft: 'الصورة إلى اليسار', pictureCenter: 'الصورة في الوسط',
    pictureRight: 'الصورة إلى اليمين', pictureWrap: 'النص بجانب الصورة', pictureFoot: 'في أسفل الصفحة', pictureOver: 'فوق النص', pictureBorder: 'إطار حول الصورة', pictureBelow: 'الصورة تحت الكلمات', crop: 'اقتصاص الصورة', cropHint: 'اسحب حواف الإطار أو زواياه. تبقى الصورة كاملة محفوظة.', cropWhole: 'الصورة كاملة', cropApply: 'اقتصاص',
    cropThin: 'الجزء المتبقي ضيق جدًا.', cropLeft: 'الحافة اليسرى', cropTop: 'الحافة العليا', cropRight: 'الحافة اليمنى', cropBottom: 'الحافة السفلى', deletePicture: 'حذف الصورة', pictureMissing: 'لا يمكن عرض هذه الصورة.',
    moveUp: 'نقل إلى الأعلى', moveDown: 'نقل إلى الأسفل',
    pageSetup: 'إعداد الصفحة', print: 'طباعة', orientation: 'الاتجاه', portrait: 'عمودي', landscape: 'أفقي', marginTop: 'أعلى',
    marginRight: 'يمين', marginBottom: 'أسفل', marginLeft: 'يسار', margins: 'الهوامش بالمليمتر', paperSize: 'الورق', pageHeader: 'سطر في الأعلى',
    pageFooter: 'سطر في الأسفل', pageNumbers: 'أرقام الصفحات', numbersAuto: 'عند وجود عدة صفحات', numbersTotal: '1 / 3', numbersOnly: '1', numbersNone: 'بدون',
    pageNoRoom: 'لا تترك هذه الهوامش مكانًا للكتابة.', apply: 'تطبيق', tooTall: 'عنصر في الصفحة {page} أطول من صفحة. صغّره أو قسّمه.', show: 'إظهاره', printTitle: 'جزء من هذا لن يُطبع كما ينبغي:', printAnyway: 'طباعة على أي حال',
    printTooTall: 'أطول من صفحته (الصفحة {page}).', printMissing: 'لا يمكن عرض صورة (الصفحة {page}).', printUnknown: 'محتوى لا يستطيع هذا التطبيق عرضه (الصفحة {page}).',
    pasteMerge: 'دمج مع تنسيق الوجهة', tableSize: 'جدول {columns} × {rows}', insertTableMore: 'إدراج جدول…', insertTab: 'إدراج', review: 'مراجعة', checks: 'عمليات التحقق', help: 'مساعدة', keyboardHelp: 'اختصارات لوحة المفاتيح', selectAll: 'تحديد الكل', toTools: 'الانتقال إلى الأدوات', backToText: 'العودة إلى النص', file: 'ملف', recent: 'الأخيرة', templates: 'القوالب',
    view: 'عرض', views: 'طرق العرض', pagesView: 'صفحات', flowView: 'كتابة', zoom: 'التكبير', zoomIn: 'تكبير', zoomOut: 'تصغير', zoomActual: '100%', pageWidth: 'عرض الصفحة', onePage: 'صفحة واحدة', zoomReset: 'العودة إلى عرض الصفحة', showGroup: 'إظهار', formattingMarks: 'علامات التنسيق', ruler: 'المسطرة', focusMode: 'وضع التركيز', leaveFocus: 'الخروج من وضع التركيز', rulerSaid: 'المسطرة: منطقة الكتابة {width} مم، والهوامش {start} مم و{end} مم', rulerHighSaid: 'المسطرة العمودية: منطقة الكتابة بارتفاع {height} مم، والهوامش {top} مم و{bottom} مم', navigation: 'التنقل', headings: 'العناوين', results: 'النتائج', moreResults: 'عرض {count} أخرى', searchDocument: 'البحث في المستند', noHeadings: 'لا عناوين بعد: طبّق نمط العنوان على فقرة.', marginsMenu: 'الهوامش', marginsNormal: 'عادية', marginsNarrow: 'ضيقة', marginsModerate: 'متوسطة', marginsWide: 'عريضة', marginsCustom: 'هوامش مخصصة…', allSides: '{n} مم من كل جانب', sides: 'أعلى {top}، أسفل {bottom}، يسار {left}، يمين {right} مم', sizeMore: 'أحجام ورق أخرى…', headerFooter: 'الرأس والتذييل…', headerFooterGroup: 'الرأس والتذييل', printPreview: 'معاينة قبل الطباعة', pageCount: '{pages} صفحات', pageCountOne: 'صفحة واحدة',
    more: 'المزيد', alignment: 'المحاذاة', lists: 'القوائم', textSection: 'النص', paragraphSection: 'الفقرة', pageSection: 'الصفحة', selectedText: 'النص المحدد', atCaret: 'ما ستكتبه بعد الآن', thisParagraph: 'هذه الفقرة', selectedParagraphs: 'الفقرات المحددة', wholeDocument: 'المستند كله', writing: 'الكتابة', preview: 'معاينة A4', ribbon: 'الشريط', home: 'الرئيسية', layout: 'تخطيط', history: 'السجل', font: 'الخط', paragraph: 'الفقرة', editing: 'تحرير', page: 'الصفحة', status: 'شريط الحالة', pageOf: 'الصفحة {page} من {pages}', fold: 'طي الشريط', unfold: 'تثبيت الشريط', rowsColumns: 'الصفوف والأعمدة', size: 'الحجم', look: 'المظهر', arrange: 'ترتيب', position: 'الموضع', remove: 'حذف',
  },
  es: {
    clipboard: 'Portapapeles', paste: 'Pegar', pasteOptions: 'Opciones de pegado', pasteKeep: 'Mantener el formato', pasteText: 'Mantener solo el texto', pasteDenied: 'Este navegador no deja que la página lea el portapapeles: pulse Ctrl+V.', cut: 'Cortar', copy: 'Copiar', painter: 'Copiar formato', painterHint: 'Un clic para una selección, dos para seguir; Escape para.', fontName: 'Fuente', fontSize: 'Tamaño de fuente', clearFormat: 'Borrar formato', highlight: 'Resaltar', highlightOptions: 'Colores de resaltado', noHighlight: 'Sin color', textColor: 'Color de fuente', textColorOptions: 'Colores de fuente', automatic: 'Automático', colors: 'Rojo oscuro|Rojo|Naranja|Amarillo|Verde claro|Verde|Azul claro|Azul|Azul oscuro|Morado|Gris|Negro', highlights: 'Amarillo|Verde brillante|Turquesa|Rosa|Gris claro|Rojo|Azul|Amarillo oscuro|Verde|Verde azulado|Violeta|Rojo oscuro|Azul oscuro|Gris oscuro|Negro', styles: 'Estilos', normalStyle: 'Normal', fromDocument: 'La del documento', missingFont: 'No disponible aquí: se muestra con la fuente del documento', mixedFonts: 'Varias fuentes', mixedSizes: 'Varios tamaños', needsText: 'Ponga primero el cursor en un texto', noIndent: 'Sin sangría', toolbar: 'Formato', undo: 'Deshacer', redo: 'Rehacer', title: 'Título', smaller: 'Texto más pequeño', larger: 'Texto más grande', bold: 'Negrita', italic: 'Cursiva', underline: 'Subrayado', strike: 'Tachado', subscript: 'Subíndice', superscript: 'Superíndice',
    bullets: 'Lista con viñetas', numbers: 'Lista numerada', alignLeft: 'Alinear a la izquierda', alignCenter: 'Centrar', alignRight: 'Alinear a la derecha', justify: 'Justificar',
    leftToRight: 'De izquierda a derecha', rightToLeft: 'De derecha a izquierda',
    indent: 'Aumentar sangría', indentFirstLine: 'Sangría de primera línea', indentHanging: 'Sangría francesa', indentLeft: 'Sangría izquierda', indentRight: 'Sangría derecha', tabSelector: 'Tipo de tabulación', tabLeft: 'Tabulación izquierda', tabCenter: 'Tabulación centrada', tabRight: 'Tabulación derecha', tabDecimal: 'Tabulación decimal', tabBar: 'Tabulación de barra', tabRemove: 'Quitar la tabulación', tabInsert: 'Tabulación (Mayús+Tab sale del texto)', outdent: 'Reducir sangría', spacing: 'Interlineado', spacingAuto: 'Automático', spacingOptions: 'Opciones de interlineado…', paragraphSpacing: 'Espaciado del párrafo', paragraphOptions: 'Opciones de párrafo…', indents: 'Sangrías', indentSpecial: 'Especial', indentNone: '(ninguna)', indentBy: 'En', paragraphPreview: 'Vista previa', sampleText: 'Texto de ejemplo, para mostrar cómo queda el párrafo en la página.', spaceBefore: 'Anterior', spaceAfter: 'Posterior', lineMultiple: 'Múltiple', lineExactly: 'Exacto', lineAt: 'En', keepNext: 'Conservar con el siguiente', between: 'De {min} a {max}', compact: 'Estrecho', normal: 'Normal', airy: 'Amplio',
    selectMore: 'Ampliar la selección', selected: 'Seleccionado:', paragraphs: 'Párrafos', tables: 'Tablas', pictures: 'Imágenes', others: 'Otros bloques',
    find: 'Buscar', next: 'Siguiente', previous: 'Anterior', notFound: 'Sin resultados', matchCase: 'Distinguir mayúsculas', wholeWord: 'Palabras completas',
    replaceWith: 'Reemplazar por', replace: 'Reemplazar', replaceAll: 'Reemplazar todo', replaced: 'Reemplazados:', noRoom: 'Sin espacio:', close: 'Cerrar', cancel: 'Cancelar',
    pasteTitle: 'Una parte no se puede pegar tal cual:', pasteAnyway: 'Pegar de todos modos', pasteTable: 'Una tabla se pega como texto.',
    pasteObjects: 'Las imágenes u objetos ilegibles se omiten.', pasteSimplified: 'Se omite parte del formato.', pasteTextOnly: 'Solo se pegan las palabras, sin formato.', text: 'Texto del documento', pageBreak: 'Nueva página', picture: 'Imagen',
    unknownBlock: 'Esta parte no se puede mostrar aquí. Se conserva tal cual.', invalid: 'Este documento no se puede mostrar.',
    insertTable: 'Insertar una tabla', insertPicture: 'Insertar una imagen', rows: 'Filas', columns: 'Columnas', insert: 'Insertar', table: 'Tabla', cells: 'Celdas',
    cell: 'Fila {row}, columna {column}', rowAbove: 'Añadir una fila encima', rowBelow: 'Añadir una fila debajo', columnBefore: 'Añadir una columna antes', columnAfter: 'Añadir una columna después', deleteRow: 'Eliminar fila', deleteColumn: 'Eliminar columna',
    deleteTable: 'Eliminar tabla', merge: 'Combinar celdas', split: 'Dividir celda', header: 'Fila de encabezado', narrower: 'Columna más estrecha', wider: 'Columna más ancha', evenColumns: 'Columnas iguales',
    shorter: 'Fila más baja', taller: 'Fila más alta', autoHeight: 'Altura automática', borders: 'Bordes', bordersAll: 'Todos los bordes', bordersOutside: 'Solo el contorno', bordersRows: 'Líneas horizontales',
    bordersNone: 'Sin bordes', shading: 'Sombreado', shadingOptions: 'Colores de sombreado', frame: 'Enmarcar', shades: 'Sin sombreado|Gris claro|Gris|Amarillo claro|Amarillo|Azul claro|Verde claro|Rojo claro|Violeta claro', pictureSmaller: 'Imagen más pequeña', pictureLarger: 'Imagen más grande', pictureLeft: 'Imagen a la izquierda', pictureCenter: 'Imagen en el centro',
    pictureRight: 'Imagen a la derecha', pictureWrap: 'Texto junto a la imagen', pictureFoot: 'Al pie de la página', pictureOver: 'Sobre el texto', pictureBorder: 'Marco alrededor de la imagen', pictureBelow: 'Imagen debajo de las palabras', crop: 'Recortar la imagen', cropHint: 'Arrastra los bordes o las esquinas del marco. La imagen entera se conserva.', cropWhole: 'Imagen entera', cropApply: 'Recortar',
    cropThin: 'La parte conservada es demasiado estrecha.', cropLeft: 'Borde izquierdo', cropTop: 'Borde superior', cropRight: 'Borde derecho', cropBottom: 'Borde inferior', deletePicture: 'Eliminar la imagen', pictureMissing: 'Esta imagen no se puede mostrar.',
    moveUp: 'Subir', moveDown: 'Bajar',
    pageSetup: 'Configurar página', print: 'Imprimir', orientation: 'Orientación', portrait: 'Vertical', landscape: 'Horizontal', marginTop: 'Arriba',
    marginRight: 'Derecha', marginBottom: 'Abajo', marginLeft: 'Izquierda', margins: 'Márgenes, en milímetros', paperSize: 'Papel', pageHeader: 'Línea superior',
    pageFooter: 'Línea inferior', pageNumbers: 'Números de página', numbersAuto: 'Si hay varias', numbersTotal: '1 / 3', numbersOnly: '1', numbersNone: 'Ninguno',
    pageNoRoom: 'Estos márgenes no dejan espacio para escribir.', apply: 'Aplicar', tooTall: 'Un elemento de la página {page} es más alto que una página. Redúzcalo o divídalo.', show: 'Mostrarlo', printTitle: 'Una parte no se imprimirá como debe:', printAnyway: 'Imprimir de todos modos',
    printTooTall: 'Más alto que su página (página {page}).', printMissing: 'Una imagen no se puede mostrar (página {page}).', printUnknown: 'Contenido que esta aplicación no puede mostrar (página {page}).',
    pasteMerge: 'Combinar con el formato de destino', tableSize: 'Tabla de {columns} × {rows}', insertTableMore: 'Insertar una tabla…', insertTab: 'Insertar', review: 'Revisar', checks: 'Comprobaciones', help: 'Ayuda', keyboardHelp: 'Atajos de teclado', selectAll: 'Seleccionar todo', toTools: 'Ir a las herramientas', backToText: 'Volver al texto', file: 'Archivo', recent: 'Recientes', templates: 'Plantillas',
    view: 'Vista', views: 'Vistas', pagesView: 'Páginas', flowView: 'Escritura', zoom: 'Zoom', zoomIn: 'Acercar', zoomOut: 'Alejar', zoomActual: '100 %', pageWidth: 'Ancho de página', onePage: 'Una página', zoomReset: 'Volver al ancho de página', showGroup: 'Mostrar', formattingMarks: 'Marcas de formato', ruler: 'Regla', focusMode: 'Modo de enfoque', leaveFocus: 'Salir del modo de enfoque', rulerSaid: 'Regla: zona de escritura de {width} mm, márgenes de {start} mm y {end} mm', rulerHighSaid: 'Regla vertical: zona de escritura de {height} mm de alto, márgenes de {top} mm y {bottom} mm', navigation: 'Navegación', headings: 'Títulos', results: 'Resultados', moreResults: 'Mostrar {count} más', searchDocument: 'Buscar en el documento', noHeadings: 'Aún no hay títulos: aplique el estilo Título a un párrafo.', marginsMenu: 'Márgenes', marginsNormal: 'Normales', marginsNarrow: 'Estrechos', marginsModerate: 'Moderados', marginsWide: 'Anchos', marginsCustom: 'Márgenes personalizados…', allSides: '{n} mm en cada lado', sides: 'Arriba {top}, abajo {bottom}, izquierda {left}, derecha {right} mm', sizeMore: 'Más tamaños de papel…', headerFooter: 'Encabezado y pie de página…', headerFooterGroup: 'Encabezado y pie de página', printPreview: 'Vista previa de impresión', pageCount: '{pages} páginas', pageCountOne: '1 página',
    more: 'Más', alignment: 'Alineación', lists: 'Listas', textSection: 'Texto', paragraphSection: 'Párrafo', pageSection: 'Página', selectedText: 'El texto seleccionado', atCaret: 'Lo que escriba a continuación', thisParagraph: 'Este párrafo', selectedParagraphs: 'Los párrafos seleccionados', wholeDocument: 'Todo el documento', writing: 'Escritura', preview: 'Vista A4', ribbon: 'Cinta', home: 'Inicio', layout: 'Disposición', history: 'Historial', font: 'Fuente', paragraph: 'Párrafo', editing: 'Edición', page: 'Página', status: 'Barra de estado', pageOf: 'Página {page} de {pages}', fold: 'Contraer la cinta', unfold: 'Fijar la cinta', rowsColumns: 'Filas y columnas', size: 'Tamaño', look: 'Aspecto', arrange: 'Organizar', position: 'Posición', remove: 'Eliminar',
  },
};

/** Light enough for black words, a photocopy included. */
export const SHADES = ['f1f5f9', 'e5e7eb', 'fef3c7', 'fde68a', 'dbeafe', 'dcfce7', 'fee2e2', 'ede9fe'] as const;
/** Word's standard colours for words. */
export const TEXT_COLORS = ['c00000', 'ff0000', 'ffc000', 'ffff00', '92d050', '00b050', '00b0f0', '0070c0', '002060', '7030a0', '7f7f7f', '000000'] as const;

export const messagesFor = (locale: string, own?: Partial<EditorMessages>): EditorMessages => ({ ...(MESSAGES[languageOf(locale) as keyof typeof MESSAGES] ?? MESSAGES.en), ...own });
