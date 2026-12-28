import { describe, expect, test } from 'bun:test';
import { applyCommand, checkDocument, type EditorDocument, type ImageBlock } from '../src';
import { drawing } from '../src/document/drawing';
import { pullShape, turnShape } from '../src/react/shapeGrips';
import { unitOf } from '../src/react/shapePaths';

const box = { ...drawing('rect'), width: 200, height: 100 };
describe('a shape pulled by its grips', () => {
  test('a side goes alone, the one across from it held', () => {
    expect(pullShape(box, 'e', { x: 40, y: 30 })).toEqual({ shape: { ...box, width: 240 }, x: 20, y: 0 });
    expect(pullShape(box, 'n', { x: 40, y: -30 })).toEqual({ shape: { ...box, height: 130 }, x: 0, y: -15 });
    expect(pullShape(box, 'sw', { x: 20, y: 10 }).shape).toMatchObject({ width: 180, height: 110 });
    expect(pullShape(box, 'se', { x: 100, y: 0 }, { keep: true }).shape).toMatchObject({ width: 300, height: 150 });
  });
  test('it stays in the page, and is never too thin to be a picture', () => {
    expect(pullShape(box, 'e', { x: 900, y: 0 }, { most: { width: 640, height: 900 } }).shape.width).toBe(640);
    expect(pullShape(box, 'w', { x: 900, y: 0 }).shape.width).toBe(12);
    expect(pullShape({ ...box, width: 600 }, 's', { x: 0, y: -900 }).shape.height).toBe(30);
  });
  test('turned, it is pulled along its own sides', () => {
    const { shape, x, y } = pullShape({ ...box, angle: 90 }, 'e', { x: 0, y: 50 });
    expect([shape.width, shape.height, Math.round(x), Math.round(y)]).toEqual([250, 100, 0, 25]);
  });
  test('a line by its ends, either one', () => {
    const line = { ...drawing('arrow'), width: 100 };
    const { shape, x, y } = pullShape(line, 'end', { x: -100, y: 100 });
    expect([shape.angle, shape.width, Math.round(x), Math.round(y)]).toEqual([90, 100, -50, 50]);
    expect(pullShape(line, 'start', { x: 100, y: 100 }).shape).toMatchObject({ angle: 270, width: 100 });
  });
  test('it turns about its middle, held at each quarter, at the scale it had', () => {
    expect(turnShape(box, { x: 100, y: 3 }).angle).toBe(90);
    expect(turnShape(box, { x: 0, y: -100 }).angle).toBe(0);
    expect(turnShape(box, { x: -50, y: -50 }).angle).toBe(315);
    expect(turnShape(box, { x: 100, y: -60 }, true).angle).toBe(60);
    // An upright line in a picture as narrow as one can be is as long as it was, in its own units.
    expect(unitOf({ ...box, kind: 'line', width: 200, height: 12, angle: 90 }, { width: 30, height: 200 })).toBe(1);
  });
});

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const image: ImageBlock = { id: 'i', kind: 'image', src: PICTURE, width: 40, ratio: 2, align: 'center' };
const letter = (blocks: EditorDocument['blocks']): EditorDocument => ({ schemaVersion: 1, language: 'ar', page: { size: 'A4', orientation: 'portrait' }, blocks });
const whole = { anchor: { blockId: 'i', whole: true as const }, focus: { blockId: 'i', whole: true as const } };
const done = (result: ReturnType<typeof applyCommand>) => { if (result.status !== 'done') throw new Error(JSON.stringify(result)); expect(checkDocument(result.document)).toEqual([]); return result.document.blocks; };
describe('a picture put exactly where it is wanted', () => {
  const text = { id: 't', kind: 'text' as const, paragraphs: ['Un', 'Deux'] };
  test('moved, kept on the page, and back to a side', () => {
    const value = letter([image, text]);
    expect(done(applyCommand(value, whole, { type: 'move', blockId: 'i', to: { before: null }, side: 'right', inset: { left: 90, top: 500 } })))
      .toEqual([text, { ...image, align: 'right', inset: { left: 60, top: 213 } }]);
    const free = letter([{ ...image, inset: { left: 10, top: 20 } }, text]);
    expect(done(applyCommand(free, whole, { type: 'move', blockId: 'i', to: { before: 'i' }, side: 'center' }))).toEqual([image, text]);
    expect(done(applyCommand(free, whole, { type: 'picture', change: { width: 95 } }))[0]).toMatchObject({ width: 95, inset: { left: 5, top: 20 } });
    expect(done(applyCommand(free, whole, { type: 'picture', change: { wrap: true } }))[0]).toEqual({ ...image, align: 'left', wrap: true });
  });
  test('put in between two paragraphs, or at the end', () => {
    const value = letter([text]);
    const command = { type: 'insertImage' as const, src: PICTURE, ratio: 2, width: 64, inset: { left: 12.5, top: 30 } };
    const blocks = done(applyCommand(value, { before: null }, { ...command, to: { before: 't', offset: 3 } }));
    expect(blocks.map((block) => (block.kind === 'text' ? block.paragraphs : block.kind))).toEqual([['Un'], 'image', ['Deux']]);
    expect(done(applyCommand(value, { before: null }, { ...command, to: { before: null } }))[1]).toMatchObject({ width: 40, inset: { left: 12.5, top: 30 } });
    expect(applyCommand(value, { before: null }, { ...command, to: { before: 'gone' } }).status).toBe('refused');
  });
});
