# Product

<!-- impeccable:product-schema 1 -->

Docket is a showcase project for the owner's portfolio. The owner asked to carry on without an interview, so everything marked "(inferred)" was worked out from the chat and still needs their confirmation.

## Platform

web

## Stack

Delegated (inferred): plain HTML, CSS and JavaScript modules, with no build step, no framework and no dependencies. This matches the owner's portfolio, runs straight from GitHub Pages, and keeps every line small enough for the owner to explain in an interview.

## Users

- **Interviewers and hiring managers (inferred).** They arrive from the portfolio's project list, usually on a laptop between calls, and give it a few minutes. Many will open developer tools. They are looking for front-end engineering judgement: state, storage, offline behaviour and accessibility.
- **People who want a private task board (inferred).** Someone tracking a job search, study or side projects who wants the board on their own device, not on a company's server, and usable with no connection.

## Product Purpose

Docket is a kanban board that works without a network and without an account. Every change is saved on the device as it happens, open tabs stay in step with each other, and after the first visit the whole app works offline.

Success means a visitor can create, edit and move cards by mouse, touch or keyboard alone, can reload or go offline without losing anything, and can see for themselves how that works.

## Positioning

Most kanban demos are a to-do list with drag and drop. Docket shows its own workings live: what is stored, what is cached, which tabs are listening, and a journal of every change. A reviewer can check the offline and sync behaviour instead of taking a README's word for it. (inferred)

Because the board is an operation log, Docket can do without a server what other boards need one for: rewind through history, merge two devices' changes, and measure flow. Its assistant runs on the device by default.

## Operating Context

- Opened from the portfolio, where it is project No. 1, and from the repository's README.
- A typical evaluation (inferred): open it, add a card, drag it, open a second tab side by side, go offline (developer tools or Wi-Fi off) and reload.
- Hosted on GitHub Pages at `/Docket/`, so it must work from a sub-path.

## Capabilities and Constraints

- One board with columns and cards. A card has a title and notes. Multiple boards, due dates, labels, assignees and attachments are out of scope for the first version. (inferred)
- Data lives only in the visitor's browser, in IndexedDB. There is no server and no account. Devices sync directly with each other (a WebRTC link on the same network, or a sync file), and a board can also move as a JSON file, an encrypted file or a share link. Nothing may suggest that a server holds the board.
- Every change is kept in an operation log, so the board can be rewound, restored to any earlier version, merged between devices and measured (flow insights).
- An optional assistant drafts cards, suggests steps and answers questions about the board. It runs on the browser's built-in model where there is one. With the visitor's own Claude API key it can use Claude instead, which sends card text to Anthropic; the interface says so whenever that mode is on.
- Works offline after the first visit through a service worker, and can be installed as an app where the browser allows.
- Keeps open tabs in the same browser in sync.
- Undo and redo for every change.
- No third-party requests: no hosted font services, analytics or CDNs. The one typeface, Barlow Condensed, is self-hosted with the app. The only exception is the Claude API, and only after the visitor adds their own key.

## Brand Commitments

The name "Docket" was chosen for this build and can be replaced (inferred). No logo, voice guide or other assets exist.

## Evidence on Hand

None. There are no users, metrics or testimonials. The sample board's cards are sample content and must read as sample content. Size and speed figures may be quoted only when measured from the build.

## Product Principles

1. Nothing is lost: a change is saved before the interface calls it done, and every destructive action can be undone.
2. Show the engine: the internals are visible on request and never in the way.
3. Every interaction works by keyboard, pointer and touch, and is announced to screen readers.
4. Nothing is needed from the network after the first visit, and no account is ever needed.
5. AI suggests and the person decides: nothing the assistant writes reaches the board until it is reviewed, and it is undoable like any other change.

## Accessibility & Inclusion

WCAG 2.2 AA, matching the portfolio (inferred). Drag and drop must work from the keyboard with live announcements, focus must always be visible, reduced motion is respected, and colour is never the only signal.
