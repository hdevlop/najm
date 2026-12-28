import type { ImageBlock, ImageCrop } from './model';

/**
 * A picture's size and shape as the page can hold it: in per cent of the
 * writing width, never taller than the page, and with room kept for the words
 * beside it. Pure.
 */

/** The room writing has on a page, in millimetres (`pageGeometry`). */
export type PictureRoom = { textWidth: number; textHeight: number };
/** In per cent of the writing width: the least a picture is made, the most with words beside it, and one step. */
export const PICTURE_SIZE = { least: 5, beside: 60, step: 10 } as const;
const RATIO = { min: 0.05, max: 20 } as const;
export const NO_CROP: Readonly<ImageCrop> = { left: 0, top: 0, right: 0, bottom: 0 };

type Sized = Pick<ImageBlock, 'ratio' | 'wrap' | 'crop'>;
type Shaped = Sized & Pick<ImageBlock, 'width'>;
type Placed = Shaped & Pick<ImageBlock, 'align'>;

export const clampRatio = (ratio: number) => Math.min(RATIO.max, Math.max(RATIO.min, Number.isFinite(ratio) && ratio > 0 ? ratio : 1));
const hundredth = (width: number) => Math.round(width * 100) / 100;

/** The share of the whole picture that is shown, across and down. */
export const shownShare = ({ left, top, right, bottom }: ImageCrop = NO_CROP) => ({ across: (100 - left - right) / 100, down: (100 - top - bottom) / 100 });
/** The whole picture's shape, whatever is cut from it. */
export const fullRatio = ({ ratio, crop }: Pick<ImageBlock, 'ratio' | 'crop'>) => (ratio * shownShare(crop).down) / shownShare(crop).across;

export function pictureMost({ ratio, wrap, crop }: Sized, { textWidth, textHeight }: PictureRoom) {
  const tall = (textHeight * ratio * 100) / textWidth;
  return Math.max(0.1, Math.min(wrap ? PICTURE_SIZE.beside : 100, crop || tall < PICTURE_SIZE.least ? Math.floor(tall * 100) / 100 : Math.floor(tall)));
}
/** A cropped picture's share of the least a whole one has, so that the whole one can come back at its size. */
export const pictureLeast = (picture: Sized, room: PictureRoom) => Math.min(pictureMost(picture, room), Math.max(1, picture.crop ? hundredth(PICTURE_SIZE.least * shownShare(picture.crop).across) : PICTURE_SIZE.least));
/** A width the picture may have: whole, or to the hundredth when it is cropped. */
export const sizePicture = (picture: Sized, width: number, room: PictureRoom) =>
  Math.max(pictureLeast(picture, room), Math.min(pictureMost(picture, room), picture.crop ? hundredth(width) : Math.round(width)));

/**
 * What is shown of the picture: the sides cut, or none. What stays keeps its
 * size on the page, and so does the whole when it comes back. Null when the
 * part left is too thin.
 */
export function cropPicture<T extends Shaped>(picture: T, crop: ImageCrop | null, room: PictureRoom): T | null {
  const sides = crop && Object.values(crop).some((side) => side > 0) ? crop : null;
  const [before, after] = [shownShare(picture.crop), shownShare(sides ?? NO_CROP)];
  if (after.across < 0.05 || after.down < 0.05) return null;
  const ratio = (fullRatio(picture) * after.across) / after.down;
  if (ratio < RATIO.min * 0.999 || ratio > RATIO.max * 1.001) return null;
  const { crop: _crop, ...rest } = picture;
  const next = { ...rest, ratio: clampRatio(ratio), ...(sides ? { crop: sides } : {}) } as T;
  return { ...next, width: sizePicture(next, (picture.width / before.across) * after.across, room) };
}

function alone<T extends Placed>({ wrap: _wrap, ...picture }: T, room: PictureRoom): T {
  return { ...picture, width: sizePicture(picture, picture.width, room) } as T;
}
/** Words beside the picture, or the picture on its own; one in the middle goes to `side` first. */
export function wrapPicture<T extends Placed>(picture: T, on: boolean, side: 'left' | 'right', room: PictureRoom): T {
  if (!on) return picture.wrap ? alone(picture, room) : picture;
  if (picture.wrap) return picture;
  const { foot: _foot, over: _over, ...flowing } = picture as T & Pick<ImageBlock, 'foot' | 'over'>;
  const next = { ...flowing, wrap: true, align: picture.align === 'center' ? side : picture.align } as T;
  return { ...next, width: Math.min(picture.width, pictureMost(next, room)) };
}
/** The lowest a picture stands under what is before it, in millimetres, whatever the page. */
export const INSET_MOST = 1000;
/** Where a picture stands freely, kept on the page: from the writing's left side in per cent of its width, and under what is before it in millimetres. One over the words can begin above those after it. */
export function insetPicture<T extends Placed & Pick<ImageBlock, 'inset' | 'over'>>(picture: T, { left, top }: NonNullable<ImageBlock['inset']>, { textWidth, textHeight }: PictureRoom): T {
  const { wrap: _wrap, ...rest } = picture;
  const height = ((picture.width / 100) * textWidth) / picture.ratio;
  const kept = (value: number, most: number, least = 0) => hundredth(Math.max(least, Math.min(most, Number.isFinite(value) ? value : 0)));
  // A little less than the page: what is drawn is never to the hair.
  return { ...rest, inset: { left: kept(left, 100 - picture.width), top: Math.floor(kept(top, Math.min(INSET_MOST, textHeight - height - 2), picture.over ? -textHeight : 0) * 10) / 10 } } as T;
}
/** At the foot of its page, on its own there; or back under what is before it. */
export function footPicture<T extends Placed & Pick<ImageBlock, 'inset' | 'foot' | 'over'>>(picture: T, on: boolean, room: PictureRoom): T {
  const { foot: _foot, ...flowing } = picture;
  if (!on) return flowing as T;
  const { inset: _inset, over: _over, ...plain } = picture.wrap ? alone(flowing as T, room) : (flowing as T);
  return { ...plain, foot: true } as T;
}
/** Over the words after it, from where it stands across the page; or on its own again, at the side it is nearest to. */
export function overPicture<T extends Placed & Pick<ImageBlock, 'inset' | 'foot' | 'over'>>(picture: T, on: boolean, room: PictureRoom): T {
  const { foot: _foot, over, inset, ...rest } = picture;
  const plain = (picture.wrap ? alone(rest as unknown as T, room) : rest) as T;
  const free = Math.max(0, 100 - plain.width);
  if (on) return over ? picture : insetPicture({ ...plain, over: 'front' }, inset ?? { left: plain.align === 'left' ? 0 : plain.align === 'right' ? free : free / 2, top: 0 }, room);
  if (!over) return picture;
  const middle = free && inset ? inset.left / free : 0.5;
  return { ...plain, align: middle < 1 / 3 ? 'left' : middle > 2 / 3 ? 'right' : 'center' };
}
/** To a side, or the middle: words run beside a picture at a side, never around one in the middle. */
export const alignPicture = <T extends Placed>(picture: T, align: ImageBlock['align'], room: PictureRoom): T => ({ ...(align === 'center' && picture.wrap ? alone(picture, room) : picture), align });
/** A step larger or smaller. A cropped picture grows as the whole one would, by the share it shows. */
export const stepPicture = <T extends Shaped>(picture: T, by: 1 | -1, room: PictureRoom): T => ({ ...picture, width: sizePicture(picture, picture.width + by * PICTURE_SIZE.step * shownShare(picture.crop).across, room) });
