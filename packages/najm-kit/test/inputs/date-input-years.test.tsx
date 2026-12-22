import { describe, expect, test } from "bun:test";
import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { DateInput } from "../../src/components/inputs/DateInput";
import type { DateInputProps } from "../../src/components/inputs/types";

const thisYear = new Date().getFullYear();

/** Opens the calendar and reads the years its list offers. */
const offeredYears = (props: Partial<DateInputProps> = {}) => {
  const view = render(<DateInput value={undefined} onChange={() => {}} ariaLabel="Date" {...props} />);
  fireEvent.click(view.getByRole("button", { name: "Date" }));
  return view.getAllByRole("option").map((option) => Number(option.textContent)).filter((year) => year > 1000);
};

describe("DateInput years", () => {
  test("offers the years ahead when no max is given", () => {
    const years = offeredYears();
    expect(years).toContain(thisYear + 1);
    expect(Math.max(...years)).toBe(thisYear + 10);
  });

  test("still offers the past hundred years", () => {
    expect(Math.min(...offeredYears())).toBe(thisYear - 100);
  });

  test("a max still ends the list", () => {
    expect(Math.max(...offeredYears({ max: `${thisYear}-12-31` }))).toBe(thisYear);
  });

  test("a max further ahead than the default is kept", () => {
    expect(Math.max(...offeredYears({ max: `${thisYear + 20}-12-31` }))).toBe(thisYear + 20);
  });

  test("a value beyond the default years stays in the list", () => {
    expect(offeredYears({ value: new Date(thisYear + 15, 2, 1) })).toContain(thisYear + 15);
  });

  test("a min beyond the default years leaves years to pick", () => {
    const years = offeredYears({ min: `${thisYear + 15}-03-01` });
    expect(Math.min(...years)).toBe(thisYear + 15);
    expect(years).toContain(thisYear + 16);
  });

  test("a day of next year can be picked", () => {
    let picked: unknown;
    const view = render(<DateInput value={undefined} ariaLabel="Date" onChange={(value) => { picked = value; }} />);
    fireEvent.click(view.getByRole("button", { name: "Date" }));
    const [months, years] = view.getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(years, { target: { value: String(thisYear + 1) } });
    fireEvent.change(months, { target: { value: "0" } });
    fireEvent.click(view.getAllByRole("gridcell").map((cell) => cell.querySelector("button")).find((day) => day?.textContent === "15")!);
    expect(picked).toBe(`${thisYear + 1}-01-15`);
  });
});
