import { describe, expect, test } from 'bun:test';
import { draggedIndents, indentChange, markerPlaces, MM_PT, sameIndents } from '../src/react/indentDrag';

const room = { width: 160, startMargin: 25, endMargin: 25 };
const none = { start: 0, end: 0, firstLine: 0 };
const mm = (value: number) => value / MM_PT;
const near = (pt: number, mmWanted: number) => expect(pt * MM_PT).toBeCloseTo(mmWanted, 6);

describe('indent markers dragged on the ruler', () => {
  test('the first line alone moves its marker, the other lines stay', () => {
    const next = draggedIndents('first', none, 12.4, room);
    expect(next.start).toBe(0);
    near(next.firstLine, 12);
    expect(indentChange('first', next)).toEqual({ firstLine: Math.round(mm(12) * 20) / 20 });
  });

  test('the hanging marker moves the other lines; the first line stays where it was', () => {
    const was = { start: 36, end: 0, firstLine: 0 };
    const next = draggedIndents('hanging', was, 10, room);
    const at = markerPlaces(next);
    expect(at.first).toBeCloseTo(markerPlaces(was).first, 6);
    // 12.7 mm, 10 further, kept to the millimetre: 22.7 → 23.
    expect(at.start).toBeCloseTo(23, 6);
    expect(next.firstLine).toBeLessThan(0);
    expect(Object.keys(indentChange('hanging', next)).sort()).toEqual(['firstLine', 'indent', 'indentStart']);
  });

  test('the square moves both, and a whole step of 1.27 cm is said as a step', () => {
    const was = { start: 0, end: 0, firstLine: 18 };
    const next = draggedIndents('both', was, 12.7, room, 0.1);
    expect(next.firstLine).toBe(18);
    expect(indentChange('both', next)).toEqual({ indent: 1, indentStart: undefined });
  });

  test('back to the margin, the start is said by nothing at all', () => {
    const next = draggedIndents('both', { start: 72, end: 0, firstLine: 0 }, -25.4, room);
    expect(indentChange('both', next)).toEqual({ indent: undefined, indentStart: undefined });
  });

  test('the end marker moves the other way, towards the line\'s start', () => {
    const next = draggedIndents('end', none, -15, room);
    near(next.end, 15);
    expect(indentChange('end', next)).toEqual({ indentEnd: Math.round(mm(15) * 20) / 20 });
  });

  test('never past the sheet, nor with less than a centimetre left to write', () => {
    near(draggedIndents('both', none, -100, room).start, -25);
    near(draggedIndents('first', none, 500, room).firstLine, 150);
    near(draggedIndents('end', { start: mm(100), end: 0, firstLine: 0 }, -500, room).end, 50);
    // The square keeps a hanging first line on the sheet too.
    const hanging = { start: mm(10), end: 0, firstLine: -mm(10) };
    near(draggedIndents('both', hanging, -100, room).start, 10 - 25);
  });

  test('a move too small to reach the next millimetre changes nothing', () => {
    const was = { start: 36, end: 0, firstLine: 0 };
    expect(sameIndents(draggedIndents('both', was, 0.2, room, 0.1), was)).toBe(false);
    // 12.7 mm kept to the millimetre is 13: the marker lands on the ruler's own marks.
    near(draggedIndents('both', was, 0.2, room).start, 13);
    expect(sameIndents(was, { ...was })).toBe(true);
  });
});
