import { describe, expect, test } from 'bun:test';
import { decodeAsset, encodeAsset } from '../src/document/assets';
import { drawing, drawingIn, drawingOf, kinds, withDrawing, type Kind } from '../src/document/drawing';
import { plainPicture } from '../src/document/plain';
import { shapeWords } from '../src/react/ShapeTools';
import { paths } from '../src/react/shapePaths';

const png = decodeAsset('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')!;
describe('editable drawings in ordinary pictures', () => {
  test('every gallery icon has a name in each editor language and survives a round trip', () => {
    for (const kind of kinds) {
      for (const locale of ['en', 'fr-MA', 'ar', 'es']) expect(shapeWords(locale).name(kind)).toBeTruthy();
      expect(paths[kind]).toBeTruthy();
      const shape = { ...drawing(kind), text: 'التمرين الأول\nÉcrivez ici 👋', angle: 270 };
      const bytes = withDrawing(png.bytes, shape);
      expect(drawingOf(encodeAsset({ ...png, bytes }))).toEqual(shape);
      expect(plainPicture(bytes)?.bytes).toEqual(png.bytes);
    }
  });
  test('bad or unsupported records are left as pictures', () => {
    const s = drawing('box');
    expect(drawingOf('https://example.org/logo.png')).toBeNull();
    expect(drawingIn(png.bytes)).toBeNull();
    for (const change of [{ kind: 'unknown' as Kind }, { fill: 'red' }, { width: -1 }, { height: 50000 }, { size: 0 }, { text: 'a'.repeat(801) }, { comment: 'unexpected' }]) {
      expect(drawingIn(withDrawing(png.bytes, { ...s, ...change }))).toBeNull();
    }
    const bytes = withDrawing(png.bytes, s);
    expect(drawingIn(bytes.slice(0, 60))).toBeNull();
    bytes[58] ^= 1;
    expect(drawingIn(bytes)).toBeNull();
    expect(drawingIn(bytes.fill(255, 33, 37))).toBeNull();
  });
});
