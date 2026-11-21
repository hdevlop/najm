import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownMessage } from '../src/react/components/MarkdownMessage';

// An Arabic line holding a Latin name and a number must lay out right to left,
// and an English one left to right: each block takes its own first letter's
// direction instead of the page's.
test('every assistant text block takes its direction from its own text', () => {
  const html = renderToStaticMarkup(
    <MarkdownMessage text={'ريما جبارة حصلت على 10.00 فـ Mathématiques.\n\nEnglish line.\n\n- Mathématiques : 10/10\n- التربية الفنية: 8/10\n\n> اقتباس'} />,
  );
  expect(html).toContain('<p dir="auto" class="mb-2 last:mb-0">ريما جبارة حصلت على 10.00 فـ Mathématiques.</p>');
  expect(html).toContain('<p dir="auto" class="mb-2 last:mb-0">English line.</p>');
  expect(html).toContain('<ul dir="auto" class="mb-2 list-disc ps-5 last:mb-0">');
  expect(html.match(/<li dir="auto"/g)).toHaveLength(2);
  expect(html).toContain('<blockquote dir="auto" class="my-2 border-s-2 ps-3');
  expect(html).not.toMatch(/\bpl-[0-9]|border-l-/);
});
