# Docket

A kanban board that works with no connection and no account, styled like a station departures board. Every change is saved in your browser as you make it, open tabs stay in step with each other, and an Under the hood panel shows what is stored, what is cached, how many tabs are open and a journal of every change.

Docket was built as project No. 1 of a front-end portfolio. It is plain HTML, CSS and JavaScript modules, with no framework, no build step and no runtime dependencies. The HTML, CSS and JavaScript come to under 45 KB gzipped. Everything the service worker caches, fonts and icons included, is 19 files and 219 KB.

## Try it

Run it locally with Node 20 or later:

```bash
npm start
```

Then open http://localhost:8000/. Use the server rather than opening `index.html` as a file: a service worker only runs on `localhost` or HTTPS, so offline support needs one.

To publish it, switch on GitHub Pages for this repository: in Settings, open Pages, choose "Deploy from a branch", then pick `main` and `/ (root)`. Docket is then served at `https://mightyljay.github.io/Docket/` within a few minutes. Every path in it is relative, so it runs from that sub-folder as it is.

The sample cards are a short tour:

1. Drag a card to another column, then undo with Ctrl+Z (Cmd+Z on a Mac).
2. Move a card with the keyboard: focus it, press Space, move it with the arrow keys and press Space again to drop it.
3. Open Docket in a second tab, put the tabs side by side and move a card in one. The other tab follows and its column counts flip.
4. Open Under the hood and find that move in the journal, marked with the tab that made it.
5. Go offline (turn off Wi-Fi, or tick Offline in your browser's developer tools) and reload. The board loads and keeps saving.

## What it does

- **Cards and columns.** Add, edit in place, move and delete cards; add, rename, reorder and delete columns. A card has a title and notes.
- **Drag and drop** by mouse, by touch (press and hold, then drag; the board scrolls at the edges) and by keyboard. Every move is announced to screen readers.
- **Undo and redo** for every change, from the toolbar or the keyboard. Deleting a card or a column, importing and resetting each offer Undo in a message as well.
- **Search** filters cards as you type, ignoring case and accents.
- **Saved on the device** in IndexedDB. Export the board as a JSON file and import it on another device; there is no server and no account. Where the browser blocks IndexedDB, Docket keeps the board in memory for that tab, shows "Not saved" in the band and explains why in a message.
- **Offline and installable.** After the first visit everything comes from the service worker's cache, and the browser can install Docket as an app where it supports that.
- **Tabs in step.** A change in one tab appears in every other open tab of the same browser, and the band shows how many are open.
- **Light and dark themes** that follow the system setting.

### Keyboard

| Key | Does |
|---|---|
| N | New card |
| / | Search |
| Enter | Edit the focused card |
| Space | Pick up a card, then drop it |
| Arrow keys | Move between cards, or move a card you picked up |
| Esc | Cancel a move, or close what is open |
| Delete | Delete the focused card |
| Ctrl+Z | Undo (Cmd+Z on a Mac) |
| Ctrl+Shift+Z | Redo |
| ? | Show this list |

## How it works

| File | What it does |
|---|---|
| `js/store.js` | The board as plain data. Each action is a pure function that returns the new board and its inverse; undo and redo replay those inverses. It also validates imported files and writes the journal's wording. |
| `js/db.js` | IndexedDB, with the same interface kept in memory as a fallback. Each change is one transaction across two stores: the board with its revision number, and the journal. |
| `js/sync.js` | Tells other tabs about each new revision over a BroadcastChannel, and counts open tabs with Web Locks. |
| `js/view.js` | Renders the board, keeping each card's element so moves can glide (FLIP, 180 ms), and edits cards in place. |
| `js/drag.js` | Pointer, touch and keyboard drag and drop, with the live announcements. |
| `js/flap.js` | The split-flap counters: each tile steps through the characters in between, 40 ms a step. |
| `js/hood.js` | The Under the hood panel. |
| `js/offline.js` | Registers the service worker, offers updates and reads storage and cache figures. |
| `js/main.js` | Connects the rest: actions, the undo stack, messages, shortcuts and the status line. |
| `sw.js` | The service worker: caches the app on install, serves from the cache first and, with no connection, answers any page request with the cached board. |

What happens when you move a card:

1. The view asks for a `card/move` action.
2. `db.js` reads the board, applies the action and writes the result, with a higher revision number and a journal entry, in one IndexedDB transaction. Reading and writing in the same transaction means two tabs saving at the same moment queue up instead of overwriting each other.
3. The tab posts the new revision on the `docket` BroadcastChannel and keeps the action's inverse for undo.
4. Every other tab that has an older revision reloads the board from IndexedDB and redraws it. Cards glide to their new places and the counts flip, so a change from another tab looks the same as your own.

### Updating the offline copy

The service worker caches the files listed in `FILES` in `sw.js`, in a cache named after `VERSION`. When you change any of them, bump `VERSION` (for example to `'v2'`). Visitors then get the new files in the background and Docket offers a Reload button; the new version takes over only when they choose it. While developing, tick "Update on reload" in your browser's developer tools (Application, then Service workers) instead of bumping the version each time.

`npm test` fails if a file the app loads is missing from `FILES`, or if `FILES` names a file that does not exist.

## Accessibility

Docket aims for WCAG 2.2 AA.

- Everything works from the keyboard, including drag and drop, and focus is always visible (a 3 px ring).
- Moves, undo, redo and deletions are announced through live regions. The split-flap tiles are hidden from screen readers, which get the plain value instead.
- Controls are at least 40 px high, and 44 px for the add rows and the phone column tabs.
- Reduced-motion settings are respected: flips and glides land at once. High-contrast (forced colours) mode keeps tiles, cards and the lifted card visible.
- axe-core finds no violations in any of the 20 states it checks (see Tests).

## Tests

```bash
npm test
```

23 unit tests with Node's built-in test runner, no install needed. They cover every store action and its inverse (including a seeded run of random changes that must undo back to the start), import validation, search, the journal's wording, and the service worker's file list.

```bash
npm install
npx playwright install chromium
npm run test:browser
```

`tests/browser/run.js` starts Docket on a free port and runs three suites in Chromium, each from a fresh browser profile:

- `functional.cjs`: 104 checks covering adding, editing, moving and deleting cards by mouse and keyboard, undo and redo (including an Undo message that has gone stale), search, the column menu, renaming the board, two tabs in step, the panel and journal, export, import (including a broken file), reset, going offline then reloading, a browser that blocks storage, and Docket inside a sandboxed frame.
- `touch.cjs`: 9 checks on a phone-sized screen with real touch events: a swipe scrolls rather than drags, press and hold drags across columns, a tap edits, and the column switcher follows.
- `a11y.cjs`: axe-core in light and dark, at 1280 and 375 px wide, on the board and with the editor, a column menu, the panel and a message open: 20 states in all.

The functional and touch suites also fail on any console error or warning. Screenshots and exported files from the run are kept in a temporary folder, printed at the end.

## Design

- `DESIGN.md` records the design system, "The Departures Board": colours for both themes, type, layout, components and the rules behind them, taken from the shipped CSS.
- `PRODUCT.md` is the product brief. Lines marked "(inferred)" are assumptions still to confirm.
- `.impeccable/design.json` is a machine-readable copy of `DESIGN.md`, and `.impeccable/surfaces/index-html.md` is the design direction the board was built to.
- `.impeccable/config.json` records one design-checker exception, with its reason: "cramped padding" on the journal's frame in `index.html`. It is a false positive, because the table cells inset the text by 8px 10px and the checker only reads the frame's own padding.

## Credits

- Barlow Condensed SemiBold, by the Barlow Project Authors, under the SIL Open Font License 1.1 (`fonts/OFL.txt`). It is self-hosted, so Docket makes no requests to other sites.
- The app icons were drawn for Docket as SVG (`icons/icon.svg`); the PNG sizes were rendered from it in Chromium, and each records that in its metadata.
