# Docket

A kanban board that works with no connection and no account, styled like a station departures board. Every change is saved in your browser as you make it, open tabs stay in step with each other, and an Under the hood panel shows what is stored, what is cached, how many tabs are open and a journal of every change.

**Live:** https://mightyljay.github.io/Docket/

<p><img src="docs/board.webp" width="960" height="825" alt="Docket on a laptop: To do and Doing columns with split-flap counts of 04 and 01, and the Under the hood panel open on its journal of the last four changes, each with its time and the tab that made it."></p>
<p><img src="docs/phone.webp" width="270" height="550" alt="Docket on a phone: a switcher with counts for To do, Doing and Done above the To do column and its four cards."> <img src="docs/time-travel-phone.webp" width="270" height="550" alt="The time bar on a phone, stepped back to step 2 of 5, with Restore this version and Back to now."></p>

Every change is also kept as an operation in a log, and the board is whatever that log adds up to. That one idea gives Docket four things most boards need a server for:

- **Time travel.** Drag a slider back through every change the board has had, watch it rewind, and restore any earlier version.
- **Device sync with no server.** Two devices link directly (WebRTC, started from a QR code) or swap a sync file, and their histories merge. Changes made on both sides while apart are all kept.
- **Flow insights.** How long cards take to finish, where they wait, what finished each day and what has been waiting longest, all worked out in the browser from the log.
- **An assistant.** It turns notes into draft cards, breaks a card into steps and answers questions about the board. It runs on the model built into the browser where there is one, or on Claude with your own API key.

Docket was built as project No. 1 of a front-end portfolio. It is plain HTML, CSS and JavaScript modules, with no framework, no build step and no runtime dependencies. The HTML, CSS and JavaScript come to about 98 KB gzipped. Everything the service worker caches, fonts and icons included, is 30 files and about 400 KB.

## Try it

Run it locally with Node 20 or later:

```bash
npm start
```

Then open http://localhost:8000/. Use the server rather than opening `index.html` as a file: a service worker only runs on `localhost` or HTTPS, so offline support needs one.

It is live at https://mightyljay.github.io/Docket/, published by GitHub Pages from the `gh-pages` branch. Don't push to that branch by hand: push to `main`, and once the tests pass, CI publishes it to `gh-pages` and the site updates within a minute or two (see [Continuous integration](#continuous-integration)). A `.nojekyll` file tells Pages to serve the files as they are. `404.html` is the page Pages shows for any missing address under `/Docket/`; it pins its links to that folder with a `<base>`, so it only works there, not on `npm start`. Every path in Docket is relative, so it runs from the `/Docket/` sub-folder as it is.

The sample cards are a short tour:

1. Drag a card to another column, then undo with Ctrl+Z (Cmd+Z on a Mac).
2. Move a card with the keyboard: focus it, press Space, move it with the arrow keys and press Space again to drop it.
3. Open Docket in a second tab, put the tabs side by side and move a card in one. The other tab follows and its column counts flip.
4. Open Under the hood and find that move in the journal, marked with the tab that made it.
5. Go offline (turn off Wi-Fi, or tick Offline in your browser's developer tools) and reload. The board loads and keeps saving.
6. Press H and drag the slider back. The board rewinds one change at a time.
7. Open Under the hood on a laptop, choose Link a device and scan the code with a phone on the same Wi-Fi. Move a card on either one.

## What it does

- **Cards and columns.** Add, edit in place, move and delete cards; add, rename, reorder and delete columns. A card has a title and notes.
- **Drag and drop** by mouse, by touch (press and hold, then drag; the board scrolls at the edges) and by keyboard. Every move is announced to screen readers.
- **Undo and redo** for every change, from the toolbar or the keyboard. Deleting a card or a column, importing and resetting each offer Undo in a message as well.
- **Search** filters cards as you type, ignoring case and accents.
- **Saved on the device** in IndexedDB. Export the board as a JSON file and import it on another device; there is no server and no account. Where the browser blocks IndexedDB, Docket keeps the board in memory for that tab, shows "Not saved" in the band and explains why in a message.
- **Offline and installable.** After the first visit everything comes from the service worker's cache, and the browser can install Docket as an app where it supports that.
- **Tabs in step.** A change in one tab appears in every other open tab of the same browser, and the band shows how many are open.
- **Light and dark themes** that follow the system setting.
- **History.** The History panel (H) opens a time bar: a slider over every change, with Play, and Restore this version, which is itself one undoable change. The same panel shows flow insights: cards finished in the last 14 days, the typical time to finish, a chart of what finished each day, how many cards sat in each column over time, the average time a card spends in each column, and the cards waiting longest. Each chart has a table view.
- **Link a device.** One device shows a QR code; the other scans it (or opens the link, or pastes the code) and shows a reply code; the first scans that, and the two are linked. From then on each change goes straight to the other device. There is no server in between, and no STUN or TURN server either, so it works between devices on the same network. Away from it, Save a sync file on one device and Merge it on the other.
- **Merging.** Both devices keep every change. Two people moving the same card end with it where the later move put it; a card one deleted while the other edited stays deleted. Two boards that never shared a history cannot be merged, so Docket asks before replacing one with the other, and offers Undo.
- **Share a board as a link.** The whole board is compressed into the link's `#` fragment, which browsers do not send to servers. Opening it asks before replacing anything.
- **Protected export.** Tick "Protect with a passphrase" and the exported file is encrypted (AES-GCM, with a key derived by PBKDF2 at 310,000 rounds). Import asks for the passphrase.
- **Save to a file.** In browsers with the File System Access API (Chrome and Edge on a computer), pick a file once and Docket writes the board to it after every change.
- **Assistant.** Draft cards from pasted notes (you tick the ones to keep, and one Undo removes them all), suggest steps for a card as a checklist in its notes, and ask about the board ("What looks stuck?"). See [The assistant and your data](#the-assistant-and-your-data).

### Keyboard

| Key | Does |
|---|---|
| N | New card |
| H | History: step back through time |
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
| `js/history.js` | The operation log: replaying it into a board, merging two logs, the timeline for time travel and the figures for flow insights. |
| `js/travel.js` | The time bar. |
| `js/insights-view.js` | Draws the insights: figures, two SVG charts with tooltips and table views, the time-in-column bars and the waiting list. |
| `js/devices.js` | Linking devices: the WebRTC connection, the codes that start it (compressed to fit a QR code) and the linking dialog. |
| `js/qr.js` | A small QR code encoder that draws SVG. |
| `js/share.js` | Share links, passphrase encryption and saving to a file. |
| `js/ai.js` | The assistant's two engines (the browser's built-in model and the Claude API) and the board summary they read. |
| `js/assistant.js` | The Assistant panel. |
| `js/dialog.js`, `js/panel.js` | The shared dialog and side panel behaviour. |
| `js/main.js` | Connects the rest: actions, the undo stack, messages, shortcuts and the status line. |
| `sw.js` | The service worker: caches the app on install, serves from the cache first and, with no connection, answers any page request with the cached board. |

What happens when you move a card:

1. The view asks for a `card/move` action.
2. `db.js` reads the board, applies the action and writes the result, with a higher revision number and a journal entry, in one IndexedDB transaction. Reading and writing in the same transaction means two tabs saving at the same moment queue up instead of overwriting each other.
3. The tab posts the new revision on the `docket` BroadcastChannel and keeps the action's inverse for undo.
4. Every other tab that has an older revision reloads the board from IndexedDB and redraws it. Cards glide to their new places and the counts flip, so a change from another tab looks the same as your own.

### The operation log

Each saved change is also stored as an operation: the action, the device that made it and a Lamport clock (one more than the highest clock that device has seen). Sorting every operation by clock, then device, gives one order that every device agrees on, and replaying them in that order from an empty board gives the board. Store actions are pure and treat a step that no longer fits (moving a card that was deleted) as doing nothing, so any two devices that hold the same set of operations show the same board, whatever order the operations arrived in. Merging is taking the union of two sets.

A whole-board change (import, reset, a shared board, restoring an earlier version) is saved as the individual steps that make it, so it merges with changes made meanwhile elsewhere rather than overwriting them.

Every history starts with the same first operation, the sample board, so two devices that have never met can still merge. A board imported from a file joins its history as ordinary steps.

### Updating the offline copy

The service worker caches the files listed in `FILES` in `sw.js`, in a cache named after `VERSION`. When you change any of them, bump `VERSION` (for example to `'v2'`). Visitors then get the new files in the background and Docket offers a Reload button; the new version takes over only when they choose it. While developing, tick "Update on reload" in your browser's developer tools (Application, then Service workers) instead of bumping the version each time.

`npm test` fails if a file the app loads is missing from `FILES`, or if `FILES` names a file that does not exist. `node scripts/check-cache-version.js origin/gh-pages` fails if a file in `FILES` differs from what is live but `VERSION` does not, and CI runs it before every deploy.

## The assistant and your data

The assistant picks its engine in this order:

1. **On this device.** Where the browser has a built-in language model (Chrome's Prompt API), Docket uses it. Nothing leaves the device. The browser may download the model the first time.
2. **Claude, with your key.** Paste a Claude API key in the Assistant panel to use Claude where there is no built-in model, or to choose it over one. Your request, including the text of your cards, then goes from your browser to Anthropic's API (`api.anthropic.com`), and the panel says so. The key is kept in this browser's local storage only: it is never exported, shared, synced or written into a share link, and Forget the key removes it. Use a key with a spending limit, since anyone with access to this browser profile can read it.

With neither, the assistant's tasks stay hidden and the panel explains how to turn one on. Everything the assistant drafts is shown for review before it touches the board, and card text is passed to the model as data with an instruction not to follow anything written inside it.

## Accessibility

Docket aims for WCAG 2.2 AA.

- Everything works from the keyboard, including drag and drop, and focus is always visible (a 3 px ring).
- Moves, undo, redo and deletions are announced through live regions. The split-flap tiles are hidden from screen readers, which get the plain value instead.
- Controls are at least 40 px high, and 44 px for the add rows and the phone column tabs.
- Reduced-motion settings are respected: flips and glides land at once. High-contrast (forced colours) mode keeps tiles, cards and the lifted card visible.
- The time bar's slider announces each step ("Step 4 of 12. Dec 9, 10:12. Moved “Plan” to Doing."), charts have table views and figures in text, and the link dialog works without a camera by copying and pasting codes.
- axe-core finds no violations in any of the 36 states it checks (see Tests).

## Tests

```bash
npm test
```

37 unit tests with Node's built-in test runner, no install needed. They cover every store action and its inverse (including a seeded run of random changes that must undo back to the start), import validation, search, the journal's wording, the service worker's file list, and the operation log: replay, merging (two devices making random changes in random orders must end on the same board), the timeline and the insights, and actions from another device or a file that try to smuggle in bad data.

```bash
npm install
npx playwright install chromium
npm run test:browser
```

`tests/browser/run.js` starts Docket on a free port and runs five suites in Chromium, each from a fresh browser profile:

- `functional.cjs`: 115 checks covering adding, editing, moving and deleting cards by mouse and keyboard, undo and redo (including an Undo message that has gone stale), search (including counts that follow the matches and a card added while the search hides it), the count that appears as a title nears its limit, the column menu, renaming the board, two tabs in step, the panel and journal, export, import (including a broken file), reset, going offline then reloading, a browser that blocks storage, and Docket inside a sandboxed frame.
- `touch.cjs`: 9 checks on a phone-sized screen with real touch events: a swipe scrolls rather than drags, press and hold drags across columns, a tap edits, and the column switcher follows.
- `features.cjs`: 74 checks on time travel, insights, merging by sync file (both directions, and twice), linking two browsers over a real WebRTC connection, refusing to merge unrelated boards, share links, protected export, saving to a file, and the assistant on both engines (with a stand-in for the built-in model and for the Claude API, so no real request is made).
- `regressions.cjs`: 27 checks that keep bugs found in review fixed: undo while looking at the past, undo after a merge, Enter in a dialog, one dialog replacing another, shortcuts behind a dialog, an edit saved before time travel, messages clear of the time bar, two linked devices whose boards began differently (including changes that arrive while one is deciding), and a share link built to expand to gigabytes.
- `a11y.cjs`: axe-core in light and dark, at 1280 and 375 px wide, on the board and with the editor, a column menu, each panel, the link dialog, the time bar and a message open: 36 states in all.

The functional, touch, feature and regression suites also fail on any console error or warning. Screenshots and exported files from the run are kept in a temporary folder, printed at the end.

### Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: the unit tests, the cache version check and all five browser suites in Chromium. When a push to `main` passes, the workflow pushes that commit to `gh-pages`, which publishes it. The push is never forced, so if `gh-pages` has commits that `main` lacks, the deploy fails instead of discarding them.

### Check it on real devices

The browser suites run in desktop Chromium, so a few things need a real phone and other browsers. Use the live site, and tick each one off after a release that touches it.

| Check | How | Expect |
|---|---|---|
| Link a phone and a laptop | Both on the same Wi-Fi. Laptop: Under the hood, Link a device. Phone: scan the code, then show the reply code to the laptop. | "Linked". A card moved on either one moves on the other within a second. |
| Sync after time apart | Link the two, turn the phone's Wi-Fi off, change a card on each, then Save sync file on one and Merge it on the other. | Both changes are kept on both devices. |
| Install as an app | Android Chrome: Install app. iPhone Safari: Share, Add to Home Screen. Then turn on airplane mode and open it. | It opens offline from the home screen and keeps saving. |
| Touch drag on an iPhone | Safari: press and hold a card, drag it to another column; swipe the board sideways. | Holding picks the card up; a swipe scrolls and never drags. |
| Firefox keeps the board | Firefox on a computer: make your first change. | Firefox asks to store data persistently. After Allow, Under the hood shows Kept: Yes. |
| A screen reader | VoiceOver (Mac or iPhone) or NVDA (Windows): focus a card, press Space, an arrow key, then Space. | Each step is read out, ending with the card's new column. |

## Design

- `DESIGN.md` records the design system, "The Departures Board": colours for both themes, type, layout, components and the rules behind them, taken from the shipped CSS.
- `docs/og-image.png` is the picture shown when a link to Docket is shared (1200 × 630, with the Open Graph and X tags in `index.html`). It is rendered from `docs/og-image.html`, which uses the app's own stylesheet and fonts: run `npm start`, open `/docs/og-image.html` at 1200 × 630 and take a screenshot. `docs/` also holds the README's screenshots.
- `PRODUCT.md` is the product brief. Lines marked "(inferred)" are assumptions still to confirm.
- `.impeccable/design.json` is a machine-readable copy of `DESIGN.md`, and `.impeccable/surfaces/index-html.md` is the design direction the board was built to.
- `.impeccable/config.json` records one design-checker exception, with its reason: "cramped padding" on the journal's frame in `index.html`. It is a false positive, because the table cells inset the text by 8px 10px and the checker only reads the frame's own padding.

## Credits

- Barlow Condensed SemiBold, by the Barlow Project Authors, under the SIL Open Font License 1.1 (`fonts/OFL.txt`). It is self-hosted, so Docket makes no requests to other sites.
- The app icons were drawn for Docket as SVG (`icons/icon.svg`); the PNG sizes were rendered from it in Chromium, and each records that in its metadata.
