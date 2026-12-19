# App shell: the layout, the app bar and the tab titles (SHL)

The app shell is `src/App.tsx`, `src/main.tsx`, `src/components/GlobeLayout.tsx`,
`src/components/AppBar.tsx` and `src/components/Footer.tsx`. The globe it frames is GLB's.

### SHL-C01 Layout
Up: SHL-01, SHL-02, SHL-03, SHL-09, EXR-31

`src/components/GlobeLayout.module.css` and `src/App.tsx`:

| Rule | Value |
|---|---|
| wide-screen breakpoint | `min-width: 48em` (768px, Mantine's `sm`) |
| wide: column | 320px wide, on the left, full height, a right border |
| phone: order | globe on top (`flex-direction: column-reverse`), column below |
| phone: column | at most 50dvh, scrolls inside itself |
| phone: globe | at least 50dvh |
| column padding (the gutter) | 16px |
| root | fixed to the viewport, 100dvh, `overflow: hidden` |
| the on-screen keyboard | `index.html`'s viewport meta has `interactive-widget=resizes-content`, so an open keyboard shrinks the root rather than covering the column (EXR-31) |
| pages that hide the globe at phone width (`NO_PHONE_GLOBE`) | `['/settings', '/credits']` (the pages SHL-04's table marks `hidden`); the globe stays mounted with `display: none` |
| colour scheme | Mantine, forced dark |

The router's basename is `import.meta.env.BASE_URL` without its trailing slash (`/` stays `/`),
in `src/main.tsx`.

### SHL-C02 The app bar
Up: SHL-06, SHL-07

`src/components/AppBar.tsx`, rendered by `src/App.tsx` at the top of the column, above `<main>`
and outside `<Routes>`, so every route gets it and it never remounts. The bar: the app's name
(Home), Play, Progress and Settings. Each link goes to its page's path (SHL-04).

| Link | Text | Current (`aria-current="page"`) when the path is |
|---|---|---|
| Home | `Geography Trainer` | `/` |
| Play | `Play` | Play's path, or anything under `/play/` |
| Progress | `Progress` | Progress's path, or anything under `/progress/` |
| Settings | `Settings` | Settings' path |

The bar is a `<nav>` with `aria-label="Main"`. Following the current page's own link does not
navigate (SHL-07's same page). It keeps to the column's 16px gutter and sticks to the top of the
column as it scrolls, on the column's background.

On a pathname change (not a search or hash change) the column's `scrollTop` goes to 0, and focus
moves to the page's first `h1`, made focusable with `tabIndex={-1}`, or else to the column. The
first load is not a change, and neither is a redirect it makes before the learner has followed any
link (an unknown address replaced by `/`, SCR-C05): focus stays where the browser put it.

A bar link that is the current page by the rule above does not navigate for a plain click (the
primary button, no modifier key); a click with a modifier or another button is left to the
browser, so it can open the page in a new tab. A trailing slash does not change which link is
current (`/progress/` is Progress).

### SHL-C03 Tab titles
Up: SHL-08

`APP_NAME` is `Geography Trainer`. A page sets `document.title` to `<page> · ${APP_NAME}`, Home to
`APP_NAME` alone, through one hook (`usePageTitle`), so a page that sets none falls back to
`APP_NAME`. Titles set by pages shown inside one another stack: the tab shows the most recently
set title still in place, whichever order the pages go in, and `APP_NAME` once none is left.

| Page | `<page>` |
|---|---|
| Progress | `Progress` |
| a drill-down page | the country's or region's name; `Not found` for a not-found address; `Progress` while it loads or after its load fails |
| a session | `Study` |
| the placement test | `Placement test` |
| a test-out | its heading (PLC-18); `Test out` while it loads, after its load fails, or while unavailable |
| Play | `Play` |
| Five Taps | `Five Taps` |
| Hot & Cold | `Hot & Cold` |
| Settings | `Settings` |
| Credits | `Credits` |
| the playground | `Playground` |
