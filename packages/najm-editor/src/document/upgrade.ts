import { copyJson } from './host';
import type { Json } from './model';

/** Pure steps, each from the version it is under to the next. */
export type Steps = { readonly [from: number]: (value: Json) => Json };

/** The document's own. A step, its example in the tests and a new `SCHEMA_VERSION` come together. */
export const SCHEMA_STEPS: Steps = {};

/** A value of one version brought to a later one, a step at a time, the value itself left as it is. Null when a step is missing. */
export function upgradeJson(value: Json, from: number, to: number, steps: Steps = {}): Json | null {
  let current = copyJson(value);
  for (let version = from; version < to; version++) {
    if (!Object.hasOwn(steps, version)) return null;
    current = steps[version](current);
  }
  return current;
}
