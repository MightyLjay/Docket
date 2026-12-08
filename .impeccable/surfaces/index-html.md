---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Surface: Docket board (index.html)

Mode: Operate. The board is the whole app: one screen, one side panel, one card dialog.

Audience and job: interviewers checking front-end engineering in a few minutes, and people keeping a private task board. The job is to add, edit, move and find cards, and to check that nothing is lost offline or across tabs.

Constraints: plain HTML, CSS and JS modules, no dependencies, no third-party requests, served from a sub-path (/Docket/). WCAG 2.2 AA. Drag and drop by keyboard, pointer and touch.

Memorable moment: move a card in one tab and the other tab's column count flips like a station board, while the change lands in the journal.

Unresolved: the name Docket and the sample cards are placeholders the owner may replace.

## Direction contract

THESIS: A departures board for your own work. Every column shows a live split-flap count and every change lands in a timetable journal, so sync and offline behaviour are visible, not claimed. It refuses the category default: grey wells, rounded shadowed cards, avatar stacks, a purple accent.

OWN-WORLD: A board-black band (#15171A) with matte flap tiles (charcoal faces, a dark hairline split, warm-white capitals) and departure yellow (#F7C948) for the primary action, the lifted card and flips. Cool concrete ground, white cards with hairline borders and 4px corners, no shadow except on a lifted card. System UI face; flap cells, counts and times in tabular figures. Timetable density.

STORY: The visitor sees a working board whose sample cards teach the features. They move one, watch its column count flip, open Under the hood and find the change in the journal, then repeat it across a second tab and offline.

FIRST VIEWPORT: Desktop 1280x800. A 64px board band: the flap wordmark DOCKET on the left, then the board name, then status tiles (Saved, Offline ready, Tabs), then search, undo, redo, Under the hood and a yellow New card button on the right. Below, three 304px columns from x=24, each with a header row and flap count, its cards, and Add a card at the foot. On phones the band condenses and a column switcher (tabs with counts) sits above horizontally snapping columns. Signature interaction: the split-flap flip on counts and the wordmark (each cell steps through intermediate characters, 40ms a step, at most 6 steps; instant under reduced motion). Motion grammar: cards glide to new positions (FLIP, 180ms ease-out), including changes from other tabs; nothing else moves.

FORM: Split-flap departure board (a station Solari display), position 4 of 7 on the ordered list; seed: fbe849f8475d9f6c.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
