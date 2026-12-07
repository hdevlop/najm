import { describe, expect, test } from "bun:test"
import { render } from "@testing-library/react"
import * as React from "react"
import { Calendar } from "../src/components/ui/calendar"
import { NajmThemeProvider } from "../src/theme/provider"

describe("Calendar theme", () => {
  test.each([
    ["dark", "scheme-dark"],
    ["light", "scheme-light"],
  ] as const)("uses the %s color scheme for native caption dropdowns", (mode, expectedClass) => {
    const { getAllByRole } = render(
      <NajmThemeProvider mode={mode}>
        <Calendar captionLayout="dropdown" />
      </NajmThemeProvider>,
    )

    const dropdowns = getAllByRole("combobox")
    expect(dropdowns).toHaveLength(2)
    for (const dropdown of dropdowns) {
      expect(dropdown.className).toContain(expectedClass)
    }
  })

  test("uses pointer cursors for interactive dates and caption dropdowns", () => {
    const { getAllByRole } = render(<Calendar captionLayout="dropdown" />)

    for (const dropdown of getAllByRole("combobox")) {
      expect(dropdown.className).toContain("cursor-pointer")
    }

    const dayButton = getAllByRole("button").find((button) => /^\d+$/.test(button.textContent?.trim() ?? ""))
    expect(dayButton).toBeDefined()
    expect(dayButton!.className).toContain("cursor-pointer")
    expect(dayButton!.className).toContain("disabled:cursor-not-allowed")
  })

  // Tailwind makes svg a block, which dropped each chevron under its month or
  // year; the label is a flex row so the chevron stays beside the text.
  test("keeps each caption dropdown chevron beside its label", () => {
    const { getAllByRole } = render(<Calendar captionLayout="dropdown" />)

    for (const dropdown of getAllByRole("combobox")) {
      const label = dropdown.parentElement!.querySelector("[aria-hidden]") as HTMLElement
      expect(label.querySelector("svg")).toBeTruthy()
      expect(label.className).toContain("inline-flex")
      expect(label.className).toContain("items-center")
    }
  })
})

// With several months, react-day-picker hides the other month's days and
// renders their cells empty. A cell sized only by its button collapsed in the
// flex week, so 1 December 2026, a Tuesday, sat under Sunday.
describe("Calendar weeks", () => {
  test.each(["single", "range"] as const)("every %s day cell keeps its width when its day is hidden", (mode) => {
    const { container } = render(
      <Calendar mode={mode} numberOfMonths={2} defaultMonth={new Date(2026, 11, 1)} showOutsideDays={false} />,
    )

    const hidden = container.querySelectorAll("td[data-hidden]")
    expect(hidden.length).toBeGreaterThan(0)
    for (const cell of container.querySelectorAll("td[role=gridcell]")) {
      expect(cell.className).toContain("size-8")
    }
    const firstWeek = container.querySelector("tbody tr")!
    expect(firstWeek.children).toHaveLength(7)
  })
})

// Like a desktop calendar: the neighbouring months' days fill the first and
// last weeks, muted and clickable, and every month has six weeks.
describe("Calendar outside days", () => {
  const dayNumbers = (row: Element) => [...row.querySelectorAll("td")].map((cell) => cell.textContent?.trim())

  test.each(["single", "range"] as const)("%s mode shows the neighbouring months' days in six weeks", (mode) => {
    const { container } = render(<Calendar mode={mode} numberOfMonths={2} defaultMonth={new Date(2026, 11, 1)} />)

    const [december, january] = [...container.querySelectorAll("table")]
    // 1 December 2026 is a Tuesday; 1 January 2027 a Friday.
    expect(dayNumbers(december.querySelector("tbody tr")!)).toEqual(["29", "30", "1", "2", "3", "4", "5"])
    expect(dayNumbers(january.querySelector("tbody tr")!)).toEqual(["27", "28", "29", "30", "31", "1", "2"])
    expect(december.querySelectorAll("tbody tr")).toHaveLength(6)
    expect(january.querySelectorAll("tbody tr")).toHaveLength(6)

    const outside = december.querySelector("td[data-outside]")!
    expect(outside.className).toContain("text-muted-foreground")
    expect(outside.querySelector("button")).toBeTruthy()
  })

  test("a calendar can still hide them", () => {
    const { container } = render(
      <Calendar numberOfMonths={2} defaultMonth={new Date(2026, 11, 1)} showOutsideDays={false} fixedWeeks={false} />,
    )
    const december = container.querySelector("table")!
    expect(december.querySelector("td[data-outside] button")).toBeNull()
    expect(december.querySelectorAll("tbody tr")).toHaveLength(5)
  })
})
