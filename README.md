# Element Grab

Chrome extension that ports Orca's in-browser element tools to any tab: point at part of a
page and copy what it is, comment on it, or draw on it, then paste the result anywhere.

## Grab

Hover to highlight, click to copy the element's context: selector, accessible name, React
component tree, text, HTML, computed styles and nearby text. Right-click opens a menu (Copy
Contents / Copy Screenshot); while hovering, `C` copies the element and `S` copies a cropped
screenshot without clicking. The arrow keys walk the DOM from the hovered element (parent, child,
siblings). `Shift`, `Cmd` or `Ctrl`-click adds elements to a selection of up to 32; `Cmd/Ctrl+C`
copies it and `Cmd/Ctrl+X` cuts it.

![Grab: a "Copied" toast over the hero heading, with the annotate palette docked at the bottom](docs/images/grab.png)

Clicking the heading above copies:

```text
Attached browser context from http://localhost:4173/

Selected element:
h1
Role: h1
Selector: h1.hero-heading
React: <LandingPage> <Hero> <HeroHeading>
Dimensions: 579x175

Text content:
Plan every release together, from first idea to shipped.

Nearby context:
- New · Roadmap timelines
- Tidewater keeps product, design and engineering on one shared plan, so everyone knows what ships next.
- Start free trial Book a demo

Computed styles:
  display: block
  font-size: 54px
  color: rgb(17, 24, 39)

HTML:
<h1 class="hero-heading">Plan every release together, <span class="muted">from first idea to shipped.</span></h1>

Ancestor path: div > section > main > div > body
Full DOM path: body > div#root > main > section.hero > div > h1.hero-heading
```

## Annotate

Pick elements and leave a **Change** or **Question** comment on each; one note can cover several
elements. Up to 20 notes per page, and a draft survives closing the comment card. The notes
survive reloads within the tab. The palette shows "N notes", which opens the list. The **Copy**
menu has **Include page details**, **Copy notes** and **Clear notes** (with a confirmation).

![Annotate: a comment card open on the hero copy, with two earlier notes in the palette](docs/images/annotate.png)

Copied notes are compact. The three notes above copy:

`````markdown
## Design Feedback: /

**URL:** http://localhost:4173/

### 1. <LandingPage> <Hero> <CtaButton> button "Start free trial"
**Intent:** change
**Selector:** `button.btn.btn-primary`
**Text:** "Start free trial"
**Feedback:** Make the trial button stand out more

### 2. <LandingPage> <Hero> <ReleaseBoard> div "Team billing In review"
**Intent:** question
**Selector:** `div.task:nth-of-type(3)`
**Text:** "Team billing In review"
**Feedback:** Should "In review" use a stronger color?

### 3. <LandingPage> <Hero> p "Tidewater keeps product, design and engineering on one share"
**Intent:** change
**Selector:** `p.hero-copy`
**Text:** "Tidewater keeps product, design and engineering on one shared plan, so everyone knows what ships next."
**Feedback:** Can we shorten this to one line?
`````

**Include page details** adds the browser tab id and viewport, and per element the location,
bounds, classes, nearby text, computed styles, full DOM path and HTML.

## Draw

Freeze the viewport and draw on it: pen, highlighter, arrow, rectangle, ellipse, text, eraser,
color and thickness, undo/redo and clear. **Copy markup** puts the composed PNG on the clipboard.

![Draw: a red box and arrow drawn around the release board, with the drawing tools in the palette](docs/images/markup.png)

## Install

**From a release:** download `element-grab-<version>-chrome.zip` from
[Releases](https://github.com/KinderRookie/element-grab/releases), unzip it, then open
`chrome://extensions`, enable Developer mode, **Load unpacked**, and pick the unzipped folder.

**From source:**

```sh
pnpm install
pnpm build            # → .output/chrome-mv3
```

Then **Load unpacked** `.output/chrome-mv3` (a hidden folder: press `Cmd+Shift+.` in the macOS
file picker).
For development, `pnpm dev` opens a Chrome with the extension and reloads on change.

## Use

The extension only runs on a tab after you invoke it (`activeTab`), so it needs no site access.
The toolbar icon or `Alt+Shift+E` opens a palette docked at the bottom of the page, on **Grab**.

| Shortcut | Action |
|---|---|
| `Alt+Shift+E` / toolbar icon | Show / hide the palette |
| `Alt+Shift+G` | Grab |
| `Alt+Shift+N` | Annotate |
| `Alt+Shift+M` | Draw |

Rebind them at `chrome://extensions/shortcuts`.

With the palette open, `G`, `A` and `D` switch between Grab, Annotate and Draw, and `Esc` leaves.
Hold `Alt` to see through the palette. Drag its grip to move it (the position is remembered across
pages); **X** closes it. After a reload or navigation the palette is gone until you invoke it
again; the tab's notes come back with it.

Limits: Chrome blocks extensions on `chrome://` pages, the Web Store and the PDF viewer (the icon
shows a red `!` there). Image copy needs an https or localhost page. Elements inside iframes can
be picked, including sandboxed ones with an opaque origin, but only in frames on the tab's own
origin; other sites' frames are skipped.

## Develop

```sh
pnpm compile      # type-check
pnpm test         # unit tests (Orca's formatter, geometry and markup suites)
pnpm test:e2e     # Playwright: loads the extension into Chromium against a React fixture
```

README screenshots: `pnpm screenshots` drives the extension on the demo page in `docs/demo`.
Ported from [Orca](https://github.com/stablyai/orca) (MIT) — see `NOTICE`. Not affiliated with Orca.
