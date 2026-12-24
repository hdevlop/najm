import type { Drawing } from '../document/drawing';
import { bounds, straight } from './shapePaths';

/** What a shape is taken by: a side or a corner of its frame, an end of a line, or the grip that turns it. */
export const SIDES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export const ENDS = ['start', 'end'] as const;
export type Grip = (typeof SIDES)[number] | (typeof ENDS)[number] | 'turn';
export const gripsOf = (shape: Drawing): readonly Grip[] => (straight(shape.kind) ? ENDS : [...SIDES, 'turn']);

/** A shape as it becomes, and how far its middle went, in its own units. */
export type Pulled = { shape: Drawing; x: number; y: number };
const LEAST = 12;
const MOST = 1200;
/** The thinnest a shape is beside its length: what a picture's ratio may say. */
const THIN = 20;
const size = (value: number, most: number) => Math.round(Math.max(LEAST, Math.min(most, MOST, value)));
const turned = (x: number, y: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};
const whole = (angle: number) => ((Math.round(angle) % 360) + 360) % 360;

/**
 * A shape pulled by one of its grips, the pointer gone so far on the sheet:
 * the side or the end across from it stays where it is. `keep`: a corner keeps
 * the proportions, a line goes by steps of 15°. `most`: the page's room.
 */
export function pullShape(was: Drawing, grip: Exclude<Grip, 'turn'>, by: { x: number; y: number }, { keep = false, most = { width: MOST, height: MOST } }: { keep?: boolean; most?: { width: number; height: number } } = {}): Pulled {
  if (grip === 'start' || grip === 'end') {
    const side = grip === 'end' ? 1 : -1;
    const half = turned((side * was.width) / 2, 0, was.angle);
    const fixed = { x: -half.x, y: -half.y };
    // From the start to the end, whichever is pulled.
    const line = { x: side * (half.x + by.x - fixed.x), y: side * (half.y + by.y - fixed.y) };
    const free = (Math.atan2(line.y, line.x) * 180) / Math.PI;
    const angle = whole(keep ? Math.round(free / 15) * 15 : free);
    const width = size(Math.hypot(line.x, line.y), Math.max(most.width, most.height));
    const shape = { ...was, angle, width, height: Math.max(was.height, Math.ceil(width / THIN)) };
    const now = turned((side * width) / 2, 0, angle);
    return { shape, x: fixed.x + now.x, y: fixed.y + now.y };
  }
  const local = turned(by.x, by.y, -was.angle);
  const across = grip.includes('e') ? 1 : grip.includes('w') ? -1 : 0;
  const down = grip.includes('s') ? 1 : grip.includes('n') ? -1 : 0;
  let width = was.width + across * local.x;
  let height = was.height + down * local.y;
  if (keep && across && down) {
    const by = Math.min(Math.max(width / was.width, height / was.height, LEAST / was.width, LEAST / was.height), most.width / was.width, most.height / was.height);
    [width, height] = [was.width * by, was.height * by];
  }
  width = across ? size(width, most.width) : was.width;
  height = down ? size(height, most.height) : was.height;
  if (across) width = Math.max(width, Math.ceil(height / THIN));
  if (down) height = Math.max(height, Math.ceil(width / THIN));
  const middle = turned((across * (width - was.width)) / 2, (down * (height - was.height)) / 2, was.angle);
  return { shape: { ...was, width, height }, ...middle };
}

/** Turned about its middle, its top towards the pointer; held a little at each quarter, or by steps of 15°. */
export function turnShape(was: Drawing, pointer: { x: number; y: number }, steps = false): Drawing {
  const free = (Math.atan2(pointer.y, pointer.x) * 180) / Math.PI + 90;
  const quarter = Math.round(free / 90) * 90;
  return { ...was, angle: whole(steps ? Math.round(free / 15) * 15 : Math.abs(free - quarter) < 4 ? quarter : free) };
}

/** The width a shape changed keeps its scale at, its picture this wide before. */
export const widthAfter = (width: number, was: Drawing, now: Drawing) => (width * bounds(now).width) / bounds(was).width;
