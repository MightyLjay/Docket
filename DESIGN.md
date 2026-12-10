---
name: Docket
description: An offline-first kanban board set as a station departures board for your own work.
colors:
  yellow: "#f7c948"
  yellow-hover: "#ffd866"
  yellow-press: "#e7b733"
  yellow-ink: "#15171a"
  board: "#15171a"
  board-2: "#24272c"
  band-line: "#3a3f46"
  band-edge: "#15171a"
  band-ink: "#f4f1e8"
  band-ink-2: "#aeb4bc"
  flap: "#2b2f35"
  flap-split: "#0b0c0e"
  flap-ink: "#f4f1e8"
  ground: "#e8eaed"
  surface: "#ffffff"
  surface-2: "#f1f2f4"
  hover: "rgb(21 23 26 / 0.06)"
  line: "#c9ced5"
  line-strong: "#8a929c"
  ink: "#15171a"
  ink-2: "#4f5762"
  focus: "#15171a"
  ok-band: "#5fd49a"
  danger: "#b42318"
  danger-tint: "#fdecea"
  tint-lift: "#fdf2c9"
  tint-remote: "#fbf6e2"
  board-dark: "#08090b"
  board-2-dark: "#1b1e23"
  band-line-dark: "#2f343b"
  band-edge-dark: "#3a3f46"
  flap-dark: "#31363e"
  ground-dark: "#1a1d22"
  surface-dark: "#23272d"
  surface-2-dark: "#2b3037"
  hover-dark: "rgb(255 255 255 / 0.06)"
  line-dark: "#3a4048"
  line-strong-dark: "#69717c"
  ink-dark: "#ecebe6"
  ink-2-dark: "#a6adb6"
  focus-dark: "#f7c948"
  danger-dark: "#ff8a7a"
  danger-tint-dark: "#3a1f1c"
  tint-lift-dark: "#3a331d"
  tint-remote-dark: "#24221a"
typography:
  display:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "'tnum' 1"
  display-compact:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "'tnum' 1"
  headline:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "0.04em"
  title:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "0.05em"
  tab:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.05em"
  label:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.06em"
  table-head:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.08em"
  flap-count:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "'tnum' 1"
  flap-small:
    fontFamily: "Barlow Condensed, Arial Narrow, Roboto Condensed, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "'tnum' 1"
  board-name:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.45
  card-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.35
  body-small:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
  meta:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum' 1"
rounded:
  tile: "2px"
  inner: "3px"
  radius: "4px"
spacing:
  xxs: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "20px"
  xl: "24px"
  xxl: "32px"
  col-gap: "20px"
  col-w: "304px"
  control: "40px"
  touch: "44px"
  band: "64px"
  panel: "400px"
components:
  band:
    backgroundColor: "{colors.board}"
    textColor: "{colors.band-ink}"
    height: "{spacing.band}"
    padding: "10px 24px"
  flap-tile:
    backgroundColor: "{colors.flap}"
    textColor: "{colors.flap-ink}"
    typography: "{typography.flap-count}"
    rounded: "{rounded.tile}"
    width: "0.8em"
    height: "1.3em"
  flap-tile-flipping:
    textColor: "{colors.yellow}"
  wordmark:
    backgroundColor: "{colors.flap}"
    textColor: "{colors.flap-ink}"
    typography: "{typography.display}"
    rounded: "{rounded.tile}"
    width: "0.78em"
    height: "1.3em"
  button-primary:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.yellow-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.radius}"
    padding: "0 14px"
    height: "{spacing.control}"
  button-primary-hover:
    backgroundColor: "{colors.yellow-hover}"
  button-primary-active:
    backgroundColor: "{colors.yellow-press}"
  button-quiet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "0 14px"
    height: "{spacing.control}"
  button-quiet-hover:
    backgroundColor: "{colors.surface-2}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger}"
    rounded: "{rounded.radius}"
    padding: "0 10px"
    height: "{spacing.control}"
  button-danger-hover:
    backgroundColor: "{colors.danger-tint}"
  tool:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.radius}"
    padding: "0 10px"
    height: "{spacing.control}"
  tool-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  band-tool:
    backgroundColor: "transparent"
    textColor: "{colors.band-ink}"
    rounded: "{rounded.radius}"
    height: "{spacing.control}"
  band-tool-hover:
    backgroundColor: "{colors.board-2}"
  band-tool-open:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.yellow-ink}"
  search-input:
    backgroundColor: "{colors.board-2}"
    textColor: "{colors.band-ink}"
    rounded: "{rounded.radius}"
    padding: "0 34px 0 38px"
    height: "{spacing.control}"
    width: "220px"
  column-title:
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    height: "{spacing.control}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.card-title}"
    rounded: "{rounded.radius}"
    padding: "12px 14px"
  card-lifted:
    backgroundColor: "{colors.tint-lift}"
    padding: "11px 13px"
  card-editor:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "10px 12px 12px"
  field-label:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
  select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.inner}"
    padding: "0 10px"
    height: "{spacing.control}"
  add-card:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.radius}"
    padding: "0 10px"
    height: "{spacing.touch}"
  column-empty:
    textColor: "{colors.ink-2}"
    typography: "{typography.body-small}"
    rounded: "{rounded.radius}"
    padding: "18px 12px"
  menu:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius}"
    padding: "6px"
    width: "212px"
  menu-item:
    textColor: "{colors.ink}"
    rounded: "{rounded.inner}"
    padding: "0 10px"
    height: "{spacing.control}"
  menu-item-hover:
    backgroundColor: "{colors.surface-2}"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    padding: "20px 24px 48px"
    width: "{spacing.panel}"
  panel-title:
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
  journal-head:
    backgroundColor: "{colors.board}"
    textColor: "{colors.band-ink}"
    typography: "{typography.table-head}"
    padding: "8px 10px"
  journal-row-remote:
    backgroundColor: "{colors.tint-remote}"
  toast:
    backgroundColor: "{colors.board}"
    textColor: "{colors.band-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.radius}"
    padding: "8px 8px 8px 16px"
  toast-action:
    backgroundColor: "transparent"
    textColor: "{colors.yellow}"
    rounded: "{rounded.inner}"
    padding: "0 12px"
    height: "{spacing.control}"
  switcher-tab:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.tab}"
    rounded: "4px 4px 0 0"
    padding: "0 12px"
    height: "{spacing.touch}"
  switcher-tab-current:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
  skip-link:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.yellow-ink}"
    rounded: "{rounded.radius}"
    padding: "10px 14px"
---

# Design System: Docket

## Overview

**Creative North Star: "The Departures Board"**

Docket reads like the board over a station concourse. A black band runs across the top with the wordmark, the board's name and its live status set as matte split-flap tiles. Below it, on cool concrete, the columns stand side by side like platforms, each under a ruled title and a flap count. You scan it the way you scan a timetable: dense, aligned, numbers in fixed-width figures, nothing padded out for show.

Colour has one job. Departure yellow signals action and movement: the New card button, a card in your hand, a tile mid-flip, the outline of an open panel toggle. Everything else is board black, charcoal tiles, warm-white capitals, concrete grey and white cards with hairline borders. Surfaces stay flat until something is picked up.

Motion is how the board shows that a change happened. A count flips when it changes, stepping through the characters in between at 40ms a step and showing yellow while it turns. A card glides to its new slot in 180ms, including when the move came from another tab. When the page loads, the board takes its values like a station board: the wordmark flips in, then each column's count rolls in from blank tiles, one column after another. The figures in History flip the same way when they change. A card that another tab added, moved or edited lands washed in the remote tint (the journal's colour for other tabs), which fades to card white over 1.8s. Nothing else moves, and with reduced motion everything lands at once. The board refuses the usual task-board look: grey wells, rounded cards with soft shadows, avatar stacks, a purple accent.

**Key Characteristics:**
- A board-black band over a concrete ground, with white hairline cards.
- One accent, departure yellow, for action and movement.
- Split-flap tiles for the wordmark, counts and times, in Barlow Condensed with tabular figures.
- Flat at rest; shadows only on a lifted card and on layers that float (the column menu, toasts, the overlay panel).
- Timetable density: 40px controls, 8px between cards, 304px columns divided by hairlines.
- A night theme built from the same tokens: a deeper black, lighter tiles, yellow focus rings.

## Colors

Board black, charcoal tiles, concrete and white, with departure yellow as the only signal colour. Every concourse and board token has a night value (the `-dark` keys), applied under `prefers-color-scheme: dark`.

### Primary
- **Departure Yellow** (#f7c948): the primary button, the outline and glyph of an open band toggle, a tile while it flips, the toast's Undo, the skip link, text selection, the caret and focus ring on the band, and status items that need attention (offline, storage warnings). Hover brightens it to **Lamp Yellow** (#ffd866) and a press deepens it to **Brass** (#e7b733). Text on yellow is always **Board Black** (#15171a).

### Neutral
The board:
- **Board Black** (#15171a; night #08090b): the band, toasts and the journal's header row.
- **Raised Board** (#24272c; night #1b1e23): the search well, the title field while renaming, hover on the band's tools.
- **Flap Charcoal** (#2b2f35; night #31363e): tile faces.
- **Flap Split** (#0b0c0e): the hairline between a tile's upper and lower flap.
- **Warm White** (#f4f1e8): tile capitals and text on the band.
- **Band Grey** (#aeb4bc): secondary text on the band: status words, the search placeholder and icon, the toast's close button.
- **Band Rule** (#3a3f46; night #2f343b): the search field's border.
- **Band Edge** (#15171a; night #3a3f46): the band's bottom rule, which only shows at night.

The concourse:
- **Concrete** (#e8eaed; night #1a1d22): the ground under the columns.
- **Card White** (#ffffff; night #23272d): cards, the card editor, menus and the Under the hood panel.
- **Pale Concrete** (#f1f2f4; night #2b3037): hover on menu items and quiet buttons, the editor's title well.
- **Hairline** (#c9ced5; night #3a4048): card borders, column dividers, table and list rules.
- **Strong Hairline** (#8a929c; night #69717c): quiet button borders, the dashed frame of an empty column, menu borders, scrollbar thumbs.
- **Ink** (#15171a; night #ecebe6): text, the 2px rule under column and section titles, the border of a lifted card or open editor, the focus ring by day.
- **Ink Grey** (#4f5762; night #a6adb6): secondary text, idle tool icons, field labels.
- **Hover Wash** (rgb(21 23 26 / 0.06); night rgb(255 255 255 / 0.06)): hover on tools and the add rows.

### Status
- **Signal Red** (#b42318; night #ff8a7a): delete actions and validation errors, with **Red Tint** (#fdecea; night #3a1f1c) as the hover fill.
- **Band Green** (#5fd49a): the check beside Saved on the band.
- **Lift Tint** (#fdf2c9; night #3a331d): the face of a lifted card, and the notice shown without JavaScript.
- **Remote Tint** (#fbf6e2; night #24221a): journal rows written by another tab.

### Data
Charts use a separate categorical set, `--series-1` to `--series-8`, in a fixed order and only inside the History panel's charts: Blue (#257de0; night #338ced), Orange (#f47230; night #e76624), Teal (#00b894; night #00a888), Amber (#f2a600; night #d28e05), Pink (#ee7fac; night #e24d8b), Green (#008a17; night #0aac23), Violet (#6a4ce2; night #9887ef) and Red (#ec4647; night #eb6263). Each column keeps its colour as others come and go, and a ninth column folds into "Other". The set was checked for colour-blind separation against card white and the night card; some steps fall below 3:1 against the surface, so every chart is labelled in text and has a table view. A chart with one series uses ink grey, not a series colour.

### Named Rules
**The Departure Yellow Rule.** Yellow means act, or moving. On a resting board the New card button is the only yellow; anything else that turns yellow is the primary action of an open form, a card in hand, a tile mid-flip, an open toggle or a warning. Yellow never fills a surface, a column or a stripe.

**The Two Inks Rule.** Text on board black is warm white or band grey; text on the concourse is ink or ink grey. Yellow and red are the only colours that cross over, and only as signals.

## Typography

**Display Font:** Barlow Condensed 600 (with Arial Narrow, Roboto Condensed, sans-serif), self-hosted as two woff2 subsets under the SIL Open Font License.
**Body Font:** the system UI face (system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif).

**Character:** A condensed signage face for anything a station board would show, and the reader's own system face for everything they type and read. One weight of Barlow (600) does all the signage.

### Hierarchy
- **Display** (600, 1.375rem, line-height 1, in flap tiles): the DOCKET wordmark. **Display compact** (1.125rem) takes over at 959px and narrower.
- **Headline** (600, 1.5rem, 1.1, 0.04em, uppercase): the Under the hood panel title.
- **Title** (600, 1.0625rem, 1.15, 0.05em, uppercase): column titles and panel section titles.
- **Tab** (600, 0.9375rem, 1, 0.05em, uppercase): the phone column switcher.
- **Label** (600, 0.8125rem, 1.2, 0.06em, uppercase): field labels in the card editor.
- **Table head** (600, 0.75rem, 1, 0.08em, uppercase): the journal's header row.
- **Flap count** (600, 0.9375rem, tabular, in tiles): column counts. **Flap small** (0.8125rem) carries the saved time and the open-tab count on the band.
- **Board name** (system face, 600, 1.125rem, 1.2): the board's name in the band, cut with an ellipsis at 26ch. It is the page's h1, so it stays a step above the 1.0625rem column titles.
- **Body** (400, 0.9375rem, 1.45): base text, inputs, buttons and toasts.
- **Card title** (500, 0.9375rem, 1.35): the title on each card.
- **Body small** (400, 0.875rem, 1.4): panel facts, the notes field, empty columns, the shortcut list.
- **Caption** (400, 0.8125rem, 1.4): status words, card notes (clamped to two lines), panel notes, journal cells.
- **Meta** (400, 0.75rem, tabular): the created and edited line in the card editor.

### Named Rules
**The Signage Rule.** Barlow Condensed appears only in uppercase, tracked 0.04em to 0.08em, or inside flap tiles. Card text, buttons, inputs and running text stay in the system face, and a title being renamed switches to the system face while you type.

**The Tabular Figures Rule.** Any number that can change (counts, times, sizes, the journal's times and tab numbers, the editor's dates) uses tabular figures, so a flip or an update never nudges its neighbours.

## Layout

One fixed screen: the band on top (64px minimum) and the workspace below it. The workspace clips, so nothing can make the page itself scroll. The board scrolls sideways and each column scrolls its own cards.

- **Columns:** 304px wide (`col-w`), divided by a 1px hairline with 20px either side (`col-gap`). The first column starts 24px from the left edge, the band's inset too; the board pads 20px above and 24px below.
- **Column anatomy:** a 40px head holding the title and flap count, ruled underneath in 2px ink with 8px under the text and 12px before the card list. Cards sit 8px apart, and Add a card closes the column in a 44px row.
- **Under the hood:** a 400px panel docked to the right of the board (up to 420px when it overlays the board below 1100px), padded 20px 24px 48px, with sections 32px apart. Fact rows use a 116px label column.
- **Rhythm:** even pixels throughout. 8, 12, 20 and 24 carry the structure; 4, 6, 10 and 14 sit inside components.
- **Targets:** 40px controls on every device, the column menu included; the add rows, the phone tabs and the phone column menus are 44px.

The band gives way in steps (max-width):
- **1599px:** status words move to screen readers; the icons, the saved time and the tab count stay. A warning (Offline, Not saved) keeps its word at every width.
- **1439px:** the Under the hood label shortens to "Hood" (the button is still named Under the hood).
- **1279px:** the History and Assistant labels hide, and search narrows to 184px.
- **1099px:** the panel overlays the board from the right, up to 420px wide.
- **959px:** the band wraps to two rows: wordmark, name, status, panel toggle and New card, then a full-width search with undo and redo.
- **720px:** the phone layout. Columns are the viewport width less 64px with a 16px gap and snap one at a time; a switcher of tabs with flap counts sits above them; status joins the search row; the History, Assistant and Under the hood toggles become 44px targets with a signage caption under the icon (condensed capitals, 0.6875rem; dropped below 340px so the board name keeps its room); the New card label and keycap hide; the column menu grows to 44px; each column head keeps only its menu and rule, because the switcher names and counts the column (the title stays for screen readers and returns while renaming); columns after the first lose their hairline; the switcher's row is reserved so the board does not jump as it fills in.
- **480px:** the saved time hides.

Safe-area insets pad the band, board and switcher on phones with a notch.

### Named Rules
**The Platform Rule.** Above the phone layout, columns keep their 304px width at every screen size. A wide screen shows more columns, never wider ones.

## Elevation & Depth

Flat by default. Cards, columns, the band and the docked panel sit on the ground with 1px hairlines and no shadow. Depth appears only for something in hand or something floating above the board, and the night theme deepens those shadows so they still read on black.

### Shadow Vocabulary
- **Lift** (`box-shadow: 0 12px 28px rgb(21 23 26 / 0.2), 0 3px 8px rgb(21 23 26 / 0.14)`; night `0 14px 32px rgb(0 0 0 / 0.55), 0 3px 8px rgb(0 0 0 / 0.4)`): a card picked up by pointer, touch or keyboard.
- **Float** (`box-shadow: 0 10px 30px rgb(21 23 26 / 0.18), 0 2px 8px rgb(21 23 26 / 0.12)`; night `0 12px 34px rgb(0 0 0 / 0.5), 0 2px 8px rgb(0 0 0 / 0.35)`): the column menu.
- **Toast** (`box-shadow: 0 14px 36px rgb(0 0 0 / 0.3), 0 3px 10px rgb(0 0 0 / 0.22)`): toasts, in both themes.
- **Overlay edge** (`box-shadow: -14px 0 36px rgb(21 23 26 / 0.18)`): the panel when it overlays the board at 1099px and narrower.

### Named Rules
**The Flat Until Lifted Rule.** Hover changes a card's border from hairline to strong hairline in 120ms and never its elevation. A card earns a shadow only when it leaves its slot.

## Shapes

Square-shouldered with small radii, like enamel signs and printed timetables. Components take a 4px corner: cards, buttons, inputs, menus, toasts and the journal's frame. Elements nested inside them take 3px: menu items, the rename field, editor fields, toast buttons, keycaps. Flap tiles take 2px, and the phone switcher's tabs round only their top corners.

Lines do the structural work: 1px hairlines between columns and around cards, a 2px ink rule under titles, a 2px dashed outline where a lifted card's slot was, and 1px dashes around an empty column and the Add a column row. Icons are 1.75px strokes with round caps and joins, 20px in toolbars and 16px in the status line.

### Named Rules
**The Four Pixel Rule.** No component corner goes past 4px, and nothing is pill-shaped. Scrollbar thumbs, at 6px, are browser chrome and sit outside the rule.

## Components

### Buttons
- **Shape:** 4px corners, 40px tall, labels at 600 weight, 20px icons with an 8px gap.
- **Primary:** departure yellow with board black text, padded 0 14px: New card, Done in the card editor, Add card in the composer. Hover turns it lamp yellow, a press turns it brass.
- **Quiet:** card white with a strong hairline border and ink text, filling pale concrete on hover: Cancel in the composer, and Open Docket in another tab, Export and Import in the panel.
- **Risky:** card white with a signal red border and red text, filling red tint on hover, set apart below a hairline with a sentence saying what it replaces: Replace with the sample board.
- **Disabled:** any button at 40% opacity with a not-allowed cursor. On the time bar a disabled Restore this version becomes a band-rule outline with band-grey text instead, so it reads as unavailable rather than broken.
- **Keycap:** New card carries its shortcut, N, as a small keycap in board black at 35% on the yellow.
- **Danger:** signal red text with no fill, padded 0 10px, filling red tint on hover: Delete in the card editor.
- **Tools:** transparent icon buttons, 40px square or with a label, in ink grey; hover washes the background and darkens the icon to ink. On the band they are warm white with a raised board hover, and an open toggle is outlined in yellow on the raised board with a yellow glyph, so New card stays the only solid yellow.
- **Focus:** a 3px ring offset 2px, ink by day and yellow at night; on the band and in toasts it is always yellow.

### Cards / Containers
- **Corner Style:** 4px.
- **Background:** card white with a 1px hairline border.
- **Shadow Strategy:** none at rest; the lift shadow once picked up (see Elevation & Depth).
- **Internal Padding:** 12px 14px, with 4px between the title and up to two lines of notes in ink grey.
- **States:** hover darkens the border. A lifted card gets a 2px ink border, the lift tint and the lift shadow, with its padding trimmed to 11px 13px so it keeps its size, and the slot it left shows a 2px dashed outline. Search hides cards that don't match.
- **Editing in place:** a card opens into an editor with a 2px ink border: the title in a pale concrete well, notes in a strong hairline box, a column select, the created and edited line, then Delete on the left and Done on the right.

### Inputs / Fields
- **Style:** 40px high with 3px corners and a strong hairline border on card white (the column select, the notes field). The search field on the band is a raised board well with a band rule border, 38px of left padding for its icon, and a "/" keycap that hides on focus or once there is text.
- **Focus:** a 2px ring offset 1px, ink by day and yellow at night; the band's search drops its border for a 2px yellow ring.
- **Error:** an empty card title gets a signal red border and a 600-weight red message beneath it.

### Navigation
The band is the only navigation: wordmark, board name (click to rename), status, search, undo, redo, the History, Assistant and Under the hood toggles, and New card. The band gives way in steps so the board name keeps its room: below 1600px the status words go (the icons stay, with a tooltip, and a warning keeps its word), below 1440px the Under the hood label shortens to Hood, below 1280px the History and Assistant labels go, below 960px search drops to a second row, and below 480px the wordmark shortens to its first tile. Only one side panel is open at a time. On phones a switcher above the columns names each column with its flap count; the current tab is card white with hairline sides, and tapping a tab snaps the board to that column.

### Split-flap tiles
The signature component. Each character sits on its own tile: a flap charcoal face, a warm-white capital, 2px corners, 0.8em by 1.3em, 2px apart (3px in the wordmark), with a 1px split line running behind the glyph. When the value changes, each tile steps through the characters in between, 40ms a step and at most six steps, staggered left to right. The upper flap darkens as it falls on each step (a 34% black shade, rgb(0 0 0 / 0.34)), and the glyph shows yellow while it turns, settling back 220ms after its last step. A colon or full stop stands between tiles without a face. Tiles carry the wordmark, column counts, switcher counts, the saved time and the open-tab count; screen readers get the plain value instead. Each band status item is a button that opens Under the hood at its section, so its meaning is one tap away on touch and keyboard. While time-travelling, the Saved item gives way to a yellow "Viewing the past" that keeps its word. While a search is on, column and switcher counts show the cards that match, and a card-white line under the band says how many matched, with Clear search.

### Toast
Board black with warm-white text, 4px corners, padded 8px 8px 8px 16px, centred at the bottom of the screen and up to 560px wide. The action, usually Undo, is 700-weight yellow text in a 40px target; the close button is band grey. Toasts sit in a polite live region.

### Journal
The panel's change log, set as a timetable. A sticky board-black header row in the table head style, then one row per change: time and tab in tabular ink grey, the verb at 600 weight, the detail beneath in ink grey. Rows that came from another tab are washed in remote tint. The table scrolls inside a 4px hairline frame up to 340px tall.

### Side panels
History, Assistant and Under the hood share one frame: card white, 400px wide docked and up to 420px sliding over the board below 1100px. Under the hood opens on the Journal, then what is saved, offline, tabs, sync, your data and the keyboard list. A chart with nothing to plot yet is replaced by one sentence saying what it will show and when. Each opens with a condensed uppercase title and a close tool, and sections sit under the 2px ink rule. Figures in History are stat tiles: a hairline box, the label in ink grey at 0.75rem and the value on flap tiles (1.25rem), the same tiles as the column counts. Empty states (No cards yet, No matching cards, Drop here) are set as signage: condensed capitals at 0.9375rem, tracked 0.08em, in ink grey inside a dashed strong hairline.

### Charts
Thin marks on card white: bars with 4px rounded tops anchored to the baseline, a 2px surface gap between bars and between stacked areas, a hairline baseline and no grid. Axis labels are 0.75rem ink grey at the ends only. Hovering or focusing a bar or a day shows a toast-style tooltip (board black, warm-white text) and, on the flow chart, a 1px ink crosshair. Under every chart a "Show as a table" disclosure opens the same figures as a table.

### Time bar
A board-black strip floating above the bottom of the screen, up to 760px wide, with 4px corners and the float shadow. The top line is the time in flap tiles and the change at that step, in warm white with the date and step count in band grey. Below it: Play, the range slider (yellow thumb), Restore this version (primary) and Back to now (a band-outlined button). While it is open the board can be read but not edited: add rows, menus and the band's other tools are hidden. On phones the controls wrap to two rows.

### Dialog
A native modal dialog: card white, 4px corners, the float shadow over a board-black scrim at 55%, up to 480px wide. Title and close tool as in the panels; actions sit on the right with the primary one last. The link dialog shows its QR code on white with a 4-module quiet zone in both themes, the code beneath it in a monospace box with a Copy tool, and a camera view where the browser can scan.

### Assistant
Fields and buttons as elsewhere. Suggested questions are chips: 40px tall, a strong hairline border and 4px corners, never pills. Drafted cards are listed as checkboxes, each with the card's title and notes, and only Add N cards (primary) puts them on the board. A card whose notes hold a checklist shows its progress ("2 of 5 steps done") in ink grey under the notes.

### Column menu
Card white, a 1px strong hairline border, 4px corners, 6px padding and the float shadow, at least 212px wide. Items are 40px rows with an ink grey icon and 3px corners; hover fills pale concrete and Delete column is signal red.

## Do's and Don'ts

### Do:
- **Do** keep departure yellow (#f7c948) for the primary action, a card in hand, flipping tiles, the outline of open band toggles and warnings.
- **Do** keep the series colours inside charts, in their fixed order, with a text label or table for every value.
- **Do** show any count or time that can change as flap tiles or in tabular figures.
- **Do** keep cards flat at rest: card white, a 1px hairline, 4px corners, 12px 14px padding.
- **Do** head every column and panel section with a condensed uppercase title over a 2px ink rule.
- **Do** give every control a 40px target (44px for add rows and phone tabs) and a visible focus ring: ink by day, yellow at night and on the band.
- **Do** reach colours through the custom properties so the night theme follows.
- **Do** give every animation a reduced-motion path that lands instantly.

### Don't:
- **Don't** use grey wells, rounded cards with soft shadows, avatar stacks or a purple accent.
- **Don't** spread yellow onto surfaces, column backgrounds, resting borders or decorative stripes.
- **Don't** set card text, buttons, inputs or paragraphs in Barlow Condensed, or set the condensed face in lowercase.
- **Don't** lift, scale or shadow a card on hover; hover changes the border colour only.
- **Don't** animate anything that didn't change. The board taking its values on load (the wordmark, then the column counts) is the only entrance.
- **Don't** round a component corner past 4px or use pill shapes.
- **Don't** widen columns to fill a big screen; show more columns instead.
