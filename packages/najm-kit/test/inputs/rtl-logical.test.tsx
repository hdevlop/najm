import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { DateInput } from "../../src/components/inputs/DateInput";

const inputsDir = resolve(__dirname, "..", "..", "src", "components", "inputs");

// Left and right do not turn with the page: in Arabic a date sat on the left
// of its field. Inputs place, pad and align by start and end instead.
const PHYSICAL = /(?<![\w-])(?:text-left|text-right|[mp][lr]-\d|-?(?:left|right)-\d)/;

describe("inputs follow the page's direction", () => {
  test("no input places, pads or aligns by left or right", () => {
    const offenders = readdirSync(inputsDir)
      .filter((name) => name.endsWith(".tsx"))
      .flatMap((name) => readFileSync(resolve(inputsDir, name), "utf-8")
        .split(/\r?\n/)
        .flatMap((line, index) => (PHYSICAL.test(line) ? [`${name}:${index + 1}`] : [])));
    expect(offenders).toEqual([]);
  });

  test("a date sits at the start of its field, on the right in Arabic", () => {
    const { container } = render(
      <div dir="rtl"><DateInput value={new Date(2026, 11, 1)} onChange={() => {}} /></div>,
    );
    const trigger = container.querySelector("button")!;
    expect(trigger.className).toContain("text-start");
    expect(trigger.className).not.toContain("text-left");
  });
});
