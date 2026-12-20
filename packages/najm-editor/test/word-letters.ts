import { encodeAsset } from '../src/document/assets';
import type { EditorDocument } from '../src/document/model';

/**
 * Two invented business letters, French and Arabic, with what a document
 * holds. `fixtures/*-word.docx` are their Word files after a person changed,
 * in Word itself, a sentence, an equation, a joined cell and a list, and
 * saved them (`fixtures/word.ps1`). « Classe » and « (2 pts) » are words of a
 * letter like any others.
 */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAMklEQVR42mP4tNEED9JvOIAHUaKXYdTiUYtHLR61mGyLaWc0fr2jFo9aPGrxqMVk6wUAkjYdrKQLtMwAAAAASUVORK5CYII=';
export const LOGO = encodeAsset({ mediaType: 'image/png', bytes: Uint8Array.from(atob(PNG), (letter) => letter.charCodeAt(0)) });

const WORDS = {
  fr: {
    lines: ['Objet : commande de papier', 'Classe : 2e étage, bureau 4 (2 pts)', 'Merci de nous livrer avec soin.', 'Soit 3/4 + (x+1)/2 − x^2 du total.', 'Papier A4', 'Encre noire', 'Un mot rouge, un mot surligné, un mot en Arial.', 'Veuillez agréer\nnos salutations distinguées.'],
    red: 'rouge', marked: 'surligné', arial: 'Arial', rows: [['Articles', '', 'Prix'], ['Papier\nA4', 'blanc', '120,50'], ['Encre', '', '90,00']],
    beside: 'Notre société vous remercie de votre confiance et reste à votre disposition pour toute question sur cette commande, chaque jour de neuf heures à dix-sept heures.', last: 'Conditions de vente', header: 'Société Exemple', footer: 'Siège : 12 rue des Fleurs',
  },
  ar: {
    lines: ['الموضوع : طلب الورق', 'القسم : الطابق الثاني، المكتب 4 (2 ن)', 'المرجو تسليم الطلب بعناية.', 'أي 3/4 + (x+1)/2 − x^2 من المجموع.', 'ورق A4', 'حبر أسود', 'كلمة حمراء وكلمة مظللة وكلمة بخط آخر.', 'وتقبلوا\nفائق التقدير والاحترام.'],
    red: 'حمراء', marked: 'مظللة', arial: 'آخر', rows: [['السلع', '', 'الثمن'], ['ورق\nA4', 'أبيض', '120,50'], ['حبر', '', '90,00']],
    beside: 'تشكركم شركتنا على ثقتكم وتبقى رهن إشارتكم للإجابة عن كل سؤال يخص هذا الطلب، كل يوم من الساعة التاسعة صباحا إلى الخامسة مساء.', last: 'شروط البيع', header: 'شركة المثال', footer: 'المقر : 12 زنقة الزهور',
  },
} as const;

export function wordLetter(language: 'fr' | 'ar'): EditorDocument {
  const say = WORDS[language];
  const value = say.lines.join('\n');
  const run = (word: string, style: object) => ({ start: value.indexOf(word), end: value.indexOf(word) + word.length, ...style });
  return {
    schemaVersion: 1, language: language === 'fr' ? 'fr-FR' : 'ar-MA', defaults: { font: 'Calibri', pt: 12.5 },
    page: { size: 'A4', orientation: 'portrait', margins: { top: 25, right: 20, bottom: 22, left: 20 }, header: say.header, footer: say.footer },
    blocks: [
      { id: 'logo', kind: 'image', src: LOGO, width: 30, ratio: 2, align: language === 'fr' ? 'right' : 'left', wrap: true },
      { id: 'beside', kind: 'text', paragraphs: [say.beside] },
      {
        id: 'body', kind: 'text', paragraphs: [...say.lines],
        runs: [{ start: 0, end: say.lines[0].indexOf(' :'), underline: true }, run(say.red, { color: 'c00000', bold: true }), run(say.marked, { highlight: 'yellow', italic: true }), run(say.arial, { font: 'Arial', pt: 16 })],
        layout: [
          { index: 0, title: true, align: 'center', after: 12 }, { index: 2, after: 6 }, { index: 3, indent: 1 }, { index: 4, list: 'number' }, { index: 5, list: 'number' }, { index: 6, spacing: 'airy', align: 'justify' }, { index: 7, before: 12 },
        ],
      },
      {
        id: 'prices', kind: 'table', rows: say.rows.map((row) => [...row]), align: ['left', 'center', 'right'], header: true, widths: [50, 30, 20], heights: [null, 12, null],
        merges: [{ row: 0, column: 0, rows: 1, columns: 2 }, { row: 2, column: 0, rows: 1, columns: 2 }], shading: [{ row: 1, column: 2, color: 'fff2cc' }], formats: [{ row: 1, column: 2, runs: [{ start: 0, end: 6, bold: true }] }],
      },
      { id: 'stamp', kind: 'image', src: LOGO, width: 20, ratio: 2, align: 'center', crop: { left: 25, top: 0, right: 25, bottom: 50 } },
      { id: 'sales', kind: 'text', paragraphs: [say.last, ''], layout: [{ index: 0, title: true, pageBreak: true }] },
    ],
  };
}
