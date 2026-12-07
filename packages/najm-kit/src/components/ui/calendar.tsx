import * as React from "react"
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react"
import { DayPicker } from "react-day-picker"
import { cn } from "../../lib/cn"
import { calendarFormatters, calendarLabels } from "../../lib/localeDates"
import { useNajmFormatContext } from "../../format/provider"
import { useNajmThemeMode } from "../../theme/provider"
import { buttonVariants } from "../Button"
import { getNajmKitLabels } from "../../lib/kitLabels"

// Every day inside a range is aria-selected, so the single-mode rule that
// fills a selected day would paint the whole range solid. In a range the two
// ends are filled and the days between sit on a tinted band that the ends'
// cells continue under their rounded corners, rounded again at a week's edge.
const rangeClassNames = {
  months: "relative flex flex-col gap-4 sm:flex-row",
  // Several months share one nav; pin its arrows beside the first and last captions.
  button_previous: cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-7 bg-transparent p-0 opacity-50 hover:opacity-100 absolute left-1 top-0 z-10"),
  button_next: cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-7 bg-transparent p-0 opacity-50 hover:opacity-100 absolute right-1 top-0 z-10"),
  day: "relative size-8 p-0 text-center text-sm focus-within:relative focus-within:z-20",
  day_button: "size-8 cursor-pointer rounded-md p-0 font-normal disabled:cursor-not-allowed",
  selected: "",
  range_start: "rounded-l-md bg-primary/15 [&>button]:bg-primary [&>button]:text-primary-foreground",
  range_end: "rounded-r-md bg-primary/15 [&>button]:bg-primary [&>button]:text-primary-foreground",
  range_middle: "bg-primary/15 text-foreground first:rounded-l-md last:rounded-r-md",
  // A fill or text color would compete with the band and the ends.
  today: "font-semibold [&>button]:underline [&>button]:underline-offset-4",
}

function Calendar(props: Record<string, any>) {
  // Like most desktop calendars, every month shows six full weeks, the
  // neighbouring months' days in muted text and still clickable: the grid
  // never starts on a gap and keeps one height as the month changes.
  // Either can be turned off per calendar.
  const { className, classNames, formatters, labels, mode = "single", showOutsideDays = true, fixedWeeks = true, ...rest } = props
  const themeMode = useNajmThemeMode()
  // Month, weekday and day labels follow the active locale when a format
  // provider is mounted; without one, react-day-picker keeps its English.
  const locale = useNajmFormatContext()?.locale
  const localeFormatters = React.useMemo(() => (locale ? calendarFormatters(locale) : undefined), [locale])
  const kitLabels = getNajmKitLabels(locale)
  const localeLabels = React.useMemo(
    () => (locale ? calendarLabels(locale, { today: kitLabels.today, selected: kitLabels.selected }) : undefined),
    [locale, kitLabels.today, kitLabels.selected],
  )
  return (
    <DayPicker
      mode={mode}
      showOutsideDays={showOutsideDays}
      fixedWeeks={fixedWeeks}
      formatters={{ ...localeFormatters, ...formatters }}
      labels={{ labelPrevious: () => kitLabels.previousMonth, labelNext: () => kitLabels.nextMonth, ...localeLabels, ...labels }}
      classNames={{
        months: "flex flex-col gap-4",
        month: "flex flex-col gap-4",
        month_caption: "flex justify-center pt-1 relative items-center w-full",
        // In a dropdown caption the label holds the chevron too. Tailwind's
        // base makes svg a block, which put the chevron under the month and
        // year; a flex row keeps it beside them.
        caption_label: "inline-flex items-center gap-1 text-sm font-medium",
        dropdowns: "relative inline-flex items-center gap-2",
        dropdown_root: "relative inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-medium text-foreground hover:bg-accent",
        dropdown: cn(
          "absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0",
          themeMode === "dark" ? "scheme-dark" : "scheme-light",
        ),
        nav: "flex items-center gap-1",
        button_previous: cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-7 bg-transparent p-0 opacity-50 hover:opacity-100 absolute left-1"),
        button_next: cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-7 bg-transparent p-0 opacity-50 hover:opacity-100 absolute right-1"),
        month_grid: "w-full border-collapse space-x-1",
        weekdays: "flex",
        weekday: "text-muted-foreground rounded-md w-8 font-normal text-[0.8rem]",
        week: "flex w-full mt-2",
        // The cell owns its width. A hidden outside day (several months shown)
        // renders an empty cell with no button; sized by its button it would
        // collapse in the flex week and slide the first days under the wrong
        // weekday.
        day: "relative size-8 p-0 text-center text-sm focus-within:relative focus-within:z-20 [&:has([aria-selected])]:bg-accent",
        day_button: "size-8 cursor-pointer p-0 font-normal aria-selected:bg-primary aria-selected:text-primary-foreground disabled:cursor-not-allowed",
        selected: "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground rounded-md",
        today: "bg-accent text-accent-foreground rounded-md",
        outside: "text-muted-foreground opacity-50",
        disabled: "text-muted-foreground opacity-50",
        hidden: "invisible",
        ...(mode === "range" ? rangeClassNames : undefined),
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation = "left" }: { className?: string; orientation?: "up" | "down" | "left" | "right" }) => {
          const Icon =
            orientation === "left"
              ? ChevronLeftIcon
              : orientation === "right"
                ? ChevronRightIcon
                : orientation === "up"
                  ? ChevronUpIcon
                  : ChevronDownIcon
          return <Icon className="size-4" />
        },
      }}
      className={cn("p-3", className)}
      {...rest}
    />
  )
}

export { Calendar }
