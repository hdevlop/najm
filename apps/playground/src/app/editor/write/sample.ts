import { createDocument, type EditorDocument } from 'najm-editor';

/** A short bilingual assessment, French with Arabic instructions, two pages long. Fictional. */
export const sample = (): EditorDocument => createDocument({
  language: 'fr',
  blocks: [
    {
      id: 'head', kind: 'text',
      paragraphs: ['Mathématiques', 'Contrôle continu · Période 2', 'Nom et prénom : ………………………… Classe : ………… Note : …… / 20'],
      layout: [{ index: 0, title: true, align: 'center' }, { index: 1, align: 'center', after: 12 }, { index: 2, after: 12 }],
    },
    {
      id: 'ex1', kind: 'text',
      paragraphs: ['Exercice 1 · Calcul posé (6 pts)', 'Je pose et j’effectue les opérations suivantes.', 'أنجز العمليات التالية.'],
      runs: [{ start: 0, end: 32, bold: true }],
      layout: [{ index: 0, before: 6 }, { index: 2, direction: 'rtl', after: 6 }],
    },
    { id: 'ex1-table', kind: 'table', rows: [['2 766,16 ÷ 56,8 =', '48,37 × 6,45 =', '5 210,43 − 873,64 ='], ['\n\n\n', '\n\n\n', '\n\n\n']], align: ['left', 'left', 'left'], header: false, widths: [33, 33, 34] },
    {
      id: 'ex2', kind: 'text',
      paragraphs: ['Exercice 2 · Nombres décimaux (4 pts)', 'Je range les nombres par ordre décroissant.', '55,43 · 55,34 · 55,004 · 55,03 · 55,055', 'رتب الأعداد ترتيبا تنازليا.', '……………………………………………………………………………'],
      runs: [{ start: 0, end: 37, bold: true }],
      layout: [{ index: 0, before: 12 }, { index: 2, align: 'center' }, { index: 3, direction: 'rtl' }],
    },
    {
      id: 'ex3', kind: 'text',
      paragraphs: [
        'Exercice 3 · Divisibilité (4 pts)', 'Je coche les bonnes réponses.', 'ضع علامة في الخانة المناسبة.',
        '☐ 1 245 est divisible par 5', '☐ 3 618 est divisible par 9', '☐ 7 420 est divisible par 4', '☐ 2 001 est divisible par 3',
      ],
      runs: [{ start: 0, end: 33, bold: true }],
      layout: [{ index: 0, before: 12 }, { index: 2, direction: 'rtl' }],
    },
    {
      id: 'ex4', kind: 'text',
      paragraphs: [
        'Exercice 4 · Problème (6 pts)',
        'Un libraire reçoit 24 cartons de 36 cahiers. Il vend les cahiers par lots de 8 au prix de 52,50 dirhams le lot.',
        'اشترى بائع الكتب 24 صندوقا في كل صندوق 36 دفترا، ثم باع الدفاتر في حزم من 8 دفاتر بثمن 52,50 درهما للحزمة.',
        'a) Combien de cahiers le libraire a-t-il reçus ?', '……………………………………………………………………………', '……………………………………………………………………………',
        'b) Combien de lots peut-il former ?', '……………………………………………………………………………', '……………………………………………………………………………',
        'c) Quelle somme obtient-il s’il vend tous les lots ?', '……………………………………………………………………………', '……………………………………………………………………………',
      ],
      runs: [{ start: 0, end: 29, bold: true }],
      layout: [{ index: 0, pageBreak: true }, { index: 2, direction: 'rtl', after: 6 }],
    },
    {
      id: 'ex5', kind: 'text',
      paragraphs: ['Exercice 5 · Fractions', 'Je calcule : 3/4 + 1/8 = …………', 'Je simplifie : 18/24 = …………', 'أحسب ثم أبسط.'],
      runs: [{ start: 0, end: 22, bold: true }],
      layout: [{ index: 0, before: 12 }, { index: 3, direction: 'rtl' }],
    },
  ],
});
