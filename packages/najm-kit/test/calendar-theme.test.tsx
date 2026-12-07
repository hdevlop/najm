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
      <Calendar mode={mode} numberOfMonths={2} defaultMonth={new Date(2026, 11, 1)} />,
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
