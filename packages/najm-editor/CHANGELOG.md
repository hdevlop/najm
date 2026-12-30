# Changelog

## 0.5.9 - 2026-12-30

- **Tabs of the host's own on the ribbon.** `ribbon.tabs` names them, after the
  editor's and always there. A tool goes on one with `tab: 'host:<id>'`, and a
  block with the same on its extension has its `selected` tools there, first,
  in place of a tab that comes and goes with it. Groups of one name are one,
  whichever block brings their tools. Selecting such a block alone opens the
  tab, and the tab before comes back after; one a person chose stays, wherever
  the caret goes. On a phone it is in the list of the tabs. A ribbon given no
  `tabs` is as before.
- **A group put away opens whole.** With many tools near the edge of the
  window, their names were written over one another: it is as wide as its
  tools, and moved back into the window.
- **Alt+F10 right after another action stays on the tools.** What that action
  still had to draw gave the keyboard back to the words.

## 0.5.8 - 2026-12-29

- **A text may go with a block of the host's.** `goesWith` on a host names the
  block a text belongs to, as the words of a question over what they are
  answered on. While the caret, or all that is selected, is in the two of
  them, `state.extension` is that block, it is drawn as selected, and its tab
  is offered beside Home. A host that does not say it has nothing changed.

## 0.5.7 - 2026-12-28

- **A picture over the words.** `over` on a picture: `'front'` or `'behind'`
  the words after it, taking no room of its own. `inset` says where, its `top`
  then counted from the top of those words, and below zero over what is before
  them. Its tools have it beside « Text beside the picture ». A press where
  nothing of it is seen writes in the words under it. It is on the page of the
  first line it stands over, in print as on the sheet, and a copy to Word has
  it there again.
- **Lines, arrows and shapes of Word files come where they were drawn**, over
  their paragraph's words or behind them, with the blank lines left for them.
  One the editor has a tool for can be changed there; others, and groups of
  them, are pictures drawn as they were. Shapes that hold words are read as
  before.
- **An upright line is as thin and as long as it was drawn**, with clear room
  beside it where a picture has to be wider.
- A speech bubble's tail is drawn under it, as in Word.
- A document that uses none of these has the same pages as before.

## 0.5.6 - 2026-12-27

- **A page is as tall on paper as it was measured.** With a table placed as in
  Word on one page, the other pages had spaces between their blocks that were
  not counted: a full one, such as a page with a picture at its foot, was
  printed on two sheets.
- **A table drawn as its Word file draws it.** `look` is how thick and in what
  colour its lines are, around it and between its cells, the room its cells
  give their words, and where these stand in their cell's height; `cellLooks`
  is what one cell has of its own: a line at a side, none there, or its words
  at the middle or the bottom. They are read from Word files and written to
  them, printed, and follow their cells when rows and columns change. A table
  with a look has no grey behind its header but the one its file gives.
- `cellSides` says which line is at each side of a cell, for an application
  that writes tables itself; `describeLook` says lines given cell by cell as a
  table does (with `joinedLines`, `linesAt` and `turnedLines`).
- A table that says nothing of its look is drawn as before.

## 0.5.5 - 2026-12-27

- **A picture at the foot of its page.** `foot` on a picture: it stands at the
  bottom of the writing, whatever room its page has left, and what follows it
  there goes with it. Its tools have it beside « Text beside the picture ». A
  Word picture kept at the bottom of its page comes so when nothing is written
  after it, and goes back to Word at the bottom of the margins.
- **A frame around a picture.** `border` is a line of a width in points and a
  colour, half of it over the picture's edge as in Word, with a soft `shadow`
  if it says so. It is read from Word files and written to them, printed, and
  put or taken away with one button.
- A document that uses neither has the same pages as before.

## 0.5.4 - 2026-12-27

- **A paragraph kept with the next.** `keepNext`, Word's « Keep with next »: an
  instruction is never the last thing of a page, away from the drawing, the
  table or the words it is about. Several one after another go to a page with
  what follows the last; more than a page holds are cut all the same. It is
  ticked in the paragraph's dialog, and read from Word files and written to
  them. A document that says nothing of it has the same pages as before.
- **A school year in an Arabic Word file is read as Word shows it.** Word turns
  « 2027/2026 » round in a right-to-left run and shows « 2026/2027 »; it was read
  as stored, in the words, in tables and in the page's header. Where the two
  numbers can only be a school year, alone or after words that say so, they are
  read the way Word shows them. « 2027/2026 + 1 » stays as written.
- **It is written so that Word does not turn it round,** in a run of its own.
- **A school year in a sentence is no longer drawn as a fraction** when words
  before it say it is one: « Année scolaire 2026/2027 – CE2 ».
- **A list's number is bold when the first words of its item are,** as in Word.

## 0.5.3 - 2026-12-26

- **A list's number or bullet is as large as the first words of its item,** and
  in their font, on the page, in print and in the Word file. It stayed at the
  document's usual size beside words set larger. Its room is the same as before,
  so no word and no page moves.

## 0.5.2 - 2026-12-26

- **A host's tools in named groups.** An `ExtensionTool` may say its `group`:
  the tab of a block of the host's was one group of all its tools, cut in two
  rows wherever the half fell. Its groups now come in the order they are named,
  two tools to a column, in line, and fold from the last where there is no room.
- **Shorter names:** `caption` is what is written beside a tool's icon, `null`
  for the icon alone. The whole name is still said, and in the tooltip.
- **A number to set:** `number` makes a tool a step less, the number, typed as
  well, and a step more, in place of two buttons that do not say what it is.
  `run` has a third argument, the one asked for. A host that gives none of
  these three sees no change.
- A tab with other tools for another block is measured again: its groups are put
  away, or back, for the tools it has now, and a phone's row holds as many as fit.
- Where the tabs have no room for all their names, the one chosen is in sight.

## 0.5.1 - 2026-12-24

- **A drawn shape is held as in Word.** Its frame is as large as the shape, not
  as its line, with a grip on each side and corner: a side goes alone, Shift
  keeps the proportions, and the side across from it stays. A grip over it
  turns it, held at each quarter; a line has its two ends.
- **It goes where it is put:** drawn where the pointer drew it, then carried by
  itself to any place across the page, or down the blank under the last
  words. Close to a side or to the middle it goes there. Between paragraphs, a
  line shows where, as before. It is still in the flow, never over the words.
- `ImageBlock.inset` is where a picture stands freely, its `top` up to 1000 mm
  (10 before). `move` and `insertImage` take `inset`, `insertImage` a place
  (`to`), and a picture's `replace` its `width` and `inset`, in one step.
- An aligned or wrapped picture no longer keeps the place it had from Word, a
  right-to-left document counts it from the left too, and Word files keep it.
- A shape changed in its dialog keeps its scale when it is turned.
- A picture selected is framed itself, its colours as they are.

## 0.5.0 - 2026-12-24

- Word imports retain simple straight connectors as editable lines, a running
  header table with its embedded pictures, and page borders. Positioned grids
  preserve their width and indentation. Matching answer columns stay aligned.
- Imported labels and speech bubbles remain editable in table cells. The
  browser retains validated drawing settings when it prepares uncropped PNGs.
- Consecutive school years on their own or after a colon stay on one line.

- Insert now includes a gallery of 39 shapes and a text box tool. Click or
  drag to add drawings, lock the tool to repeat them, and use Shape Format
  to edit text, colours, outline, opacity and rotation.
- Drawings use PNG image blocks and retain their settings through the built-in
  DOCX export and import. Word displays them as pictures.
- The `insertImage` command accepts an optional block alignment. A `picture`
  change can replace the source and ratio in a single undo step.

Tab stops on the ruler, and a paragraph's indents typed in centimetres (W5 of
the editor plan). Documents are as in 0.4: both were already kept, drawn and
printed.

- **Placed, moved and taken away on the ruler**, as in Word. A button where the
  two rulers meet goes through the five kinds: left, centred, right, decimal
  and bar. A press on the ruler places one, a stop dragged moves, and one let
  go of off the ruler is gone. The place is said in centimetres on the way, by
  millimetres or by tenths with Alt; Escape gives it up.
- **On every paragraph selected,** each keeping its other stops; one that only
  some of them have is drawn faint. Each change is one step to undo.
- **In the paragraph's direction:** an Arabic line's stops are counted from its
  right, and left and right are named as the sheet's.
- **A command for it:** `{ tabStop: { from?, to? } }`, a `TextCommand`: `to`
  places a stop, `from` takes away the one there, both move it. A host's block
  that handles `format` may be given it.
- **The Tab key types a tab** in a text, where it left the editor before. Over
  several paragraphs it moves them a step in. Shift+Tab still leaves the text,
  and in a table Tab goes to the next cell as it did.
- **Indents in centimetres:** the paragraph's dialog, where its spacing was,
  takes left and right, and a first line or hanging indent by any length, as
  Word's says them. What would leave less than a centimetre to write, or go
  past the sheet's edge, is refused and said. « Paragraph options… » opens it
  from Layout, and on a phone from the paragraph's tools.
- **A preview in it:** the paragraph's own words, drawn as on the page, as each
  number is typed. Nothing in the document changes before Apply, one step to undo.
- **Several paragraphs keep what is not typed.** The dialog gave all of them the
  first one's spacing; now a field they do not share is empty, and only a field
  changed is set.
- **A command for it:** the `paragraph` command may say `indents: { outer?,
  firstLine? }`, worked out on each paragraph from its own.
- The dialog is now named « Paragraph » (`messages.paragraph`).
- The ruler follows the current paragraph's direction. Moving a shared tab stop
  keeps each paragraph's alignment and leader. Tab indents a selection spanning
  multiple text blocks in one undo step.
- The paragraph dialog accepts Arabic and Eastern Arabic digits and the Arabic
  decimal separator. It checks each paragraph's own indents and the usable
  width of every selected cell, including padding and borders.

## 0.4.1 - 2026-12-24

Documents are as in 0.4: nothing new to keep, and what a host passed before
works as it did.

- **The ribbon on a host's own words** (`words`, on `NDocumentEditor`): while
  the user types in a field of one of your blocks, hand its words' look and
  what formats them, and the same tools act on them: font, size, bold, colour,
  highlight, line through, sub and superscript, the painter, the clipboard.
  What is a paragraph's (lists, alignment, indents, spacing) waits.

## 0.4.0 - 2026-12-22

Documents are as in 0.3: nothing new to keep, and what a host passed before
works as it did.

- **A host's mark of a paragraph** (`paragraphMark`, on `NDocumentEditor` and
  `NDocumentPages`): what a host noted on a paragraph (`annotations`), such as
  an exercise's points, drawn at the end of its first line. The words leave it
  room, the same where they are typed, measured, previewed and printed. It is
  no part of them: not selected, copied, searched or written in a Word file.

## 0.3.0 - 2026-12-22

The editor's own word processor: a writing screen that opens straight into
the words, a ribbon where Word has its tools, writing on a phone, the page
and printing made predictable, and Word's rulers, styles, spacing and tabs
(W0–W5 of the editor plan). Documents of 0.2 open and draw as before. New
optional fields a document may now hold: `lineSpacing`, `indentStart`,
`indentEnd`, `firstLine` and `tabs` on a paragraph's layout, `strike` and
`script` on a run. A host that keeps documents of its own should accept
them, or leave the tools that write them out. The parts, newest first:

Tabs drawn at their stops (W5 of the editor plan, the fifth part of its
rulers; the ruler's selector comes later).

- **Each tab as wide as up to its stop**, as Word lays it: what follows it
  from the stop (`start`), around it (`center`), up to it (`end`), or its
  decimal sign on it (`decimal`, a point or a comma before a digit; with
  none, as `end`). Past the paragraph's own stops, Word's default ones every
  1.27 cm; a hanging indent is a stop, where the words of a « 1.<tab> » begin.
  A stop past the line's end ends there, the tab on its line.
- **In the paragraph's own direction,** an Arabic line's from its right, from
  the writing room's start and not the indent, at any zoom; in a table's cell
  as on the page.
- **Leaders** fill the room: dots, hyphens, a line or middle dots. **Bars**
  are lines down the paragraph at their place.
- **The same where it is typed, measured and printed:** laid again after each
  change, when a font arrives and before the pages are counted, so the pages
  break as they are drawn; printed and in the PDF at the same width.
- **Word:** the `tabs` notice is no longer said. Its kind stays, for the hosts
  that name it.

Indent markers on the ruler (W5 of the editor plan, the fourth part of its
rulers).

- **Word's four markers** on the horizontal ruler for the paragraph at the
  caret: the first line's triangle above, the hanging triangle below it with
  the square that moves both, and the end's triangle. The hanging marker moves
  the other lines while the first line stays where it is, as in Word.
- **In the paragraph's own direction:** an Arabic paragraph's start is its
  right, whatever the interface's language.
- **Dragged as the margins are:** a dotted guide and what moves said in
  centimetres (« Retrait de première ligne 1,0 cm »), millimetre by
  millimetre or by tenths with Alt, Escape gives it up. Never past the
  sheet's edge, nor with less than a centimetre left to write.
- **Letting go is one change, one step to undo,** on every paragraph
  selected, each keeping the indents the marker does not move. A whole step
  of 1.27 cm is said as `indent`, so the indent buttons still go on from it.
  The caret and the selection stay.
- **None** in a table's cell, over several blocks, in writing view or read
  only. New messages: `indentFirstLine`, `indentHanging`, `indentLeft`,
  `indentRight`.

Tab stops kept (W5 of the editor plan, the model for the rulers' tab stops;
drawing tabs at them and the ruler's selector come later).

- **`tabs`** on `ParagraphLayout` and `CellParagraphLayout`: Word's tab stops,
  in order, each `{ at, kind, leader? }`. `at` is in points by twentieths
  from the writing room's start in the paragraph's direction, as
  `indentStart` is, from -1584 to 1584; `kind` is `start`, `center`, `end`,
  `decimal` or `bar` (`TAB_KINDS`); `leader` is `dot`, `hyphen`,
  `underscore` or `middleDot` (`TAB_LEADERS`). `MOST_TABS` (64) at most.
  Types `TabStop`, `TabKind`, `TabLeader`. Older documents are unchanged.
- **Commands:** `{ paragraph: { tabs } }`, in text and cells, one undo step;
  clearing a paragraph's look takes them.
- **Word:** `w:tabs` read with its style's stops added and a `clear` stop
  taking one away, Word's « left » and « right » a paragraph's start and end
  in either direction, a list's own stop left to the list; written back
  before `w:bidi`. Random Word round trips now include tab stops.

Margins dragged on the rulers (W5 of the editor plan, the third part of its
rulers).

- **The four margins are dragged at their edges**, left and right on the
  horizontal ruler, top and bottom on any sheet of the vertical one, as in
  Word. While it moves, a dotted guide crosses the pages and the size is said
  in centimetres (« Gauche 3,5 cm »); millimetre by millimetre, by tenths
  with Alt; never under nothing nor past a centimetre left to write in.
  Escape gives it up. Let go, it is one `page` change and one step to undo,
  as from Page setup, which stays the way by the keyboard. The left margin is
  the sheet's left, whatever the language's direction. The words keep the
  caret and the selection. Not in a read-only editor.

Indents said exactly (W5 of the editor plan, the model for the rulers' indent
markers; the markers themselves come later).

- **`indentStart`, `indentEnd` and `firstLine`** on `ParagraphLayout` and
  `CellParagraphLayout`: Word's indents in points by twentieths (its twips,
  so every `w:ind` comes back exactly), from -1584 to 1584. Each is on its
  side in the paragraph's direction: the start is the right of an Arabic
  line. `firstLine` below zero is Word's hanging indent; in a list it moves
  the marker, its words beginning where its other lines do, as in Word.
  Older documents (`indent` steps only) are unchanged and valid.
- **Precedence:** `indentStart`, where said, is the start; `indent` then says
  nothing. A whole step (1 to 6 × 36 pt, Word's 1.27 cm) is always said as
  `indent`, and zero as nothing, by the commands and by Word's files.
  `paragraphIndents(layout)` gives the drawn values, `indentFields(...)` the
  fields that say them; `INDENT_STEP_PT`, `INDENT_MOST_PT`, type
  `ParagraphIndents`.
- **Commands:** `{ paragraph: { indentStart, indentEnd, firstLine } }`, in
  text and cells, one undo step; setting a length takes `indent` away and the
  other way round. The indent buttons go to the next whole step from a length,
  as Word's; Outdent is enabled by any start indent. Clearing a paragraph's
  look takes them.
- **Drawn the same** where it is written, measured, previewed and printed: a
  paragraph's share on a later page begins no first line.
- **Word:** `w:ind` read exactly (`w:left`/`w:start`, `w:right`/`w:end`,
  `w:firstLine`, `w:hanging` over it, its style's, a list's from its level),
  no longer rounded to a step; a first line is no longer formatting left out.
  Written as `w:left`, `w:right` and `w:firstLine` or `w:hanging`, which Word
  reads as a right-to-left paragraph's start and end (checked in Word).
- **Copy and paste** carry them: `margin-inline-start`, `margin-inline-end`
  and `text-indent`; Word's pasted margins and first lines are read as said.

The vertical ruler (W5 of the editor plan, the second part of its rulers).

- **View › Ruler shows both rulers**, as in Word. The vertical one is a
  column of its own at the side the interface starts on (the right in
  Arabic), beside the Navigation pane when it is open: it never covers the
  words, and Page width and One page leave room for it. Each sheet has its
  own scale from its top margin, the gap between sheets left empty; it
  follows the pages up and down as they scroll, in the editor or with the
  page, and stays still as they go across. Writing view, the print preview,
  PDF, Word and printouts never show it; showing it changes nothing in the
  document and keeps the caret. Its label: `rulerHighSaid`.

The ruler, aligned (W5 of the editor plan, the first part of its rulers).

- **Zoomed, the sheet stays under the ruler.** At 150 % the page was drawn
  198 px to the side of the ruler's margins (282 px with an Arabic
  interface; the other way at 80 %): the scaled board was centred a second
  time, in the interface's direction. It now starts where the room kept for
  it starts, whatever the direction, and the ruler's margins are the sheet's
  within 1 px at every zoom, scrolled or not, either interface or page
  direction.
- **The ruler takes the tools' colours**, charcoal with a charcoal ribbon
  (`--ne-ruler`, else `--ne-surface`; its marks in `--ne-muted`), and its
  edge is drawn inside it, so it is exactly as wide as the sheet.

Styles of paragraph (W5 of the editor plan, its fourth part). Presets over the
formatting there is: a document still holds no style names.

- **Chosen among others** (`{ preset, among }`, as the gallery now sends it):
  on each paragraph, a format all its words share is the style's and is
  replaced; one only some words have is the writer's own and stays, the other
  words taking the style's. An exact size and a step of size count as one.
  Of the paragraph's fields, those the style it had set go, and the new
  one's are set; the writer's own, as a centring, stay. Before, choosing a
  style took away every format any style offered sets, from all the words.
  `{ preset }` alone does as it did.
- **Enter at the end of a paragraph in a style** goes on in the style it
  names next (`NamedStyle.next`, type `ParagraphStyle`; none: Normal), in
  text and table cells, one step to undo: after a title, a Normal paragraph;
  after a host's « Sous-titre » that names « Consigne », an instruction typed
  in italics. Words typed after Enter at a paragraph's end look like its last
  words, as in Word, restyled where the style changes.
- **A heading cut by Enter** in its middle, or pushed down by Enter at its
  start, is a heading on both sides, as in Word; before, the second part lost
  it.
- `breakParagraph` takes the styles offered (`styles`); the editor gives it
  its gallery's.

Paragraph aids (W5 of the editor plan, its third part).

- **Formatting marks**, Word's « Show/Hide ¶ »: Home › Paragraph, View › Show
  and Ctrl+Shift+8 (listed in the keyboard shortcuts); `marks` shows them at
  first. A ¶ at each paragraph's end, a dot for a space, ° for a no-break
  space, → for a tab, ↵ for a soft break, in text and table cells. They take
  no room and add nothing to the words: every line and page stays where it
  was, the selection keeps its offsets, and nothing of them is copied or
  printed. `ContentOptions.marks` draws them.
- **A box around paragraphs:** Home › Paragraph › Box (and the phone's
  Paragraph sheet) puts the paragraphs the selection touches, whole and with
  their look, in a table of one cell, as a boxed paragraph is read from Word;
  pressed again in one, it gives the words back as paragraphs. **Shading**
  beside it colours the box, or makes one of that colour. Command
  `{ type: 'frame', on, shade? }`, one step to undo; refused where a
  paragraph begins a page or holds a host's annotations, which a cell does
  not keep. To Word and back as a framed cell, its colour kept.
- Tab stops and ruler markers are not in this step.

Line spacing said exactly (W5 of the editor plan, its second part).

- `ParagraphLayout.lineSpacing` (type `LineSpacing`): `{ lines }`, Word's
  « Multiple » by hundredths (1 is its single line), or `{ pt }`, its
  « Exactly » by twentieths of a point. It is drawn over `spacing` where both
  are said; setting one takes the other away, in text and table cells, one
  step to undo. Older documents keep their steps.
- **Home › Paragraph:** the line spacing menu has Word's 1.0, 1.15, 1.5 and 2.0
  after the editor's steps, the height said when it is none of them
  (« Exactly 18 pt »), and « Line spacing options… ». The dialog (also Layout ›
  Paragraph, and the phone's Paragraph sheet) sets the room before and after in
  points and the line height as a step, lines or points, says the limits of a
  wrong value and applies nothing until it is right.
- **Word** is read as it says, never rounded to a step: single lines are
  `{ lines: 1 }` (they were « Narrow »), 1.5 is `{ lines: 1.5 }` (it was
  « Normal »), « Exactly » in points; « At least » is kept as « exactly »,
  said once (`lineAtLeast`). The editor's own files still come back with their
  steps. Written: `w:lineRule="auto"` for lines, `exact` for points.
- **Copied and pasted** as `line-height`: a step where it is one, else lines or
  points; Word's percentages are read as its lines.
- The pages are counted at the height drawn, the same in the preview and on
  paper.
- A dialog's disabled button now looks disabled (Page setup's too).

The W4 review's nine findings fixed.

- **A print cancelled sends nothing.** Each `print()` has its own id and signal:
  cancelled while its frame still loads, the frame goes and nothing reaches the
  printer, and it can no longer close the preview of a print asked after it.
  `NDocumentPagesHandle.print` and the frame take `PrintSending` (`signal`,
  `restore`).
- **Print pressed twice, or Enter twice, sends once**; the button waits while
  it is sent, and comes back if printing finds something to say.
- **The caret is back after printing**, in the same document only, so the next
  key writes where it was.
- **One view on a phone:** `onView` tells the host the view seen, chosen in the
  View tab or by a zoom, so its own switch (the playground's « Écriture /
  Aperçu A4 ») says the same and works from there. A host saying the view
  already seen keeps the zoom chosen.
- **Navigation on a phone:** choosing it from « Plus » closes that sheet, and
  choosing a heading or a result closes the pane over the page, so what was
  chosen is seen. Beside the page, on a wide screen, it stays.
- **The phone bar's words fit:** a button whose label does not fit goes to
  « Plus », as a row too wide does, in every language.
- **Navigation counts every result**, draws 50 at a time and gives the rest
  with « Show 33 more »; the last one can be reached.
- **Escape closes navigation** from the text too, after a result was chosen;
  what it chose stays selected.
- **One page fits under the ruler:** the ruler's height is taken from the room,
  and measured again when it is shown or hidden.

Words struck through, under and over the line (W5 of the editor plan, its first part).

- **Strikethrough, subscript and superscript** for words and table cells, from
  the Font group, the phone's text sheet, Ctrl+= (under) and Ctrl+Shift+=
  (over), and the browser's own format commands. Under and over replace one
  another; on a mixed selection each is on for all, as bold is. Each is one
  step to undo.
- `TextStyle` has `strike: true` and `script: 'sub' | 'super'`, a look of the
  words that is never mathematics: `x^2` stays the editor's. A raised or lowered
  run is drawn smaller and moved, not set on a line of its own: the line keeps
  its height and the pages their breaks, on screen and printed.
- **Copied and pasted** as `<s>`, `<sub>`, `<sup>` and `line-through` or
  `vertical-align`, in and out; a paste no longer warns that they are lost.
  « Merge formatting » keeps them as emphasis.
- **Word**: `w:strike` and `w:dstrike` are read and written, no longer left out
  with a notice; raised or lowered words keep their look. Raised or lowered
  numbers stay mathematics, as before.
- `Toggle` names what `{ toggle }` takes.

The page and printing made predictable (W4 of the editor plan).

- **Layout** (« Mise en page »): margins, orientation and size as menus that
  say their sizes exactly (« Étroites · 12,7 mm de chaque côté »), the one in
  use checked, and Page setup for any other; a new page; Header and footer,
  and the page numbers. Each change is one step to undo. A double click on the
  top or the foot of a page opens its line in the dialog, unless read-only.
- **View** (« Affichage »): pages or writing, zoom out and in, 100 %, the page's
  width and one page, a ruler, the navigation pane and a focus mode. Nothing
  there changes the document or adds a step; the pages are laid out the same
  at every zoom. `ruler` shows the ruler at first.
- **The ruler** is the sheet as seen: its margins grey, a mark every 5 mm and a
  number every centimetre from where writing starts, in the document's
  direction. It reads the page only.
- **The navigation pane** (`outline`): the paragraphs in the Title style, the
  words looked for in their paragraph, and the host's own lines in `groups`
  (`OutlineGroup`, `OutlineItem`: a warning, a question), each going to its
  block. Escape or its × closes it and puts the caret back. `outline={false}`
  leaves it out.
- **Focus mode:** the ribbon and the status bar put away (the tab chosen kept),
  a visible way out, and Escape. `onFocusMode` tells the host, to hide its own.
- **The status bar** says what is selected in place of the language while
  something is, and has a zoom slider with its steps, and the percentage, which
  goes back to the page's width (`status.zoom: false` leaves it out).
- **Print preview:** `print({ preview: true })` shows the pages first, counted,
  and sends them only from there; what will not print as it should is said in
  it before anything is sent. `print({ document, label })` prints another
  document in place of the one shown, a pupil's copy without its answers, with
  its name over the preview. Both are taken when asked: what is shown after
  changes nothing on paper. With the ribbon, Ctrl+P and the File menu's Print
  preview first; `print()` with nothing given prints at once, as before.
- **Words:** « Portrait » and « Landscape » in English, the Layout tab
  « Mise en page » in French. `open('header')` and `open('footer')` open the
  page's dialog at that line.

Fixes from the review of W0–W3.

- **Styles of paragraph replace one another.** Each style of the gallery first
  takes away what any style offered sets, then sets its own, as one step:
  Normal after « Sous-titre » is Normal again, and so is Title. Formatting no
  style sets (a colour, a font, underlining) stays.
- **A style on an empty line** (or an empty cell) goes to the words typed
  next, as a format does at a caret.
- **Grow and Shrink** go through Word's sizes from the size the words are drawn
  at, inherited included: 12 → 14 → 16, not 13,5 → 15,5. Words of several
  sizes still go each from its own; Ctrl+] and Ctrl+[ are unchanged.
- **Escape in the font or its size** gives the words the keyboard again, their
  selection as it was; a press elsewhere still leaves them be.
- **A group put away** stays open while one of its tools opens its menu, list
  or grid, and closes once something is chosen; Escape closes that menu first.
- **Lists and menus over a phone's keyboard:** placed in the part of the window
  that is seen (the visual viewport), above their field when there is more
  room there, and scrolled inside when neither side holds them; placed again
  when the keyboard comes or goes.
- **From writing to the A4 pages and back** in one long block of text, the
  paragraph read stays at the top, not the block's start; a scroll made just
  after a change of view counts.

File, Insert, Paste and Review where Word has them (W3 of the editor plan).

- **A File menu** (`ribbon.file`), first on the line of the tabs: the host's
  actions (new, open, save, a copy for Word…), then the editor's Print, then
  the host's recent documents and templates, only when it gives some. Arrow
  keys go along it past what cannot be used; Escape goes back to its button.
  The host opens and saves files, and names them.
- **Insert:** a table's size chosen on a grid, said as it grows (« 3 × 4
  table »), by the pointer or the arrows and Enter; « Insert a table… » under it
  for any other size, typed. On a phone the size is typed.
- **Paste:** a third way, « Match the destination formatting »: the words keep
  their bold, italic, underline, lists, indents and direction, and take the
  font, size and colour of where they go (`paste({ merge: true })`). Each way
  is one step to undo; a clipboard the browser will not let the page read says
  to press Ctrl+V.
- **A Review tab:** Find and Replace, the host's checks (`ribbon.checks`, or a
  tool with `tab: 'review'`), and the keys listed (Ctrl+/).
- **The tabs of what is selected:** a picture's size and crop, how the words go
  round it and where it stands, its moves, and deleting it apart, last; a
  table's deleting last, after what adds and arranges.
- **The Insert tab's name** is a message of its own (`insertTab`): « Insertion »
  in French, where the button stays « Insérer ».
- **Fix:** a menu, palette or grid opened from the keyboard now has the
  keyboard once it is shown; it was hidden while it was placed, and the focus
  stayed on its button.

Writing on a phone (W2 of the editor plan).

- **The tools at the foot, over the keyboard:** under 600 pixels the ribbon
  keeps the host's things and the name on top, and puts a list of the tabs,
  undo, redo and Insert over bold, italic, underline, the size, alignment,
  lists and More at the foot of the editor, 44 px each. What has no room goes
  to More, the lists first. The keyboard's height is read from the visual
  viewport (`--ne-keyboard`), and the bottom safe area is kept.
- **More, in three parts:** Text, Paragraph and Page, beginning with the words,
  each saying what it changes; the whole document is said apart. Insert opens
  its own sheet. Escape or Close puts it away.
- **The line written stays in sight** over the tools after a tap, a selection,
  the keyboard, a turn of the phone or a sheet opened.
- **From writing to the A4 pages and back** the same place is shown (the caret,
  or the block at the top), and nothing is written. `ribbon.below` puts the
  host's switch under the line of the tabs.
- **Wide tables** scroll inside themselves in the one-column view, their cells
  in order and joined as they were; the grips follow.
- **Fixes:** a picture read from a file while the reader went on elsewhere no
  longer takes the selection back; a press in a field where the browser put no
  caret (a tap on an empty line of a cell) now puts it there, so the keys are
  not lost.

A familiar Home tab (W1 of the editor plan).

- **Home, as in Word:** Clipboard, Font, Paragraph, Styles and Editing, two
  rows each. A font field to search among `fonts`, a size field by half points
  (`11,5` or `11.5`), larger and smaller by Word's steps, clear formatting,
  highlight and font colour palettes, paste with or without the formatting,
  cut, copy and the format painter (twice to keep painting, Escape to stop).
- **What is at the caret:** the fields show the font and size there, and say
  whether they are the document's own, several at once or a font not offered.
  Enter sets once, Escape and words that are no size leave it as it was, and
  the words get the keyboard back after a field, a palette or a menu.
- **Styles:** Normal and Title in a gallery, and `styles` for the host's own.
  `format` takes `{ style }` and `{ preset }`, and the state says what is
  `mixed` in the selection.
- **Words in a cell** keep the Home tab: the table's tab is offered beside it,
  and opens by itself only for cells or a picture.
- **Narrower:** Editing and Clipboard fold first, then Styles and the host's
  groups, then Paragraph. Font never folds. Undo, redo, indents and lists turn
  round in right-to-left.

A writing screen (W0 of the editor plan). Nothing that was there changes for a
host that does not use the new options; the ribbon is a little more compact.

- **`layout="fill"`:** the editor is as tall as the room it is given. The ribbon
  and the status bar stay, and only the pages scroll between them. The grips of
  tables and pictures, the line a block is dragged to, Page Up and Page Down,
  and the words found all follow the pages as they scroll.
- **`status`:** a status bar with the page in sight out of how many and the
  document's language, and the host's own things before and after them.
- **Ribbon slots:** `ribbon={{ start, title, end }}` puts the host's things on
  the line of the tabs, so that back, File, the name, how it is saved and Print
  share one line with them. They keep their own keys.
- **Sizes:** the line of the tabs is 38 px and the two rows of tools with
  their names 82 px (30 px tools; 44 px still on a touch screen).
- **Colours:** `--ne-muted` (the names of the groups) and `--ne-field` (behind
  the fields of the tools), so that a dark ribbon reads well. The sheet keeps
  `--ne-paper` and `--ne-ink`.

## 0.2.2 - 2026-12-22

Fixes found in a further review, of 0.2.1.

- **Saving:** a document left with a save on its way, and come back to and
  written in again, no longer has an older value saved after the newer one. It
  goes on with the save it was left with, and with `key` the saves of one
  document are ordered between every hook on the page, a remounted one included.
- **Undo across documents:** `NDocumentEditor` takes `documentId`. Another id
  starts a new history, even when the two documents have the same words, which
  without it are taken for one: undo never brings one document's content into
  another. A paste still being read when another document is named is dropped.
- **Word files:** pictures alike in `leaveOut` are counted: agreeing to one
  missing picture no longer leaves out a second one like it.
- **Printing:** an editor closed in the same moment as `print()` was called
  answers `false`, as one closed while it asks about printing does.

Then, from a review of this candidate:

- **Saving, opened again:** a document opened again from an older copy on the
  server, before this page's saves arrived, no longer has that copy saved over
  what was written here. `useAutosave` gives what was in `draft`, to show.
- **Saving, drawn anew:** a hook drawn anew for a document while its save is on
  its way takes that save up: a failure is said to it (`failed`, `dirty`), and
  `flush` sends again. With `key`, a document's saving is one, page-wide.
- **Another document:** the page setup, table and crop dialogs close when
  another document is taken, and an extension's `update` kept from the last
  one answers `false` instead of changing a block of the same id.
- **Word files:** each picture left out is known by where it is (`cell` in a
  table) and what it is (`asset`): agreeing to one no longer leaves out
  another that cannot be read on a later try.

And from a review of that one:

- **An editor gone:** nothing asked of it after it is taken away (an
  extension's late `update`, a command on a kept handle) changes anything or
  calls `onChange`. With `key={documentId}`, a late update from A can no longer
  be saved under B.
- **Saving, an undo then another document:** a save on its way when the
  document is left is followed by what is shown, even when an undo took it
  back to what was saved before: that is saved too.
- **Word files:** each block left out is known by its `type`, `version` and a
  print of its data (`content`) as well as its id: another block, or this one
  changed, under the same id is asked about again.

And from a review of that one:

- **An editor gone, every command:** each command of a kept handle answers as
  having done nothing once its editor is taken away: `undo` and `redo` with a
  host's own steps no longer bring one document's content into the next, and
  `print()` answers `false` at once. Every command states its answer, so a new
  one cannot forget.
- **Saving turned off:** what was shown when `enabled` turned false is sent,
  even with a save on its way then. An edit made while it is off is `dirty`
  until `flush`, no longer `saved`. A `flush` sends what is shown when it is
  called: one on its way when saving turns off sends nothing written after.

## 0.2.1 - 2026-12-20

Fixes found in a second review, of 0.2.0.

- **Saving:** the saves of one document go in the order they were sent, also
  when it was left for another and come back to: an older save can no longer
  arrive after a newer one.
- **Printing:** what is printed is what was shown when `print` was called. The
  pages draw what was asked until it has gone, so another document shown
  meanwhile (a key after a pupil's copy) is never what is printed. An editor
  closed while it asks about printing answers `false`, and a second print of the
  same pages while one is made fails with an `InvalidStateError`.
- **Blocks the host keeps:** one cannot be replaced by a version its host does
  not know. Undo and redo go back to any state the editor took, even when a
  block its host does not know came or went with it: every change can be undone.
- **Word files:** `exportDocx` says everything it would leave out at once,
  blocks and pictures, in one `DocxError`. `leaveOut` takes that error's
  `detail` (`DocxOmissions`): only what it lists is left out.

## 0.2.0 - 2026-12-20

Fixes found in a review of 0.1.0. Two of them change what a call does: see
« Word files » and « Printing ».

- **Saving:** `useAutosave` takes `key`, the document's id. An edit not yet
  saved when the same component goes to another document is sent with its own
  document's `save`, never the next one's, and the next one starts saved.
  Turning saving off sends what was left with the `save` it was written under.
- **Blocks the host keeps:** a block that cannot be deleted can no longer be
  replaced by another block under its id. A change that would leave a host's
  block where its `place` says it cannot stand is refused also when something
  is put around it, not only when the block itself is put or moved.
- **Rules that change:** the editor checks its document again when the host
  changes, and a document the new rules refuse can no longer be edited.
- **Word files:** a picture that cannot be read, or that is of a kind Word does
  not show, now stops `exportDocx` (`DocxError`, `pictures`, with each one in
  `detail.pictures`) unless `leaveOut` is set, as blocks already did. A file is
  never written without them unasked.
- **Printing:** `NDocumentPages.print()` fails at once with a `DocumentError`
  for a document that is not right, instead of waiting for ever, and with an
  `AbortError` when the pages are taken away before they are printed. The
  editor's `print()` then gives `false`.

## 0.1.0 - 2026-12-20

- The package carries its licence (MIT), a guide to install it and the
  versions it was checked with. Two examples, a script with no React or
  browser and a React app with a block of its own, are installed from an
  archive of the package outside the repository and checked
  (`test:consumers`), and so are the editor's pages under Next.js.
- A word processor's ribbon (`ribbon`): tabs over two rows of named groups, a
  tab for the table, picture or host's block selected, folding (Ctrl+F1),
  groups put away for want of room, one row on a phone, and keys to go through
  it. The small bar stays the default.
- Blocks of the application drawn and used in the editor: `extensions` on
  `NDocumentEditor` and `NDocumentPages`, with a view for editing, reading and
  print, tools on a tab and keys, checked once (`ExtensionSetupError`,
  `checkExtensions`). `state.extension`, the command `extension`, and a
  definition's `place`.
- Word files: `extensions` handlers for each type of block, to write it as its
  own content and, when asked, keep its data in the file and read it back.
- A host's field inside its block keeps its focus and keys; a drawing that throws
  shows the placeholder, its data untouched.
- Word files: `importDocx` and `exportDocx` in an entry of their own,
  `najm-editor/docx`, for a browser or a script. A file is read as a proposal
  with notices of what changes, and nothing in it leaves the computer. Both
  say how far they are and can be stopped.
- The command `replaceDocument`: another document in the place of this one, its
  page and language with it, as one step.
- `redrawPicture` in `najm-editor/react` makes a Word file's pictures ready
  without writing anew those that need nothing.
- Ctrl+A twice in a row always takes the whole table or document.
- The editor shows its pages as they print, or one sheet on a narrow screen
  (`view`, `zoom`). `NDocumentPages` shows them without an editor, and both
  print them. The three share one layout, which is never in the document.
- Page setup: size, orientation, margins, running lines and page numbers, by a
  dialog or the command `page`.
- What is taller than a page, a picture that cannot be shown and a block the
  host does not draw are said and asked about before printing. Nothing is cut off in silence.
- `dealPages`, `pageRoom` and `pageNumber` in the portable core;
  `firstPageHeader`, an extension's `layout`, `decoratePage`, `onPages` and
  `permissions.print` for the host.
- Tables made and changed: rows, columns, merged cells, a header row, sizes,
  shading and borders. Each cell is written in as a text is, with pictures over
  and under its words.
- Pictures put in from a file, sized, set at a side or beside the words, and
  cropped without losing any of them.
- Tables, pictures, a host's blocks and paragraphs moved by dragging or by keys,
  by mouse and touch, each as one step.
- The commands `insertTable`, `insertImage`, `table`, `picture` and `move`, the
  selections inside a cell, `tableState` and `pictureState`.
- `loadAsset` gives a picture's bytes and size, `EditorHost.loadAsset` those of
  the host's own, and `releasePicture` says when a stored one is no longer held.
  `blob:` and `file:` addresses are never kept in a document.
- The arrows leave a text or a cell from its first or last line, as far across
  the page as they were.
- Selections over several blocks, of a whole block and of a table's cells, by
  mouse, keys and touch. Typing, formatting, cutting and pasting act on all of
  it as one step.
- Rich copy and paste, from Word, Google Docs and web pages, with tables and
  pictures. What would be lost is said first; a paste cancelled, failed or too
  late changes nothing. `storePicture` and `confirmPaste` are the host's.
- Find and replace, indentation and line spacing.
- `applyCommand` and its commands in the portable core, with `DocumentSelection`,
  refusals with a reason, `findInDocument`, `copySelection` and `clipboardText`.
- `useAutosave`, `keepHistory` and `openHistory`: edits kept after a failed
  save, late answers that claim nothing newer, and undo after opening again.
- A host can keep the undo steps itself, and turn mathematics off
  (`EditorHost.math`). `onRefused` receives a `reason` with its problems.
- A page drawn on a server takes no typing until its scripts run.
- `najm-editor/react`: `NDocumentEditor` writes and formats a document's texts,
  with undo, redo, input methods and a read-only view. Its document is the host's, which can
  refuse any change. `najm-editor/styles.css` is its look.
- Several editors on a page share nothing: caret, history and listeners belong
  to each one.
- A document's `defaults`: its font and size.
- `mathExpressions` and `leftToRight`: whole expressions, and those an Arabic
  line keeps from left to right.
- The document, schema version 1: `text`, `table`, `image` and `extension`
  blocks, on a page in millimetres. `createDocument`, `serializeDocument` and
  `openDocument` write and read it. `checkDocument` says what is wrong and where.
- A host brings its own blocks, paragraph annotations, limits, picture
  references and ids (`EditorHost`). Blocks it does not know are kept unchanged,
  with `lockedBlocks`, `checkChange`, `checkBlocks` and `copyBlocks`.
- A document of a later schema is never read as if understood. Its text is
  handed back to the character.
- `textOf`, `paragraphsOf` and `caretStop`: a text's offsets, its soft breaks
  and its caret by whole characters.
- `mathTokens`, with its `MathToken` and `MathPart` types: the fractions,
  powers, indices and roots in a plain text. Extracted from an exam editor in
  use, with the same tokens and offsets.
- Nested brackets are read once each. In the original, every level doubled the
  time: twenty took a quarter of a second, thirty would take minutes.
