# Changelog

## 3.14.9 - 2026-12-22

- `DateInput` offers the next ten years when no `max` is given. With a year
  list and no end, react-day-picker stops at the current year, so in December
  an exam, a due date or an expiry date in January could not be picked. No day
  is disabled by this, a `max` still ends the list, and a `value` or `min`
  further ahead stays in reach.

## 3.14.8 - 2026-12-08

- The click that closes an open select now reaches what it was on. While a
  list is open the page takes no pointer events, so a click beside it closed
  the list and went nowhere: the button, field or other select under the
  pointer had to be clicked again. On release the press is now played again
  on the element under the pointer, so a button is clicked, a field focused
  and another select opened at once. A drag, a touch, and a press a page's
  own `onPointerDownOutside` prevents are left alone.

## 3.14.7 - 2026-12-08

- A select no longer picks an item with the release of the click that
  opened it. Radix lets that release through once the pointer has moved
  more than 10px, so a list opened under a moving pointer picked whatever
  item the release fell on. An item is now picked only by a press and
  release inside the list; keyboard and touch are unchanged.

## 3.14.6 - 2026-12-07

- Calendars show the neighbouring months' days, as a desktop calendar does.
  The first and last weeks are filled with the previous and next months'
  days in muted text, still clickable, and every month shows six weeks, so
  two months side by side have the same height and the popover keeps its
  size as the month changes. This applies to `Calendar`, `DateInput` and
  `DateRangeInput`; pass `showOutsideDays={false}` or `fixedWeeks={false}`
  to a `Calendar` to turn either off.

## 3.14.5 - 2026-12-07

- Calendar weeks line up with their weekdays when several months are shown.
  react-day-picker hides the other month's days and leaves their cells empty;
  a cell took its width from its day button, so an empty one collapsed and
  the month's first days slid under the wrong weekday (1 December 2026, a
  Tuesday, under Sunday). Day cells are now a fixed size in single and range
  mode.

## 3.14.4 - 2026-12-01

- Inputs follow the page's direction. `DateInput`, `DateRangeInput` and
  `TimeRangeInput` aligned their value with `text-left`, so on an Arabic
  (right-to-left) page the date sat on the left of its field; they align by
  start now. `BaseInput`'s icon padding, `SearchInput`'s icon,
  `PasswordInput`'s eye, `Combobox`'s check marks, `MultiSelect`'s chips and
  chevron, `RadioGroup`'s labels, `FileInput`'s name and `ColorPicker`'s
  trigger use start and end the same way. Left-to-right pages look as
  before. A test keeps left/right classes out of the inputs.

## 3.14.3 - 2026-11-21

- `NajmScroll` scrolls when it is sized by a max-height alone (`max-h-64`).
  Its viewport took `height: 100%`, which resolves to auto under such a
  host, so the viewport grew to the whole content and the host clipped it:
  `Combobox` lists showed about seven options and the rest could not be
  reached. The viewport now inherits the host's `max-height` and
  `max-width`. Hosts with a fixed or flex height are unchanged.

## 3.14.2 - 2026-11-20

- `NSheet` closes from one button in its header row, centred with the
  title: 36px, red text on a light red background. It replaces the bare
  16px corner icon, which was hard to find and to tap on a phone and could
  run into a long title. Screens that placed something at the sheet's top
  end corner should check it no longer needs to keep clear of the old icon.
- `NSheet` is capped at the viewport width instead of `95vw`, so a phone
  gets the full width rather than a sliver of page beside the sheet.
- `SheetContent` takes `showClose` (default `true`); a content that places
  its own `SheetClose` turns the corner button off.

## 3.14.1 - 2026-11-15

- `Badge` honors `variant` again. With no `color`, the badge fell back to the
  primary color, so `variant="success" | "warning" | "destructive" |
  "outline" | "secondary"` all rendered as a solid primary badge. An explicit
  tone variant now gets its own classes; `default`, recipe aliases such as
  `primary`, and badges with a `color` look as before. Check screens that
  relied on the old look.
- `NSkeleton` and `Skeleton` use `bg-muted` instead of `bg-accent`. Accent
  presets tint `--accent`, which painted loading blocks in the brand color.
- `NStatusBreakdown` draws no bar for a zero value; `minimumVisiblePercent`
  applies to non-zero values only.

## 3.14.0 - 2026-11-14

- Long press and double tap on cards, for phones as well as desktops.
  `NCard` takes `onLongPress` and `onDoubleClick`; `NTable` takes
  `onRowLongPress(row, event)` and `onRowDoubleClick(row, event)` for every
  card in card view, whether the table or the app draws the card, and
  `onRowDoubleClick` for a table row's mouse double-click. A long press is a
  finger held still for 500 ms (moving 10 px is a scroll and cancels it); a
  double tap is two taps within 300 ms in one place, and a mouse double-click
  counts too. The click that ends a long press and the second tap's click are
  swallowed, Android's own long-press menu is suppressed under the press, and
  iOS shows no callout or text selection. A card that reads double taps opts
  out of double-tap zoom. Fields, buttons, links and the card's own checkbox
  and row menu keep their press.
- `usePressGestures(options)` is the hook behind them, for any element:
  `onLongPress`, `onDoubleTap`, `longPressMs`, `doubleTapMs`,
  `moveTolerance`, `haptics` (a short vibration, on by default),
  `mouseLongPress`, `ignore` (`PRESS_GESTURE_IGNORE` by default) and
  `disabled`. Spread the handlers and `style` it returns onto the element.

## 3.13.0 - 2026-11-07

- `TimeRangeInput` (and `FormInput type="timeRange"`): a start and an end time
  in one field. The trigger reads "08:30 – 09:30" with the length beside it;
  its popover lists the start and end times side by side, offers the usual
  lengths as one click (`durations`), and clears both (`clearable`). A new
  start keeps a later end or sets one `defaultDuration` after, so the value
  holds both times or neither; ends at or before the start are disabled.
  `step`, `min` and `max` set the times offered. A stored "08:30:00" reads as
  "08:30". `formatTimeRangeDuration` writes a length as "1h30" or "45 min".
  Its labels follow the format locale (English, French, Arabic, Spanish).
- `NTable` honours a column's defined `size` in the loaded table, not only in
  its skeleton: the header cell takes that width under the fixed layout, and
  columns without one share the rest. Before, every column shared the width
  equally and the columns jumped when the rows arrived.

## 3.12.0 - 2026-11-05

- `NStatCardSkeleton` has the shape of the `NStatCard` it stands in for: the
  same card surface, padding (p-2, p-3, p-4 by breakpoint), icon box and line
  type. It was a padded three-line card about twice as tall, so a row of stat
  cards shrank when its figures arrived. It takes `subtext` for a card with a
  hint line, and `bordered` and `className`; a loading `NStatCard` passes its
  own `subtext` and `bordered`.

## 3.11.1 - 2026-11-05

- `NAvatar` no longer sets `aria-busy` while its image loads. The image loads
  lazily, so a photo below the screen is not requested until it is scrolled
  to, and the mark stayed on for good: assistive technology was told a
  finished list was still loading, and page-ready checks never settled. The
  neutral box is the visual cue; the image's alt names the person.

## 3.11.0 - 2026-11-02

- `WizardForm` takes `freeNavigation`: every step opens from the header, for a
  form whose values are already complete, such as an edit. Off by default.
  Steps skipped this way are checked by the full `schema` on submit, which
  reopens the first step with an error, so that schema must hold every rule
  the step schemas do.

## 3.10.0 - 2026-11-01

- NTable Export offers JSON (.json) beside Excel and CSV; the default
  `exportFormats` is now `["xlsx", "csv", "json"]`. Like CSV it keeps field
  names and each column's `exportValue`, writing one object per row with dotted
  fields nested, so the table's own JSON import reads it back.
- New `exportJson` toolbar label (`common.table.exportJson`).

## 3.9.0 - 2026-11-01

- NTable Export offers Excel (.xlsx) and CSV (.csv). The workbook is written
  with `xlsx-manager`, loaded only when someone exports. It has a bold, frozen,
  filterable header row, typed numbers, booleans and dates, fitted column
  widths, and a right-to-left sheet on an RTL page. Text is stored as text, so
  no formula can run.
- `exportFormats` picks the offered formats (default `["xlsx", "csv"]`); one
  format exports directly without a menu. `onExport` still replaces the whole
  workflow.
- `exportTitle` names the file, the sheet and the printed heading. Files were
  always `table.csv`.
- XLSX and print use column labels (`meta.exportHeader`, else a string
  `header`). CSV keeps field names so Import reads it back.
- Column `meta.export: false` leaves a column out, and
  `meta.exportValue(value, row)` sets what it exports, in every format.
- Print keeps the page's `dir` and `lang`, and shows dates in the reader's
  language.
- New `exportXlsx` and `exportCsv` toolbar labels (`common.table.exportXlsx`,
  `common.table.exportCsv`).
- Fixed: CSV dates are ISO text, not quoted JSON. A download's object URL now
  lives 40s, so Chrome no longer saves a workbook under the blob's UUID.

## 3.8.0 - 2026-10-29

- `DateRangeInput`: a popover calendar showing two months side by side
  (stacked on a narrow screen). The first click anchors the range, hovering
  previews it, and the second click commits `{ from, to }` as `"yyyy-MM-dd"`
  with the earlier day first; closing after one click keeps the stored range.
  `min`/`max` bound it as in `DateInput`; `numberOfMonths` defaults to 2.
- NForm `FormInput type="dateRange"` binds it and names the trigger from its
  form label.
- `Calendar` in range mode fills the two ends on a tinted band, rounded at a
  week's edge. Single mode is unchanged.
- New `pickDateRange` kit label in en, fr, ar and es.

## 3.7.1 - 2026-10-26

- NTable's default rows-per-page choices now include 100, 200 and 500 alongside
  10, 20, 30, 40 and 50. Explicit `pageSizeOptions` still override the defaults.

## 3.7.0 - 2026-10-19

- Publish the validated `3.7.0-offline.0` UI runtime as a regular release through
  npm's default channel. Runtime implementation is unchanged.

## 3.7.0-offline.0 - 2026-10-19

- `NajmKitProvider` accepts `uiRuntime` with host language, theme and time-zone
  persistence callbacks. This mode mounts without a Next router while keeping
  the same UI, i18n, formatting, branding and table state owners. Omitting the
  option preserves Next preference endpoints and refresh behavior.
- Runtime callback updates retain child drafts and preference state. Callback
  failures reach their setter caller; this does not add rollback to the
  existing optimistic preference updates.

## 3.6.3 - 2026-10-18

- A table filter that matches nothing shows the filtered-empty state
  (`renderFilteredEmpty`, else the default "no results" state) in card and
  table views. With the table's own search, text or select filters, cards
  rendered an empty grid with "page 1 of 0" and the table a bare "No results."
  row; only a caller passing `isFilteredEmpty` got the state. The filters
  stay on screen to be cleared.
- `WizardForm` keeps what was typed on a step when leaving it by Previous or
  the step header. Only Next saved it, so going back and forward again
  emptied the step. The draft is kept unvalidated: the step and the final
  schema still refuse invalid values.

## 3.6.2 - 2026-10-18

- Built-in control names follow the format provider's locale (en, fr, ar,
  es) instead of staying English: the table's select-all and row checkboxes,
  a date field's placeholder when the app passes none ("Pick a date"), and a
  repeated form item's delete button ("Remove …"). English is unchanged, and a
  passed placeholder still wins.
- The table settings trigger (view and column menu) is a focusable button
  that Enter, Space and ArrowDown open; it had no role or tab stop.
- `ComboboxInput` without `ariaLabel` is named by its placeholder, as
  `SelectInput` already is.
- Choosing a day in `DateInput` closes the calendar.

## 3.6.1 - 2026-10-17

- An empty `DateInput` value (a form field's `""`) no longer crashes the
  page when the calendar opens. 3.6.0 opened the calendar on it as Invalid
  Date and the caption threw "Invalid time value". Empty and unparseable
  values, `min` and `max` included, read as no date.

## 3.6.0 - 2026-10-17

- `DateInput` (and `FormInput type="date"`) takes `min` and `max` as
  "yyyy-MM-dd". Days outside them are disabled, the month and year dropdowns
  stop at them, and the calendar opens on the first allowed month when today
  lies outside.
- The calendar opens on the selected value's month; it opened on the current
  month whatever the value.

## 3.5.5 - 2026-10-17

- Calendar day buttons, the month grid and weekday headers are named in the
  active format locale ("lundi 1 juin 2026", "juin 2026"); DayPicker's own
  labels were English under a localized caption. "Today" and "selected" come
  from the kit labels in `en`, `fr`, `ar` and `es`.

## 3.5.4 - 2026-10-17

- A `FormInput` select with a form label and no placeholder is named by its
  label; it was announced as "Select". A placeholder still names it, as
  before, and an explicit `ariaLabel` still wins.
- A select's chosen value is announced: the transparent trigger now carries
  the selected label, which only the decorative box above it displayed.
- The generic select name and the phone input's country button ("Country
  selector" upstream) follow the active format locale.

## 3.5.3 - 2026-10-17

- Icon-only controls are named in the active format locale (`en`, `fr`, `ar`,
  `es`) instead of always in English: the dialog and sheet close buttons, the
  page header's sidebar trigger, the sidebar's menu and collapse buttons, and
  the calendar's previous/next month buttons. A label the app passes still
  wins; without a format provider they stay English.
- The closed mobile sidebar drawer is inert. It was only moved off-screen, so
  its links stayed in the tab order and the accessibility tree.
- The French and Spanish location labels are spelled with their accents
  ("Sélectionner sur la carte", "Seleccionar ubicación en el mapa", ...).

## 3.5.2 - 2026-10-14

- `DynamicArray` shows an error set on the list itself, such as "at least one
  fee is required", under the list, and outlines the empty state. Such an
  error belongs to no item, so nothing showed it and a wizard whose last step
  failed only that rule refused to submit with nothing on screen.
- `WizardForm`'s step area reaches into the dialog gutter by the padding it
  adds back, so its overlay scrollbar no longer covers the right edge of the
  fields.
- The calendar's month and year dropdowns keep their chevron beside the label;
  Tailwind's block `svg` had pushed it underneath.
- `NDeleteDialog` exposes its title as one heading. The hidden dialog title
  and the visible heading used to give screen readers two.
- `NTable`'s desktop buttons stay on the first row when the filters wrap onto
  a second, instead of being centred between the two.

## 3.5.1 - 2026-10-14

- On phones, `NTable`'s first filter stays on the same row as the toolbar
  buttons while there are at most three of them (filters menu, actions, add),
  as with `toolbarActionDisplay="settings"`. It takes a row of its own only
  past three; before, any data action pushed it onto its own row.

## 3.5.0 - 2026-10-13

- `NTable`'s import dialog is redesigned: a drag-and-drop zone that also opens
  the file picker, a card for the chosen file with its size, row count and a
  remove button, an error panel, and a compact preview table with a sticky
  header. The zone shrinks once a file is chosen and the confirm button shows
  a spinner while `onDataChange` runs.
- `NTable` takes `importColumns`, the field names an import accepts, shown as
  chips in the dialog until a file is chosen.
- New toolbar labels `importDrop`, `importRemove`, `importColumns` and
  `importRowCount(count)`, read from `common.table.*` by `buildToolbarLabels`
  and falling back to English when missing.

## 3.4.0 - 2026-10-13

- `NTable` takes `toolbarActionDisplay="settings"`. Export, Import and Print
  move into the table settings menu, below View and Columns, and the toolbar
  shows no separate action buttons and no Table actions button. The settings
  trigger becomes a gear in this mode; other modes keep the sliders icon.
  Below `md`, where the settings menu is hidden, one gear opens the same
  actions. Right-clicking the toolbar or a column header still opens them.

## 3.3.0 - 2026-10-13

- `NTable`'s built-in Import accepts `.xlsx` alongside CSV and JSON. It previews
  the first worksheet using its first row as headers, skips empty rows, preserves
  text, numbers and booleans, and converts date cells to ISO strings. The reader
  loads only for Excel uploads; `onDataChange` and custom `onImport` are unchanged.

## 3.2.3 - 2026-10-11

- `NTable` loading filters retain their input borders and design radii
  around an inner placeholder. Settings, Add, toolbar actions, and
  menu buttons also show matching, non-focusable skeletons on initial load,
  with the same desktop and mobile dimensions as the loaded controls.
  Refreshes keep the real controls visible.

## 3.2.2 - 2026-10-11

- `NTable` shows skeletons for its filters during the initial load, inside the
  existing desktop and mobile wrappers so widths, wrapping and header height
  stay stable. Refreshes keep the real filters and their values visible.

## 3.2.1 - 2026-10-11

- `NAvatar` shows a neutral background while its image loads, reserving name
  fallbacks for missing images or failed source chains. Switching table views
  or pages no longer flashes colored name circles. Cached images are revealed
  before paint without an animation; lazy loading and native events are retained.

## 3.2.0 - 2026-10-09

- `NTable` takes `mobileList`, also settable for every table through
  `tableDefaults` (`NTableDefaults.mobileList`). Below `lg` the table becomes
  one card list that shows 12 rows and reveals 12 more each time the end
  scrolls into view, with no page bar or view toggle. Filters, search,
  sorting and selection still cover every row, and a new sort or filter
  starts again from the first batch. A table without `renderCard` shows each
  visible column as a label and its value (`NTableCellCard`), and editable
  columns stay editable in place. Server-paged tables and the JSON and files
  views are unchanged. Off by default.
- `NScrollContinuation` is exported: a sentinel that calls `loadMore` when the
  end of a list scrolls into view, observing the nearest ancestor that
  actually scrolls.
- `filterNavItems(items, canSee, strip)` keeps the sidebar entries a viewer
  may open and drops groups left empty. `isNavItemActiveOrNested` is an
  `isActive` for `NSidebar` that keeps an entry active on the pages under it.
- `najm-kit/next` exports `NSidebarNextLink`, a `linkComponent` for
  `NSidebar` built on `next/link`. Clicking the entry for the page already
  open does nothing, and the links are not prefetched.
- Fixed: a table whose `pagination`, `mode`, `rowSelection`, `expanded` or
  `sorting` became controlled after it mounted kept treating it as
  uncontrolled. A server-rendered page hydrates at desktop width before a
  phone hands over its own pagination, so automatic sizing overwrote the
  controlled page size and rendered every row.

## 3.1.2 - 2026-10-08

- `NTable` no longer fails to hydrate on phones. Its first render read
  `matchMedia`, so a phone rendered the card layout over the server's table
  layout and React discarded the server HTML with a hydration error. The
  viewport is now read through `useMediaQuery`: the hydration render uses the
  server snapshot and the phone switches to cards on the render after it.
  `responsiveSkeleton` is no longer needed to avoid the mismatch.
- The `headerSlot` wrapper is capped at the header's width and wraps its
  content. It was `shrink-0`, so a slot wider than a phone ran off the screen.

## 3.1.1 - 2026-10-06

- A cleared `FormInput type="number"` now stays empty and holds `null`. React
  Hook Form cannot keep `undefined` in a registered field: it restores the
  default on the next render, so the 3.1.0 change never reached a form. A
  field that started with a value filled itself in again when erased, and the
  next digit was appended to the old value ("200" then "5" read "2005").
  Contrary to the 3.1.0 note, a cleared form field never held `undefined`.
  Schemas that accept an empty optional number must now accept `null`
  (`.nullable()`, or a preprocess that maps `null` to `undefined`); a required
  one rejects it as before. `NumberInput` used on its own still reports
  `undefined`.

## 3.1.0 - 2026-10-06

- `NumberInput` reports `undefined` when the field is emptied, instead of
  `Number("")`, which is 0. A cleared field used to show "0", so the next digit
  read "05"; a half-typed "-" was also replaced with "0". `onChange` is typed
  `(value: number | undefined) => void` and `value` accepts `undefined`, which
  is a type change for code that uses `NumberInput` directly. Through
  `FormInput`, a cleared number field now holds `undefined`: optional schema
  fields omit it rather than receive 0.

## 3.0.0 - 2026-10-04

- Breaking for optional Next consumers: require patched Next ^15.5.24 || ^16.3.6 instead of older Next releases.
- Preserve existing React UI exports and Tailwind/CSS contracts.
- Expose the confirmation dialog close-focus callback so menu-triggered confirmations can restore focus correctly.

## 2.16.16 - 2026-10-03

- `NTable` supports `onExport`, `onImport`, and `onPrint` actions as icon
  buttons, a header menu, or both through `toolbarActionDisplay`. Right-click
  the toolbar or column headers to open the menu; `menu.header` supplies custom
  items. Import stays accessible on empty tables. Labels inherit table defaults
  and `common.table` translations, with English fallbacks for missing keys.
- Enable `dataActions` per table or in `NTableDefaultsProvider` for default CSV
  export, previewed CSV/JSON import, and browser printing without handlers.
  Import replaces local displayed rows after confirmation; `onDataChange` lets
  the app validate/save rows instead. Existing action callbacks override defaults.
- `showExportButton`, `showImportButton`, and `showPrintButton` control individual
  actions in the toolbar and default header menu. True enables a default action;
  false hides it even when callbacks or shared defaults enable it.
- The mounted playground Table page now includes a data-actions example and
  desktop/mobile Playwright acceptance. When data actions are enabled on mobile,
  the primary filter occupies its own row so the action buttons cannot crowd it.

## 2.16.15 - 2026-10-02

- `DateInput` labels its value in the active locale ("1 octobre 2026")
  instead of date-fns' English "October 1st, 2026", and `Calendar` names
  months, weekdays and days in it too. Both read the locale from
  `NajmFormatProvider` (mounted by `NajmAppProvider`); without one they keep
  the English output. Formatters passed to `Calendar` still win.

## 2.16.14 - 2026-09-30

- Row actions are translatable: `NTableToolbarLabels` gains `rowActions`,
  `rowView`, `rowEdit`, `rowDelete` and `actionsColumn`, read from
  `common.table.*` by the provider like the other toolbar labels. They cover
  the row menu, the row and card menu buttons' names, the action buttons and
  the actions column header. A catalog without these keys keeps the English
  instead of rendering the key. `NDataCardShell` still renders outside an
  `NTable`.

## 2.16.13 - 2026-09-30

- `useEntityCRUD` failure toasts now show the reason a 4xx response states
  instead of "Something went wrong" when that reason is not a catalog key; a
  guard's bare "Forbidden" reads as the feedback "Access denied". A 5xx or
  status-less error still shows the generic title, now translated through the
  feedback labels, because its message can carry server internals.
- `NPageHeader` sizes its controls column to its content below the mobile
  breakpoint, so wide actions no longer cover the centered title; the title
  truncates instead.

## 2.16.12 - 2026-09-23

- Collapsed `NSidebar` items now show their label on hover or focus. Groups show
  their navigable children in the same popover, including in right-to-left layouts.

## 2.16.11 - 2026-09-23

- Fixed `DateInput` rendering its selected date at the inherited body size
  (16px) instead of the 14px used by text, select and combobox fields. Long
  dates now truncate rather than pushing the calendar icon out of the field.

## 2.16.10 - 2026-09-21

- Added `NTable.onCellClick(row, columnId, event)` for table-view data cells.
  Cell clicks remain distinct from `onRowClick` and expose the resolved TanStack
  column ID to application handlers.

## 2.16.9 - 2026-09-20

- Added shared currency select choices and codes to the root and server entry
  points for applications with institution-selected currency.
- Added the time zones previously offered by School to Najm's canonical
  `TimeZoneInput` and preference list.

## 2.16.7 - 2026-09-20

- Added reusable lifecycle and school-related badge status labels in English,
  French, Arabic, and Spanish, with matching semantic colors.
- Resolved camelCase application catalog keys for snake_case badge statuses,
  and normalized camelCase status values consistently for labels and colors.

## 2.16.4 - 2026-09-18

- Widened the notification and language command callbacks from `Promise<void>`
  to `void | Promise<unknown>` (exported as `NNotifyCommandResult`). React
  Query's `mutateAsync` resolves with the mutation's result, which is not
  assignable to `Promise<void>`, so 2.16.3 forced every consumer to wrap every
  command in an async arrow that discarded the value. Existing callbacks stay
  valid; only the accepted set widens.

## 2.16.3 - 2026-09-18

- Added the notification menu every Najm dashboard was rebuilding: flat
  `NNotifyRoot`, `NNotifyTrigger`, `NNotifyContent`, `NNotifyHeader`,
  `NNotifyList`, `NNotifyItem` and `NNotifyFooter`, plus one `NNotifyMenu`
  preset for the common list-with-read-button workflow. There is no namespace
  object; the parts are ordinary named exports.
- Added the shared page-header controls: `NGlobalActions`, `NLanguageMenu`,
  `NThemeToggle` and `NFullscreenToggle`.
- Applications keep what is theirs. The package takes normalized
  `NNotifyItemData`, translated `NNotifyLabels` and callbacks; it never imports
  a router, a query client, an API client or a topic registry, and it emits no
  product copy for a failure.
- Every command prop is awaited, tracks its own pending state, accepts an
  application-owned pending flag and refuses a repeated click. A rejected
  command reports through `onError(error, action)` and never fakes completion:
  a failed mark-read does not navigate and does not close the menu.
- `NNotifyContent` renders nothing while the menu is closed, so a connected
  child can own the preview query and refetch on every open.
- Badge counts hide at zero, localize 1-99 and cap at `99+`; digits follow the
  `locale` prop or the document language, and `formatCount` replaces the rule.
  `formatNotifyCount` and `formatNotifyTime` are exported for consumers that
  need the same rule outside the menu.
- New runtime dependency: `screenfull@^6.0.2`, for `NFullscreenToggle`. It is
  SSR-safe, and the control disables itself where the API is unavailable
  instead of doing nothing.

## 2.16.0 - 2026-09-18

- `<NBadge status="…" />` now ships the whole status presentation. The packaged
  vocabulary gains the lifecycle, payment and attendance tokens both Najm
  applications were mapping themselves — `present`, `absent`, `late`, `partial`,
  `partially_paid`, `pending_funding`, `overdue`, `unpaid`, `ended`, `error`,
  `info`, `warning` and `success` — and every packaged status now has an
  English, French, Arabic and Spanish label.
- Added a conventional catalog lookup: a `status.<token>` entry in the
  application’s catalog wins over the packaged label, so an application whose
  catalog already follows that shape needs no token-to-key map at all. The
  prefix is configurable through `badgeDefaults.statusKeyPrefix`, and `""`
  switches the convention off.
- `NajmKitProvider` now supplies the active language to badges alongside `t`,
  so a language switch relabels them without a remount. `NajmUIProvider` takes
  the same value as a `language` prop for applications that mount it directly.
- A catalog key that resolves to nothing now falls through to the packaged
  label instead of rendering the key itself.
- Added `formatStatusLabel`, `findStatusLabel`, `findPackagedStatusLabel`,
  `resolveStatusLabelLanguage` and `NAJM_STATUS_LABELS` to the server-safe
  `najm-kit/format` entry, so plain text and badges resolve identically.
- **Behavior change:** soft and pill are now the defaults for a *status* badge.
  Content badges such as `<NBadge>Beta</NBadge>` are unaffected, and an explicit
  or provider `look`/`shape` still wins. An application that wants the previous
  appearance sets `badgeDefaults={{ look: 'solid', shape: 'default' }}`.

## 2.15.3 - 2026-09-17

- `NajmKitProvider` now consumes optional `snapshot.app` display defaults.
  Explicit currency wins, followed by institution-resolved preference currency
  and then the app default; persisted branding still wins over the app-name fallback.

## 2.15.2 - 2026-09-17

- Installed the map adapter loaders with Kit so the automatic app provider can
  remain runtime-lazy while Leaflet-only, Google-only, and map-free Next builds
  all resolve the complete provider graph without undeclared peer packages.

## 2.15.1 - 2026-09-17

- Neutralized the shared location selected/not-selected copy in English,
  French, Arabic, and Spanish so domain wording stays in feature controls.

## 2.15.0 - 2026-09-15

- Added the unambiguous `NajmKitProvider`, `NajmKitProviderProps`, and
  `NajmKitSnapshot` names. Existing `NajmAppProvider` names remain deprecated
  aliases to the same implementation and context identity.
- Added a structural `snapshot` prop to `NajmAppProvider`, allowing consumers
  to seed language, theme, time zone, design, and branding without unpacking
  the standard server UI snapshot into five separate props.

## 2.14.0 - 2026-09-13

- Added valid-first ordered preference resolution, institution-owned currency,
  paired POST/DELETE preference routes, and best-effort logout cleanup to the
  pure `najm-kit/server` entry.
- Added separate Google provider-selection metadata for location values. Manual
  address edits clear stale Place IDs while preserving the last complete
  coordinate pair; provider-neutral consumers keep the original value shape.
- Added complete shared location-label catalogs for English, French, Arabic,
  and Spanish, with regional-language resolution and app overrides.

## 2.13.1 - 2026-09-12

- Added a Leaflet-only runtime provider subpath so Leaflet consumers do not
  need to install or resolve the optional Google Maps loader.

## 2.13.0 - 2026-09-12

- Added `najm-kit/location/runtime`, a client-only provider that turns a
  serializable runtime configuration into a lazily loaded Leaflet or Google
  map adapter while keeping geocoder and privacy policy application-owned.

## 2.12.1 - 2026-09-11

- Raised the location picker dialog and its overlay above parent Najm dialogs,
  so it remains interactive when opened from a wizard or other modal form.

## 2.12.0 - 2026-09-11

- Added a provider-neutral composite location field with transactional
  address/pin editing, accessible responsive dialog behavior, and React Hook
  Form integration.
- Added isolated optional Leaflet and Google Maps adapter subpaths, including
  package-owned marker rendering and optional provider-supplied geocoding.
- Added the location-picker manual acceptance page to the Najm playground.

## 2.11.23 - 2026-09-11

- Made the `WizardForm` footer surface transparent by default instead of
  `bg-background/95` with `backdrop-blur`. Consumers can still override it
  through `classNames.footer`.

## 2.11.22 - 2026-09-11

- Allowed destructive dialogs to render a caller-supplied title, wrap and
  center long item names, and use a transparent destructive-outline cancel
  action.
- Made native calendar caption dropdowns follow the resolved light or dark
  theme and clarified pointer feedback for enabled and disabled dates.

## 2.11.21 - 2026-09-09

- Added first-visit browser-language negotiation to `defineNajmPreferences`.
  Applications can pass the raw `Accept-Language` header to `resolve`; explicit
  cookies and account fallbacks retain priority, while quality weights and
  regional language tags are matched against the configured catalog.

## 2.11.19 - 2026-09-06

- Made native calendar month and year dropdowns follow the resolved Najm light
  or dark theme instead of opening with the browser's light color scheme.
- Added pointer cursors to interactive calendar days while retaining the
  not-allowed cursor for disabled dates.

## 2.11.18 - 2026-09-06

- Added a resolved-state render-prop form of `NSidebar.footer`, matching the
  existing logo contract. Custom footers now receive the actual desktop
  collapsed state, including `autoCollapseAt`, while mobile drawers receive
  their expanded state. `NAppShell.sidebarFooter` forwards the same contract.
- Centered built-in footer and footer-collapse icons with the same border-aware
  rail inset as navigation items.

## 2.11.17 - 2026-09-05

- Added an `i18n` definition prop to `NajmAppProvider`, deriving translations,
  fallback behavior, locale tags, and writing directions from one shared
  declaration while preserving explicit prop overrides. Server Components can
  pass the new serializable `definition.snapshot` from `najm-i18n@2.1.2`.

## 2.11.16 - 2026-09-04

- `NBrandingPayload` accepts a `slots` registry, so `NajmAppProvider` takes what
  `najm-theme`'s `loadServerBranding()` returned as `initialBranding` unchanged
  instead of renaming `sidebarLogoExpanded` and `sidebarLogoCollapsed` at the
  call site. Structural — the kit still does not depend on `najm-theme`.
  Precedence is explicit marks, then flat payload fields, then slots, and only
  the two sidebar keys are read: an auth logo, a hero, and a consumer's own
  slots stay out of the context the sidebar sees.

## 2.11.15 - 2026-09-04

- Fixed `ComboboxInput` keyboard interaction. Enter and Space now open its
  focusable trigger, and Enter commits the active filtered result instead of
  doing nothing when the previously active CmdK item was filtered out. Disabled
  comboboxes remain non-activatable.

## 2.11.14 - 2026-09-04

- Added `defineNajmPreferences` to `najm-kit/server`: the language, theme, and
  time-zone cookie contract every Najm application otherwise hand-writes across
  three route handlers and a root layout. `handlers.language`, `handlers.theme`,
  and `handlers.timeZone` export directly as Next.js `POST` handlers, and
  `resolve(cookieStore, { languageFallback })` seeds the root layout. Pure Web
  `Request`/`Response` and a structural cookie reader — no React, no Next import.
- Made it convention-first. A new application passes `{ i18n }` and nothing
  else: `light` default theme, `light | dark` the only accepted modes, `UTC`
  default zone, the canonical `TimeZoneInput` zones, `najm-ui-*` cookie names,
  and `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000` cookies are all
  defaults. Applications with published cookie names or another product default
  override only those keys. No consumer-side theme guard or normalizer.
- Fixed the time-zone contract having two sources of truth. `TimeZoneInput`'s
  values moved out of the component into `NAJM_TIME_ZONES`, a pure module now
  read by the input, the resolver, and the POST handler alike, so a zone the
  control offers can no longer be rejected by server validation. Applications
  that pass custom `items` pass the same values as `timeZones`.
- Exported `NAJM_TIME_ZONES`, `NAJM_DEFAULT_TIME_ZONE`, `NajmTimeZone`, and
  `NajmMode` from `najm-kit/server`, plus `NajmPreferenceLanguage<T>` and
  `NajmPreferenceTimeZone<T>` inferred from a configured definition, so
  consumers declare no language, theme, or time-zone alias of their own.
- Validated before normalizing in every handler: an unsupported value is a
  `400` with a generic message and no `Set-Cookie`, never the default silently
  written into a cookie. Malformed JSON, a non-object body, and a missing field
  answer the same way, and no request content reaches the response.

## 2.11.13 - 2026-09-04

- Fixed the documented `common.feedback.<field>` convention so all shared
  loading, empty, error, forbidden, and not-found states resolve localized
  labels without an application-owned `feedbackDefaults` key map. Missing
  convention keys still fall back to the packaged English labels.
- Forwarded Najm i18n's missing-key fallback and language-direction resolver
  through `NajmAppProvider`, keeping language changes reactive for partial
  catalogs and non-Arabic RTL languages.

## 2.11.10 - 2026-09-03

- Fixed the selected numbered `NTable` pagination button inheriting the regular
  foreground colour over its filled primary style. The active page now keeps
  the primary button foreground token, which is white in the light theme.
- Fixed focused invalid inputs combining a destructive border with the normal
  theme focus colour. `BaseInput` now keeps the visible keyboard-focus ring but
  colours it from the destructive token for both directly focused composite
  controls and wrappers whose child has `:focus-visible`.
- Made the desktop and mobile sidebar use logical inline edges, spacing, border
  utilities, chevrons, and drag direction so the complete rail behaves
  correctly in both LTR and RTL layouts.

## 2.11.9 - 2026-08-30

- Fixed card grids that paginate client-side rendering their entire dataset on
  one page. `useTable` pinned an uncontrolled paged card list to `data.length`,
  a branch that predates the container measurement added in 2.2.0 and was never
  reconciled with it: `calculatedCardPageSize` was measured and published, but
  only ever applied to a server-paginated grid. A 500-row list rendered 500
  cards on page one, reported a single page, and showed 500 as the current
  Rows/page value. The measured size is now applied to an uncontrolled card grid
  too, through the guards that already keep a server-paginated one stable —
  geometry bucketing, the per-container report budget, and the deferral until
  real cards have been measured. That loop is a property of the measurement
  rather than of fetching: page size decides which cards render, and rendered
  cards are what card height is measured from. Rendering every supplied row
  stays the behavior wherever there is nothing to measure against, so
  `dynamicHeight={false}` and a container that has not yet reported a layout are
  unchanged, and a controlled `pagination` prop or an explicit Rows/page choice
  still wins.

## 2.11.8 - 2026-08-28

- Fixed `NContextMenu` leaving keyboard focus on its opener after the menu
  appeared. The first enabled action now receives focus, disabled actions are
  skipped, Arrow Up/Down wrap, Home/End jump to the bounds, Tab dismisses the
  menu, and Escape restores focus to the opener. Focused actions also receive
  the same visual treatment as hovered actions.

## 2.11.7 - 2026-08-17

- Fixed date, combobox, and multiselect `FormInput` controls reaching the
  accessibility tree with no accessible name. These types render their trigger
  as a styled `div`, so the `<label for>` that `FormControl` wires up pointed at
  a non-labelable element and named nothing: screen readers announced an unnamed
  control, and `getByRole(..., { name })` could not resolve one. The form label
  now becomes the trigger's `aria-label`, and `DateInput` and `ComboboxInput`
  accept an explicit `ariaLabel` to override it. `select` keeps naming itself
  from `ariaLabel || placeholder`; renaming it would break consumers that select
  it by placeholder today.
- Fixed `DateInput` rendering its popover trigger as a `div`. Radix only merges
  trigger props onto the child, so the control had no role, no tab stop, and no
  keyboard activation — it was unreachable without a mouse. It is now a real
  `<button type="button">`, which also keeps it from submitting the surrounding
  form when the calendar opens.

## 2.11.6 - 2026-08-15

- Fixed `FormInput` dropping React Hook Form's native field binding for text,
  number, password, textarea, and time controls. These controls now forward
  their field name, composed blur handler, and focus ref to the actual native
  element, preserving browser form semantics, touched-state tracking, and
  programmatic focus without changing composite-control contracts.

## 2.11.5 - 2026-08-14

- Fixed numbered lists staying on an invalid final page after a deletion or
  another mutation reduced the server total. Paged lists now clamp before
  slicing their row buffer, render the previous valid page immediately, and
  reconcile the controlled pagination state without showing a false empty
  state. A genuinely empty result still remains on page one.
- Fixed panel feedback states stretching their icon, copy, and action across
  separate grid rows in tall table and dialog bodies. Panel content now stays
  together in one centered vertical stack with consistent spacing.

## 2.11.4 - 2026-08-12

- Fixed server-paginated card grids briefly rendering at a placeholder-derived
  page size before correcting to the real card height. Card mode now waits for
  real rows and publishes the measured fit before their first paint; fixed-row
  table sizing remains immediate during loading.

## 2.11.3 - 2026-08-12

- Fixed `NTable` replacing or clipping an explicit Rows/page choice when
  `dynamicHeight` was enabled. Automatic fit sizing still owns the initial page
  size; after the reader chooses a value, the table preserves it and scrolls
  its bounded body when the requested rows exceed the measured fit.

## 2.11.2 - 2026-08-11

- Fixed `PasswordInput` forwarding native input attributes such as generated
  form IDs and ARIA metadata to the actual `<input>`, restoring programmatic
  label association for assistive technology and browser automation.

## 2.11.1 - 2026-08-11

- Fixed `NajmThemeProvider` precedence so an explicit runtime `mode` overrides
  a preset stored in the design config. An explicit `preset` prop still wins,
  allowing deliberately fixed-preset subtrees without producing mixed light
  and dark application surfaces.

## 2.11.0 - 2026-08-10

- Gave every keyboard-focusable primitive a visible focus ring, from one shared
  source: `focusRingClasses` and `focusRingWithinClasses`, exported from the
  root barrel so consumers stop hand-rolling app-level focus CSS. `TabsContent`
  is keyboard-focusable (Radix sets `tabIndex={0}`) and previously showed no
  indicator at all; `CollapsibleTrigger` now carries its own ring rather than
  relying on whatever it wraps. `BaseInput` paints the ring on the wrapper via
  `has-[:focus-visible]:`, which is what finally gives `NumberInput` and the
  multi-select trigger an indicator — both suppress the inner control's ring,
  so focusing the child element used to change only the border colour.
- Fixed `Dialog` focus restoration. The opener is captured in
  `onOpenAutoFocus` and refocused on close when focus would otherwise land on
  `<body>`, so dismissing a dialog with Escape returns the keyboard to the
  control that opened it (WCAG 2.4.3) instead of stranding it at the top of
  the document. A caller that calls `preventDefault()` on the close event still
  owns focus entirely.
- Added `NCredentialsCard`, a one-time handover surface for freshly generated
  secrets. Renders a description list of fields with monospaced, break-all
  values, an optional header icon that defaults to a check mark, an optional
  consumer `actions` slot, and a built-in Copy button. The Copy action resolves
  text through `copyText` when supplied or joins `${label}: ${value}` with
  `\n` in field order otherwise. The button is disabled while a clipboard
  write is pending; on success it swaps to a check icon and `copiedLabel`,
  on failure to a warning icon and `copyErrorLabel`, and either state reverts
  to idle after roughly two seconds. Header and field icons are marked
  decorative, status is announced through a polite `aria-live` region, and
  the Copy button renders before consumer actions so a Done-style dismiss
  stays the last tab stop. The component never rethrows: a missing
  `navigator.clipboard`, a rejected or synchronously thrown `writeText`, and
  a synchronously thrown `copyText` all land in the error state with
  `onCopyError` invoked. State updates and revert timers are guarded so
  unmounting during a pending copy, or starting a second copy while the
  first success state is still showing, never fire stale setters. Logical
  spacing properties keep the layout correct under `dir="rtl"` without a
  consumer override, and each value carries `dir="auto"` so it resolves its own
  text direction: credentials are weak-directionality strings, and inheriting an
  ambient `rtl` paints `+1 555 0100` as `0100 555 1+` and `p@ssw0rd!` as
  `!p@ssw0rd` while the DOM and the copied text stay correct. A genuinely Arabic
  value still renders right-to-left. Packaged English fallbacks ship for the three action
  labels only; every field label, title, and description is the consumer's
  text. Exported as `NCredentialsCard`, `NCredentialField`,
  `NCredentialsCardProps`, and `NCredentialsCardClassNames` from the root
  barrel and from `packages/najm-kit/src/components/data-display`.
- Added a shared `surface` contract across `NLoadingState`, `NErrorState`, and
  `NEmptyState`. `inline` (default) preserves existing behavior; `panel` adds a
  centered minimum-height frame for table, card, dialog, and sheet bodies
  without a page gutter or a landmark; `page` uses the configured page
  spacing through `NPageLayout as="div"` so it never introduces a nested
  `<main>`. `NLoadingState.fullScreen` keeps precedence over `surface`.
- Added `NForbiddenState` and `NNotFoundState` as first-class generic Kit
  components. Both default to the page surface, ship token-backed default
  icons (`ShieldOff`, `Compass`), and resolve title and description through
  the new provider defaults. Neither knows the dashboard URL, renders a Next
  `Link`, redirects, or writes route metadata.
- Added `feedbackDefaults` to `NajmUIProvider`. It is inherited by
  `NajmNextUIProvider` and `NajmAppProvider` through TypeScript — no second
  adapter prop or translation source. Labels resolve through the existing
  structural `t` (most specific: explicit prop > literal default > translated
  key > packaged English). Generic error body copy and empty description
  deliberately have no packaged fallback so the no-provider render is
  unchanged.
- Exported the new feedback components and props (`NLoadingStateProps`,
  `NErrorStateProps`, `NEmptyStateProps`, `NForbiddenStateProps`,
  `NNotFoundStateProps`, `NFeedbackSurface`, `NFeedbackDefaults`,
  `NFeedbackLabels`, `NFeedbackLabelKeys`, `NFeedbackIconSize`) from the root
  barrel and re-exported them directly from `najm-kit/app` so a Next Server
  Component route can render them without authoring a local `"use client"`
  wrapper. The root entry stays free of `"use client"` and continues to
  share a single `NFeedbackDefaultsContext` across `index` and the adapters.

## 2.10.0 - 2026-08-10

- Added a shared, failure-aware media source chain for `NAvatar`, `NImage`, and
  the new Next-only `NNextImage` export. Sources reset cleanly when inputs or
  cache versions change, duplicate candidates are tried once, consumer event
  handlers are preserved, and failed avatars return to initials without a
  broken-image glyph.
- `NAvatar` now uses a native lazy-loaded image so loading and error events are
  observable, keeps initials visible until the image paints, supports native
  `imageProps`, and actually tries `fallbackSrc` after a primary failure.
- Added provider-level status badge defaults and the public
  `normalizeStatusToken` helper. Applications can configure translated status
  labels, colors, icons, look, shape, and size once while explicit badge props
  retain precedence.
- Added `NNextImage` and `NNextImageProps` to `najm-kit/next` only, preserving
  Next Image `fill`, `sizes`, optimizer, and `unoptimized` controls without
  adding Next.js to the root runtime graph.

## 2.9.0 - 2026-08-09

- Added `najm-kit/server`, a pure UI bootstrap loader. `createUiBootstrapLoader()`
  takes the application's own fetcher, endpoint paths, payload parsers, and
  factory values, then runs the resources concurrently, unwraps the `{ data }`
  envelope (or one the application selects), and falls back per resource so a
  branding outage never discards a valid appearance. Failures are reported
  through an optional structured `onDiagnostic` callback carrying resource,
  reason, path, and status — never a response body, header, cookie, or raw
  thrown value. A `fallback()` that throws stays a visible error. The entry
  imports no React, no Next.js, and no Node built-in, and re-exports
  `parseNajmDesignConfig` so an appearance payload can be parsed without
  reaching the root barrel.
- Added `najm-kit/server/react`, the React Server Component adapter.
  `createReactServerUiBootstrap()` memoizes one bootstrap per request with
  React's `cache()` and derives the per-resource accessors from it, so a root
  layout, a nested layout, and a page share one resolution and one stable
  snapshot for the whole render. Resolution is request-scoped only: separate
  requests share no snapshot, failure, or diagnostic, and a transient outage is
  retried on the next request. The `browser` export condition resolves to a
  module that throws, so importing the adapter from a Client Component fails at
  build time instead of shipping the application's fetcher and factory values
  into a browser bundle.
- The root `najm-kit`, `najm-kit/next`, and `najm-kit/app` entries are unchanged
  and do not reach either server entry.

## 2.8.2 - 2026-08-08

- Added the framework-neutral `najm-kit/person-images` subpath. It ships a
  built-in resolver for `child`, `adult`, `parent`, and `family` roles with
  the seven WebP illustrations embedded as base64 data URLs, plus
  `createPersonImageResolver` so an application can declare its own role
  names (`teacher`, `student`, `doctor`, `driver`, …) and TypeScript catches
  unknown role strings at the call site. The root `najm-kit` entry stays
  unchanged and does not pull in the person images.

## 2.8.1 - 2026-08-08

- Added schema-driven form development tools to `NajmAppProvider`. Passing
  `formDevTools` enables F8 filling for every `NForm` and `WizardForm` without
  an application helper or additional provider.
- Added built-in Zod 4 form-value generation with per-form overrides for
  relation fields and other application-owned values. Existing explicit
  `devTools.enabled` and `devTools.fill` usage remains supported.

## 2.8.0 - 2026-08-08

- Added server-safe `najm-kit/format` helpers for currency minor units,
  numbers, percentages, dates, times, relative time, tokens, local date inputs,
  and slugs. Client applications can use the same contract reactively through
  `NajmFormatProvider` and `useNajmFormat`.
- Added the server-safe `najm-kit/pagination` offset protocol, including bounded
  page creation, total-aware continuation, probe-row continuation for APIs
  without totals, and query cleanup that preserves meaningful `false` and `0`.
- Added the optional-peer `najm-kit/query` entry with offset infinite-query and
  responsive paged/card-list hooks, plus shared card-pagination adapters and
  localized continuation labels.
- Extended `NajmAppProvider` with formatting locale, currency, and placeholder
  configuration so applications can bind language, time zone, and formatting
  without another host bridge provider.
- Added shared media-query/card-viewport helpers and avatar-source utilities.

## 2.6.2

- Added `NSidebarProvider` and `useNSidebar`, so sidebar state can be read from a distance. `NSidebar` renders beside the page content rather than around it, which left applications hand-rolling a context to hand `setMobileOpen` down to a page header — a wrapper component plus an aliased import at every call site. Wrap the shell in `NSidebarProvider` and `NPageHeader` now resolves both `onSidebarOpen` and `mobileBreakpoint` from it, so a header nested anywhere below renders a working mobile trigger with no props threaded to it. Also exports the `NSidebarContextValue` type.
- `NSidebar` resolves its open and collapsed state as explicit prop → surrounding provider → internal state. Passing `collapsed`, `mobileOpen`, `onCollapsedChange`, or `onMobileOpenChange` keeps behaving exactly as before, and a sidebar with no provider around it still owns its own state, so this is additive for every existing consumer.
- `logo` accepts a render prop, `({ collapsed, isMobile }) => ReactNode`, alongside the existing node. It receives the state the sidebar actually resolved — including whatever `autoCollapseAt` decided — which consumers previously had to approximate with their own responsive classes, guessing at a breakpoint the sidebar had already computed. The mobile drawer always reports `collapsed: false`, matching how it renders. Exported as `SidebarLogoRender`.

## 2.6.1

- Fixed the non-card `NPageHeader` bleed never taking effect. 2.6.0 cancelled the page padding with the Tailwind utilities `-mt-[var(--najm-section-gap,0px)]` and `-mx-[var(--najm-page-gutter,0px)]`, which only work if the consuming app's Tailwind build happens to emit those arbitrary classes — they exist nowhere but inside this package's bundle, so a consumer could load a stylesheet without them and the header stayed exactly where it was. The offsets are inline styles now and no longer depend on the consumer's CSS pipeline.

## 2.6.0

- Added `NThemePresets`, and wired it into `NThemeCustomizer` through `presets`, `selectedPresetId`, `presetsStatus`, `savedDesign`, `onPresetSelect`, `onPresetSave`, `onPresetDelete`, and `presetLabels`. The picker renders only when a host supplies both `presets` and `onPresetSelect`. It is presentational: the host owns where presets live and what saving one means, and selecting a row hands the design back so it can be previewed before anything is stored. Each row draws a swatch strip from the design's own `sidebar`, `primary`, `secondary`, `accent`, and `background` tokens; the selected row's check sits left in the success colour and per-row delete sits right. Omit `onPresetSave` or `onPresetDelete` to hide those controls. Deleting is pointer-only — Radix owns roving focus inside the listbox.
- **`NPageHeader` in non-card mode is now flush.** It rendered as a full-bleed bar (`border-b`, no radius) but still sat inside the padding `NPageLayout` applies, so it floated below and inside the page gutter and its bottom rule never met the sidebar header's. It now cancels that padding, and its base height goes `min-h-12` → `min-h-14` to match `NSidebarHeader`. **Non-card page headers move up and out to the page edges, and grow 8px below `sm`.** Card mode is unchanged.
- `NPageLayout` publishes its resolved spacing as `--najm-page-gutter` and `--najm-section-gap`. Descendants could not previously cancel the page padding: a design config resolves the gutter to a literal, so the pre-existing `--page-gutter` / `--section-gap` variables only ever held the fallbacks. Full-bleed children should negate these, with `0px` fallbacks so they stay inert outside `NPageLayout`.
- Fixed `SelectInput` discarding `SelectItemType.icon`. The prop was declared but `renderItems` rendered the label alone, so every per-item icon was silently dropped. Items with an icon now render it before a truncating label; items without one are unchanged.

## 2.5.0

- Added `NTableDefaultsProvider`, so an application supplies `paginationLabels` once instead of at every table. Labels merge per key, most specific first: a table's own `paginationLabels` override the provider's for the keys it sets, the provider covers the rest, and anything neither supplies falls back to the packaged English. Also exports `useNTableDefaults` and the `NTableDefaults` type.
- `value` is passed through the provider unmemoized; memoize it in the caller, or every table below re-renders with the shell.

## 2.4.0

- `NTablePagination` renders numbered page buttons instead of `Page X of Y`. The window shows the first and last page, the current page, and one page either side, collapsing the rest into at most two gaps. The slot count is constant for any result longer than the window, so the bar does not change width as the reader pages through it, and a gap never stands in for a single page — that slot goes to the page instead.
- Added `paginationVariant`, defaulting to `"numbered"`. Pass `"compact"` to keep the previous position text with first/previous/next/last controls. **This changes the default appearance of every paginated `NTable`.**
- The numbered variant drops the first/last double chevrons, because page 1 and page N are now single-click targets of their own. Previous and next remain. The compact variant is unchanged.
- Numbered pages fall back to compact on their own when the page count is not trustworthy — that is, under `manualPagination` with no `pageCount` supplied, where TanStack infers a count from the rows it happens to hold rather than from a result total. Numbering that would invite clicks on pages that may not exist is not rendered.
- Below the `sm` breakpoint the numbers give way to the position text; seven page buttons plus the rows-per-page select do not fit a phone.
- Added `paginationLabels` so the bar can be localized: `rowsPerPage`, `pagination`, `goToPage`, `currentPage`, `firstPage`, `previousPage`, `nextPage`, `lastPage`, `pageOf`, and `rowsSelected`. All optional, all falling back to the previous English strings.
- Pagination chevrons now mirror under `dir="rtl"`. They previously pointed against the reading direction in right-to-left layouts.
- The page controls are wrapped in a labelled `nav`, and the current page carries `aria-current="page"`.
- Exported `buildPageItems` and `NTablePageItem` for consumers that need the same windowing outside the table.

## 2.2.1

- Fixed a regression in 2.2.0: the dynamic page size reported under `manualPagination` could oscillate. Card row height is measured from rendered cards, so it grows as images decode; feeding that back into the page size refetched, re-rendered, re-measured, and refetched again. A list visibly settled from one page size to another with the loading skeleton flashing twice. The report is now allowed once per container geometry, which does not depend on the rows inside it, so it terminates. A resize still re-arms it, and the debounce still waits for the measurement to settle before reporting.

## 2.2.0

- Added `cardPagination` mode `infinite`: card lists continue on scroll instead of behind a button. No control and no end-of-list element render while the list is healthy. The continuation button appears only after an append failure, as the retry target.
- Infinite continuation is owned by `NTableCards`, so the sentinel lives inside the card list's own `NajmScroll` viewport and uses it as the observer root. An appending page renders shaped card placeholders at the grid tail rather than a spinner in a fixed strip, and the polite `aria-live` announcement of appended row counts is preserved.
- `cardPagination: { mode: "all" }` is now honored in table mode as well as cards: every supplied row renders and no pagination controls are shown.
- `dynamicHeight` now takes effect under `manualPagination`. The measured page size is reported through the ordinary `onPaginationChange` callback, debounced, so server-paginated tables fill their container while the consumer keeps ownership of fetching. `maxHeight` stays caller-owned under manual pagination, and no page size is reported before the first measurement.
- Added `calculateCardPageSize`, floored to whole card rows, published as `calculatedCardPageSize`. A card grid page no longer ends in a ragged partial row. This deliberately differs from `calculateCardSkeletonCount`, which ceils because overfilling placeholders is harmless.
- Removed the deprecated `baseUrl` compiler option from the package tsconfig; `paths` resolves relative to the config file.

## 2.1.56

- Honor `showIcon` on NTable `select` and `combobox` filters. The leading filter icon is still shown by default; pass `showIcon: false` on a filter to hide it.

## 2.1.55

- Added controlled remote-search and loading-state props to `ComboboxInput` and `FormInput type="combobox"` while preserving client filtering by default.

## 2.1.53 - 2026-08-05

- Add typed `NBarChart`, `NLineChart`, `NPieChart`, and `NStatusBreakdown`
  components with caller-formatted generic data, accessible summaries, empty
  states, responsive RTL-safe layouts, and shape-matched loading skeletons.
- Default chart colors to the live `--chart-1` through `--chart-5` theme
  variables, cycle deterministically after five items, and retain explicit
  per-series/item color overrides.
- Add preset and numeric chart diameter contracts to `NPieChart` and
  `NDonutCard`, including narrow-container shrinking without clipped legends.
- Make `NDonutCard` item colors optional and add accessible loading states to
  `NDonutCard` and `NStatCard`.
- Add public API tests, component tests, README guidance, and playground
  examples for the chart and loading contracts.

## 2.1.49 - 2026-08-04

### ImageInput and AvatarInput

- Add `previewAlt`, `fallbackImage`, `fallbackAlt`, `unavailableContent`,
  `imageClassName`, `onPreviewError`, `replaceAriaLabel`, and `clearAriaLabel`
  to `ImageInputProps`. `AvatarInput` forwards every new prop unchanged.
- Preview sources resolve in this priority order: `value`, `fallbackImage`,
  `defaultImage`. Candidate URLs are deduplicated so a failing primary URL is
  never retried through multiple stages. When every candidate fails, the
  broken `<img>` is unmounted and `unavailableContent` (or a neutral default)
  is rendered in its place.
- `imageVersion` is appended safely to relative, absolute, queried, and
  fragmented URLs. `data:`, `blob:`, `javascript:`, and `file:` URLs are
  left unchanged.
- Expose `data-image-input-state="empty" | "preview" | "fallback" | "unavailable"`
  on the preview container for styling, testing, and consumer diagnostics.
- File selection is race-safe: stale `FileReader` completions cannot replace
  a newer value. Object URLs created by the component are tracked so
  consumer-owned blob URLs are never revoked.
- Replace and clear controls are real `<button>` elements, are reachable
  with the keyboard, and stay visible on touch and coarse-pointer devices.
  Only on `(hover: hover) and (pointer: fine)` desktops do the controls fall
  back to a hover/focus reveal. `focus-visible` always restores visibility.
- Use logical positioning (`end-*`) so the clear button works correctly in
  RTL layouts.
- Re-export `ImageInputPreviewSource` and `ImageInputPreviewError` from
  `najm-kit/components/inputs` and the package root.

## 2.1.48 - 2026-08-04

- Keep responsive card row actions visible on phone, tablet, and touch input,
  while retaining hover and keyboard-focus reveal on fine-pointer desktops.
- Size table and card loading skeletons from the measured body and active grid,
  and keep loading borders, radius, color, and shadow aligned with loaded
  surfaces.
- Add the exported `NTableCardPagination` and `NTableLoadMorePagination`
  contracts for paged, complete supplied-data, and explicit server-backed Load
  more card presentation, including guarded append/retry behavior and accessible
  loading, result, error, and terminal feedback.
