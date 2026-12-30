# SVG Editor — Plan

Static set of HTML pages + browser-native ESM, written in TypeScript, deployed to GitHub Pages.
Left column: ace editor with SVG source. Right column: canvas rendering that SVG, every object editable.
(Prompt said "csv editor" in one place — read as **svg** editor.)

Status legend: `[ ]` todo, `[x]` done. Phases are ordered; each phase is shippable on its own.

---

## 0. Current state (2026-12-30)

- Empty placeholders exist: `index.html`, `index.ts`, `index.js`, `bezier.html`, `bezier.ts`, `bezier.lib.ts`, `config.json`, `.gitignore`.
- `package.json` has only `lz-string@^1.5.0` (ships its own `.d.ts` — **no `@types/lz-string` needed**).
- **Already created:** `tsconfig.json`, `tsconfig.build.json`, `server.ts`, `dev.sh`, `transpilation.sh`, `.gitignore`; `typescript` 7.1.2 and `@types/node` installed; `package.json` has `"type": "module"`; `pnpm 10.33.0` pinned in `.tool-versions` (the version the existing `node_modules` was installed with).
- **Node version: `26.15.1`** (latest LTS on 2026-12-30), pinned in both `.tool-versions` (`nodejs 26.15.1`, set with `asdf`) and `.nvmrc` (`v26.15.1`). The two files must always name the same version; the pipeline reads it from `.nvmrc`, so local and CI run the same node.

---

## 1. Architecture principles

1. **No bundler, no framework (decided).** Each `*.ts` transpiles 1:1 to sibling `*.js` — plain ESM the browser runs natively, loaded with `<script type="module">`; the browser itself follows the `import`s between our files. Our own code is never bundled. Bundling of `index.ts` was considered and rejected: 1:1 output is simpler to debug (file in devtools = file in the repo, no sourcemaps needed) and keeps the build trivial.
2. **Case study per module — where there is something to look at.** A module with visual / interactive behaviour is a full case study (files below). A module that is pure calculation or plumbing with nothing to show (`geometry`, `history`, `urlstate`) is **lib-only**: `[tool].lib.ts` + `[tool].lib.test.ts`, no page. Which is which is listed in §4. Full case study:
   - `[tool].lib.ts` — the reusable logic, clear exported interface, the only thing `index.ts` may import
   - `[tool].ts` — demo/playground page script for that lib only
   - `[tool].html` — landing page: playground + description + "demo" button opening modal with SVG animation explaining the feature
   - `[tool].lib.test.ts` — `node:test` unit tests (pure core only)
   - `[tool].e2e.ts` — Playwright test of the case study page (everything touching DOM)
3. **Two layers inside each lib (decided)**, so it is testable in plain node:
   - _pure core_ — data in, data out, no DOM, no globals (geometry, parsing, serialising, state transitions) → tested with `node --test`
   - _controller_ — `mount(host: SVGElement, options): Controller`, DOM passed in as argument, nothing touched at import time → tested with e2e
   - Example, both living in `bezier.lib.ts`:

     ```ts
     // PURE CORE — the "brain". Only calculation: numbers in, numbers out.
     // Knows nothing about screen, mouse or browser. Runs anywhere, also in plain node.
     export function moveHandle(anchor: Anchor, which: "in" | "out", to: Point): Anchor {
       // … returns new anchor; for type "symmetric" the other handle is mirrored
     }

     // CONTROLLER — the "hands". Connects the brain to the browser:
     // listens to the mouse, asks the pure core what the result is, draws it.
     export function mountBezier(layer: SVGGElement, path: SVGPathElement): Controller {
       layer.addEventListener("pointermove", (event) => {
         const next = moveHandle(current, "out", pointFrom(event)); // brain decides
         draw(layer, next); // hands show it
       });
     }
     ```

     Why split: the difficult part is the calculation, and that part can then be tested without a browser — `node --test` calls `moveHandle` with numbers and checks numbers, thousands of random cases in a second. Only the thin "hands" part needs slow browser tests (does a drag reach the function, is the dot drawn where the result says). Mixed together, every rule of every node type could be tested only by a robot dragging the mouse in a real browser.
   - **Browser-only libs:** `document` and `sanitize` have no pure core at all (they need `DOMParser`, `XMLSerializer`, DOMPurify, idiomorph). They are tested **only by e2e** in a real browser. No DOM emulation in node (no `linkedom` / `jsdom`) — emulated DOM would test the emulator, not the behaviour that matters.
4. **`index.ts` is only glue (decided)**: the central, final script of the editor. It loads the `*.lib.ts` modules that were each built and tested on their own case study and wires them into the final solution; it owns no geometry or editing logic of its own. Anything complicated found growing inside `index.ts` is moved out into a lib with its own tests.
5. **Live DOM tree on the canvas is the working truth; ace text is its projection.** Ace always presents the final SVG. Canvas edits mutate the tree and are serialised to ace; text edits (rare) are morphed into the tree (see "Sync" below). The serialised string feeds undo history and URL.
6. **Round-trip safe**: unknown elements/attributes are preserved untouched, editor only rewrites what user changed. Elements without a tool are "opaque": kept sealed, only moved and scaled from the outside (§4.16).
7. **Desktop only (decided).** The editor is made for a desktop browser with mouse or trackpad and a keyboard. No mobile or tablet layout, no touch gestures, no on-screen replacements for keyboard shortcuts; nothing is tested on touch devices. Trackpad on a desktop works through ordinary wheel events: two-finger scroll over the canvas pans, pinch zooms (browsers deliver pinch as wheel with the zoom modifier, same path as `⌘`+wheel). Below a minimum window width (`viewport.minWindowWidthPx` in `config.json`) the page shows a note that it needs a wider window instead of a broken layout.
8. Imports use `.ts` extension (`import { x } from "./bezier.lib.ts"`), needed by node's native type stripping in tests and node scripts (node 26 runs `.ts` directly, no flag); `tsc` rewrites to `.js` on emit (`rewriteRelativeImportExtensions`).

### Data flow

```
                 text edit (rare)
ace (text) ──▶ sanitize (§4.1) ──▶ clean detached tree ──morph──▶ LIVE TREE (truth) ◀── canvas edits
     ▲                                                                │              (overlay: handles, selection)
     └───────────────── serialise (XMLSerializer) ────────────────────┤
                                                                      ├──▶ history (undo/redo snapshots)
                                                                      └──▶ URL  ?svg=<lz-string compressed>   (debounced, replaceState)
```

### Sync (part of `document.lib.ts`)

**Canvas → ace** (the common direction)

1. Tool mutates attributes / nodes of the live tree directly — canvas updates at once, no reparse.
2. Live tree serialised with `XMLSerializer` and written to ace with plain `setValue` of the whole document. Ace losing cursor / scroll / selection is accepted — ace is a display of the final SVG, not the main editing surface.
3. During a drag serialisation is throttled; drag end always writes final state (one history step, one URL update).

**Ace → canvas** (rare, canvas may "shake")

1. Debounced text → `sanitize` → clean detached tree. Invalid XML: stop here, canvas keeps last good tree, error shown.
2. Clean tree is **morphed** into the live tree instead of replacing it: only changed attributes and nodes are touched, unchanged elements keep their DOM identity. Selection, handles and anything holding a reference to an element survive a text edit.
3. Library: [`idiomorph`](https://github.com/bigskysoftware/idiomorph) — `Idiomorph.morph(liveRoot, cleanRoot)`. Chosen over `morphdom` and alpine `morph` (all three compared in `__linked/STOPSOPA__htmx/examples/012-form/`): best matching of nodes without `id` (most SVG elements have none), no dependencies, native ESM.
4. New content is passed as **node** (the sanitised tree), never as string — string input would be parsed as HTML (wrong namespace for SVG) and would bypass the sanitiser.
5. After morph: selected elements that are no longer connected are dropped from selection; overlay is redrawn.

**Echo guard:** every change carries `origin: "canvas" | "text" | "history" | "url"`. Write to ace with origin `canvas` does not trigger the ace → canvas path, and morph from `text` does not write back to ace.

**Not done:** no ids or `data-*` markers injected into user's SVG to help matching — output stays clean.

Case study `document.html`: ace on the left, live tree on the right, counter of DOM nodes created / removed / kept per text edit (proves morph keeps identity), e2e asserts that an element reference taken before a text edit is still connected after it.

---

## 2. Tooling

| Concern        | Tool                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------- |
| package manger | pnpm (lock already present)                                                                  |
| transpile      | `tsc` (emit next to source, `--watch` for dev) — one tool for emit and typecheck (decided). Sources import with `.ts` extension, `rewriteRelativeImportExtensions` (TypeScript ≥ 5.7) turns them into `.js` in the output |
| npm packages in browser | **no bundler, no esbuild, no conversion step (decided)** — the browser loads the files the packages already ship, straight from `node_modules`, mapped by `<script type="importmap">` (see "Third-party packages" below) |
| static server  | tiny `server.ts` on native `node:http` (no dependency), serves project root                  |
| formatting     | prettier (configured via `prettier` skill)                                                   |
| unit tests     | `node --test` + `node:assert`, files `*.test.ts`                                             |
| e2e tests      | Playwright (`@playwright/test`), files `*.e2e.ts`, selectors only by `data-testid` (see §8.1) |

`tsconfig.json` essentials: `target es2022`, `module esnext`, `moduleResolution bundler`, `strict`, `allowImportingTsExtensions` + `rewriteRelativeImportExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, exclude `node_modules`, `__linked`.

**Third-party packages — native ESM, TypeScript compiler is the only build tool (decided).**

`tsc` turns our `.ts` into `.js` and that is the whole build. It does not touch npm packages, so they have to be loadable by the browser as they are:

| package     | what it ships                                      | how the browser gets it                                                                                             |
| ----------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `dompurify` | ready ESM file, no dependencies                    | importmap: `"dompurify"` → `./node_modules/dompurify/dist/purify.es.mjs`                                              |
| `idiomorph` | ready ESM file, no dependencies                    | importmap: `"idiomorph"` → `./node_modules/idiomorph/dist/idiomorph.esm.js`                                           |
| `lz-string` | **no ESM at all** — only a classic script (checked in the installed 1.5.0: `main: libs/lz-string.js`, nothing else) | classic `<script src="./node_modules/lz-string/libs/lz-string.min.js">` before the module scripts; it defines global `LZString` |
| `ace-builds` (ace editor) | ready classic scripts, no ESM needed | classic `<script src="./node_modules/ace-builds/src-min-noconflict/ace.js">`; exact files and wiring per `ace-editor-web-component` skill, paths confirmed when installed |

- our code writes `import DOMPurify from "dompurify"`; `tsc` leaves that line as it is, the importmap tells the browser which file it means; node (tests, typecheck) resolves the same import from `node_modules` by itself
- `lz-string` cannot be imported in the browser, so nothing imports it: `urlstate.lib.ts` receives `compress` / `decompress` functions as an argument. The page script passes `globalThis.LZString` (typed with `import type` from the package), the node test passes the package imported the node way. The lib stays pure and does not know where the functions came from
- exact file paths inside `dompurify` / `idiomorph` are to be confirmed when they are installed (first P1 smoke test) — not checked yet
- **rule for any future dependency:** it must ship a single-file ESM build without dependencies of its own (or a classic script, handled like `lz-string`). A package that needs a bundler to work in the browser is not used
- **release:** `node_modules` is not deployed. The pipeline copies exactly the files named above into the pages artifact, at the same relative paths (`_site/node_modules/dompurify/dist/purify.es.mjs`, …), so the same html and the same importmap work locally and on GitHub Pages. The list lives in one file, `thirdparty.json`; a node test checks that the importmap in every html matches it and that every listed file exists
- importmap is an inline script, so the CSP of §4.1 allows it by its hash (to be confirmed in the same smoke test)

**Generated files (decided).**

- Every `*.js` in this repository is generated by `tsc`: `[file].js` next to its `[file].ts`. **No hand-written `.js` exists anywhere** (scripts for node are `.ts`), and no `vendor/` directory. **One exception: `gitignore.js`** — a ready, self-contained tool committed as it is (used for deployment, see "What gets deployed" below). It is not generated here: `gitignore.ts`, if present, is excluded from both tsconfig files so `tsc` never overwrites it, and it is never deployed.
- `.gitignore` therefore has one simple rule, `*.js`, with the single exception `!gitignore.js` (plus `node_modules/`, `playwright-report/`, `test-results/`, `_site/`) — no exceptions list to maintain. Same `*.js` line in `.prettierignore`.
- Generated files are never committed. They are produced locally by `xx build` / `xx dev`, and in CI by the pipeline, which then releases them to GitHub Pages together with the html / css.
- Consequence: a fresh clone shows nothing in the browser until `xx build` (or `xx dev`) has run once — stated at the top of the README.

Two config files, because typecheck covers everything but only browser code may be emitted:

| file                  | used by               | covers                                                                                   | emits |
| --------------------- | --------------------- | ---------------------------------------------------------------------------------------- | ----- |
| `tsconfig.json`       | `xx type`, editor     | whole codebase: browser code, `*.test.ts`, `*.e2e.ts`, `server.ts`, `playwright.config.ts`, `xx.ts` | no (`noEmit`) |
| `tsconfig.build.json` | `xx build`, `xx dev`  | extends the above; only browser code (pages + `*.lib.ts` + `casestudies.ts` + `common.ts`); excludes tests, e2e and node scripts | yes, `.js` next to source |

Limits of `rewriteRelativeImportExtensions` to respect (kept as rules, first P1 task is a smoke test proving the setup end to end: one `.ts` importing another `.ts`, a third-party package through the importmap, `LZString` from the classic script and `config.json`, built, loaded in browser, and the same lib imported by a `node --test`):

- rewrites only **relative** imports written as string literals — no computed dynamic `import(variable)`
- bare package imports (`"dompurify"`) are left alone on purpose and resolved by the importmap
- `config.json` is **not imported** as a module — it is downloaded with `fetch` at start (§7), so nothing depends on JSON-module support or on the server's content type

### xx commands (registered via `xx` skill)

| command       | does                                                              |
| ------------- | ----------------------------------------------------------------- |
| `xx dev`      | not one command: two long-running scripts, each in its own terminal tab — `/bin/bash dev.sh` (server) and `/bin/bash transpilation.sh` (typescript watch), see "Local development" below |
| `xx build`    | `tsc -p tsconfig.build.json`: transpile all browser `*.ts` → `*.js` (esm) next to sources — nothing else |
| `xx type`     | `tsc --noEmit` over entire codebase                                |
| `xx test`     | `node --test` all `*.test.ts`                                      |
| `xx e2e`      | Playwright, all `*.e2e.ts`, headed locally (see §8.1)              |
| `xx site:list` | dry run: prints the list of files that would be deployed, nothing is copied |
| `xx site`     | assembles `_site/` exactly as the pipeline does (needs `xx build` first) |
| `xx style:check` | prettier `--check .`                                            |
| `xx style:fix`   | prettier `--write .`                                            |
| `xx style:list`  | prettier `--list-different .`                                   |

Names and command bodies come from `prettier` skill (config `prettier.config.ts`, needs `"type": "module"` in `package.json`, plus `.prettierignore`).

### Local development — two scripts kept running (created)

While working, two things run all the time, each in its own terminal tab:

```sh
/bin/bash transpilation.sh    # typescript in watch mode: every saved [file].ts → [file].js
/bin/bash dev.sh              # static server: http://localhost:4435  (PORT=8080 /bin/bash dev.sh for another port)
```

Both are **supervisors**, built on the trick from `dev.server.watch.sh` of the telazekah project: an endless loop that starts the process, waits for it, and starts it again when it ends — plus a **marker in the command line** of the process, by which leftovers of earlier runs are found (`pkill -f`) and killed before every start. So a watcher that crashes does not leave pages silently running old `*.js`, and a dead server comes back by itself.

| script             | supervises                                          | marker in the command line                                                              |
| ------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `transpilation.sh` | `tsc -p <abs path>/tsconfig.build.json --watch`      | the absolute path of `tsconfig.build.json` (`tsc` refuses unknown arguments, so no custom flag; the path is unique per project and is passed on to the native compiler process too) |
| `dev.sh`           | `node --watch server.ts --svg_editor_dev_server_watch_sh_<port>` | that extra `--…` argument (ignored by the server)                             |

- both check node version against `.nvmrc` first and stop with a message when it differs
- `dev.sh` refuses to start when the port is taken by a foreign process (it never kills what it did not start)
- `ctrl+c` (or closing the tab) stops the child and the script; a crash of the child only restarts it after 1s
- differences from the telazekah original, on purpose: no log file and no `tail` — each script owns a terminal tab and prints there; no dependency on that project's helper scripts (`reaper.sh`, `watch.ts`, `.env.sh`)
- `server.ts`: node builtins only, serves the project root, `Cache-Control: no-store` so the browser always gets fresh `*.js`

### GitHub Actions (`.github/workflows/pages.yml`)

1. checkout → setup node with `node-version-file: .nvmrc` (same `26.15.1` as local `asdf`, never a version typed into the workflow) → pnpm install (frozen lockfile)
2. `type` — typecheck of the whole codebase
3. `build` — generates all `*.js` (they are not in git, so nothing can be tested or released before this)
   - still part of build: assemble `_site/` (`xx site`, controlled by `.deployignore`, see below) — the exact set of files to be published
4. `test` — unit tests (`node --test`), then `playwright install --with-deps chromium` and `e2e` **against `_site/`**; on failure upload `playwright-report/` + traces as artifact
5. upload `_site/` as the pages artifact
6. deploy with `actions/deploy-pages`

Any failed step stops the pipeline — nothing is released unless type, build and all tests pass.

**Prettier is not part of the pipeline (decided).** No `style:check`, no `style:fix` in CI: fixing there either changes nothing that is kept or would have to commit back to the branch. Formatting is a local matter — `xx style:fix` before committing.

### What gets deployed — `.deployignore`

One file in the project root decides what is published, in the familiar `.gitignore` syntax. It is read by `gitignore.js` (committed tool, self-contained, no dependencies): file paths in on stdin, the ones not ignored out on stdout.

```sh
NODE_OPTIONS= node gitignore.js --help
find . -type f | NODE_OPTIONS= node gitignore.js .deployignore
```

**Written as an allowlist** — everything is ignored first, then what should ship is let back in. A new file (`PLAN.md`, a fixture, a note, a secret) is therefore **not** published unless someone adds a line for it:

```gitignore
# .deployignore — what is NOT deployed to GitHub Pages (gitignore syntax)

# 1. nothing ships by default
/*

# 2. pages, their styles and generated scripts
!/*.html
!/*.css
!/*.js
!/config.json

# 3. icons
!/svg/

# 4. but never these, even though they match above
/gitignore.js
/*.test.js
/*.e2e.js
/server.js
/xx.js
/playwright.config.js
/prettier.config.js
```

(Exact lines are settled when the files exist; block 4 is a safety net — `tsconfig.build.json` already does not emit `.js` for tests and node scripts.)

**Assembly** — `site.sh` (written per `bash-scripting` skill), run by `xx site` locally and by the pipeline:

1. remove old `_site/`
2. list project files with `find`, never entering `node_modules`, `.git`, `__linked`, `_site`, `playwright-report`, `test-results`
3. pipe the list through `gitignore.js .deployignore`
4. copy what comes out into `_site/`, keeping directories
5. copy the third-party files named in `thirdparty.json` to the same `node_modules/…` paths inside `_site/` (following pnpm symlinks) — these are listed there and not in `.deployignore`, because walking the whole `node_modules` to pick three files makes no sense
6. print a summary: number of files, total size

`xx site:list` runs steps 2–3 only and prints the result, so the effect of a change in `.deployignore` can be seen without copying anything.

**Tests**

- `site.test.ts` (node): runs the listing and asserts — `index.html`, `dashboard.html`, `config.json` and, for every case study in the registry, its `.html` and `.js` **are** in the list; **no** `.ts`, `.md`, `.json` other than `config.json`, fixture, test, dotfile or anything from `node_modules` is; every file in `thirdparty.json` exists
- in the pipeline **e2e runs against `_site/`**, not against the project root (`playwright.config.ts`: when `CI` is set, `webServer` serves `_site/`). So the tests exercise exactly what will be published — a file forgotten in `.deployignore` breaks a test instead of breaking the live page

This puts the assembly between build and test in the pipeline: `type` → `build` → assemble `_site/` → `test` (unit, then e2e against `_site/`) → deploy.

`package.json` gets `"type": "module"` (also needed for `prettier.config.ts`); without it node prints a warning every time `gitignore.js` runs.

Run `github-actions-fix` skill on the workflow right after writing it.

---

## 3. Pages

| page          | role                                                                        |
| ------------- | --------------------------------------------------------------------------- |
| `index.html`  | main editor                                                                 |
| `dashboard.html` | one place aggregating everything: main editor on top, then a card for every case study (replaces the earlier idea of a plain `list.html`), see §3.1 |
| `[tool].html` | case studies, see module list below                                          |

Shared on every page:

- Inter font snippet (`rsms.me/inter`, `.iter` / `.noiter` classes) — kept in one shared `common.css` + two `<link>` tags
- `gcp-css` for buttons/forms
- tooltips via `popover-vanilla-tooltip` (never `title` attribute), modals via `popover-vanilla-modal-dialog`, delete actions guarded by `popover-vanilla-popconfirm`, tabs via `vanilla-tabs`, icons via `stopsopa_icons`
- `data-testid` on every interactive element

### 3.1 Dashboard (`dashboard.html`, `dashboard.ts`, `casestudies.ts`, `dashboard.e2e.ts`)

Entry point to all case studies, so none of them gets lost as their number grows.

**One registry, no hand-written links.** `casestudies.ts` is the single list of modules; dashboard, navigation on every case study page and tests are all generated from it.

```ts
type CaseStudy = {
  slug: string; // "coords" → coords.html, coords.lib.ts, coords.e2e.ts
  title: string;
  group: "foundation" | "editing" | "path operations";
  phase: number; // P1…P10 from §9
  description: string; // one or two sentences: what problem it solves
  kind: "case study" | "lib-only";
  shownIn?: string; // for lib-only: slug of the case study that demonstrates it
  status: "todo" | "in progress" | "done";
  errors: { id: string; title: string }[]; // error gallery entries (§4.5): E1…, O1…, S1…
};
```

**What the page shows**

```
┌──────────────────────────────────────────────────────────────────────┐
│ ▶ Open SVG editor (index.html)                    progress: 7 / 21 done │
├──────────────────────────────────────────────────────────────────────┤
│ filter: [text…]   group: all | foundation | editing | path operations │
│                   status: all | todo | in progress | done              │
├──────────────────────────────────────────────────────────────────────┤
│ FOUNDATION                                                            │
│ ┌─────────────────────┐ ┌─────────────────────┐ ┌───────────────────┐ │
│ │ coords        done  │ │ overlay  in progress│ │ pathdata    todo  │ │
│ │ P3                  │ │ P3                  │ │ P3                │ │
│ │ screen ⇄ local      │ │ editor graphics     │ │ keeps commands    │ │
│ │ conversion…         │ │ layer…              │ │ as written…       │ │
│ │ errors: E1 E2 … E8  │ │ errors: O1 … O9     │ │ rules: 8          │ │
│ │ [open] [demo]       │ │ [open] [demo]       │ │ [open]            │ │
│ └─────────────────────┘ └─────────────────────┘ └───────────────────┘ │
│ EDITING …                                                             │
│ PATH OPERATIONS …                                                     │
│ LIB-ONLY (no page): geometry → shown in bezier, pathops · history → … │
└──────────────────────────────────────────────────────────────────────┘
```

- main editor link first, clearly separated
- cards grouped as in §4, ordered by build order; each card: title, status badge, phase, description, error ids as chips linking straight to that card of the error gallery (`coords.html#E2`), `open` button
- lib-only modules listed at the bottom with a link to the case study that shows them
- filter by text / group / status, state kept in URL (`queryparams-vanilla`) so a filtered view can be linked
- styled with `gcp-css`; tooltips via `popover-vanilla-tooltip`; `data-testid` on every card and link (`dashboard-card-coords`, `dashboard-open-coords`, …)

**Shared header on every case study page** (rendered from the same registry by `common.ts`): `← dashboard` · title · `‹ previous` / `next ›` case study in build order · link to main editor. No page is a dead end.

**Tests**

- `casestudies.test.ts` (node): every registry entry of kind "case study" has its `.html`, `.ts`, `.lib.ts` and `.e2e.ts` on disk; every `*.html` in project root (except `index.html`, `dashboard.html`) is in the registry — **no orphan pages, no dead cards**; slugs unique; `shownIn` points to an existing case study
- `dashboard.e2e.ts`: every card is rendered; every `open` link loads without console errors and the target page shows its header with `← dashboard` link back; every error chip lands on an existing element id; filters reduce the set as expected

### Main editor layout

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ toolbar:  File ▾ (new · open · download · copy SVG · copy URL) │ tools │ undo / redo │ │
│           zoom │ URL length │ dashboard                                                │
├─────────────────────────┬──────────────────────────────────────┬─────────────────────┤
│ SOURCE                  │ CANVAS                               │ side panel (tabs)   │
│ ace editor with the SVG │ document frame border + label,       │ Properties │        │
│                         │ background, artwork,                 │ Shortcuts │ Problems│
│                         │ overlay: selection + handles         │                     │
├─────────── ═ ───────────┤                                      │ Properties:         │
│ LAYERS                  │                                      │ fill, stroke, width,│
│ element tree (§4.10)    │                                      │ palette, node type; │
│ ▾ g#icon                │                                      │ nothing selected →  │
│    ▸ path  (pencil tip) │                                      │ Document / View     │
│    ▸ path  (body)       │                                      │ (§4.9)              │
└─────────────────────────┴──────────────────────────────────────┴─────────────────────┘
```

- Three columns. Left column is the **structure of the document, shown two ways**: as text (Source) and as a tree (Layers), one above the other with a draggable splitter (`═`) between them; each of the two can be collapsed to its header to give the other the whole height.
- Column widths are draggable too; sizes and collapsed state are view settings (remembered in `localStorage`, not part of the SVG).
- Whole page accepts a dropped `.svg` file (§4.11).

- Canvas shows the document frame border with a label saying where it comes from (`viewBox` / `width`+`height` / estimated), so it is clear where artwork sits; zoom + pan. Side panel separates "Document — saved in the SVG" from "View — editor only" (§4.9).
- Pasting SVG to ace renders immediately — always through `sanitize` (§4.1), never raw; invalid XML keeps last good render and is reported in the Problems tab (§4.14), whose label then shows a red error icon.
- Shortcut list always reachable: "Shortcuts" tab of the side panel, opened by `?` (§6.5).

---

## 4. Modules (case studies)

Tables below are grouped by subject; the **build order is in §9** (vertical slices). Each module is finished (lib + tests, and for case studies also page + demo animation + e2e) before next starts.

| kind                                                      | modules                                                                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **lib-only** (`.lib.ts` + `.lib.test.ts`, no page)        | `geometry`, `history`, `urlstate`                                                                                                                    |
| **case study** (lib + page + demo + tests, on `dashboard.html`) | `sanitize`, `pathdata`, `document`, `coords`, `overlay`, `shortcuts`, `viewport`, `problems`, `bezier`, `pen`, `shapes`, `selection`, `tree`, `fileio`, `transform`, `clipboard`, `styleprop`, `color`, `style`, `paint`, `text`, `filter`, `opaque`, `pathops`, `intersect`, `boolean`, `offset`, `clipmask` |

A lib-only module is still shown working — inside the case study that uses it (`geometry` in `bezier` / `pathops`, `history` and `urlstate` in `document`). If one of them grows something worth looking at on its own, it gets a page then.

### Foundation

| module      | responsibility                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `sanitize`  | security gate: every SVG entering the page goes through it before touching the live DOM; built on **DOMPurify** (see §4.1) |
| `pathdata`  | parse/serialise `d` attribute; all commands `M L H V C S Q T A Z`, relative + absolute; **keeps every segment as written**, edits rewrite only the touched segments (see §4.2) |
| `geometry`  | points, vectors, matrices, bbox, distance to segment, nearest point on cubic, split cubic at `t` (de Casteljau), arc → cubic, flatten curve → polyline with tolerance, number precision (§4.7). Lib-only |
| `document`  | owns the live tree (the truth): text → `sanitize` → morph into live tree (`idiomorph`), live tree → text (`XMLSerializer`), echo guard by `origin`, change events for history / URL (see §1 "Sync") |
| `history`   | **the only undo/redo of the document**, shared by canvas and ace (see §4.3); stack of snapshots, grouping of drag into one step, size limit |
| `urlstate`  | svg ⇄ URL via `queryparams-vanilla` + `lz-string` `compressToEncodedURIComponent`; debounced write; load on start. **Payload stays in query param `?svg=`** (decided: editor is for simple icons, ~8 KB request-line limit of GitHub Pages is enough, no hash / localStorage fallback). Toolbar shows live URL length; warning via `alert-webcomponent` when it passes `url.warnLength` from `config.json` (default 6000), because above ~8000 the link stops opening (`414`) |
| `shortcuts` | central registry `{id, description, explanation, context, overridesBrowser, run}` + keys from `config.json`; handles the keyboard and renders the Shortcuts tab from the same list; context and focus rules, browser overrides, clipboard through `copy` / `cut` / `paste` events (see §6) |
| `coords`    | screen ⇄ element-local coordinate conversion through the full transform chain; used by every tool that draws handles or reads the mouse (see §4.4) |
| `overlay`   | separate layer over the artwork, in screen pixels, where all editor graphics live (handles, selection, border, guides); owns pointer handling and redraw (see §4.6) |
| `viewport`  | **document frame** (where the drawing area is: `viewBox` → `width`/`height` → content; editing of those attributes — part of the SVG) and **view** (zoom / pan through host `viewBox`, never CSS `transform`; grid, background, snapping — editor only, never saved), kept strictly apart (see §4.9); conversion itself delegated to `coords` |

### 4.1 Sanitisation (`sanitize.lib.ts`, `sanitize.html`, `sanitize.ts`, `sanitize.e2e.ts`)

**Threat:** SVG arrives from the URL, so a shared link is attacker-controlled input. SVG can carry `<script>`, `on*` handlers, `<foreignObject>` with HTML, `javascript:` hrefs, external `<use>` / `<image>` / CSS `url()`. Rendered raw, it runs on the `github.io` origin of whoever opens the link.

**Library:** [`dompurify`](https://github.com/cure53/DOMPurify) — maintained by cure53, the de-facto standard, has dedicated SVG profiles, ships its own types, no dependencies. No hand-written allowlist parser.

**Pipeline — the only way SVG gets to the canvas:**

```
text ──DOMParser("image/svg+xml")──▶ detached tree ──DOMPurify (in place)──▶ clean tree ──importNode──▶ canvas
        │ parse error → stop,                         │ DOMPurify.removed → report
        ▼ keep last good render                       ▼ to user what was stripped
```

1. Parse to a **detached** document — nothing executes there, XML errors are caught here.
2. `DOMPurify.sanitize(root, { IN_PLACE: true, USE_PROFILES: { svg: true, svgFilters: true } })`.
3. `uponSanitizeAttribute` hook: `href` / `xlink:href` allowed only as same-document `#fragment` (gradients, `<use>`, clip paths) or `data:image/*` for `<image>`; everything else dropped.
4. **Allowlist (decided): everything safe is kept.** The sanitiser removes only what can run code or reach outside the document; every other element passes — editable ones to their tools, the rest as opaque elements (§4.16, table "What passes the sanitiser"). In particular `text` / `tspan` / `textPath`, `image` (embedded `data:` only), `use` / `symbol` (same-document references only), filters, animations, `style`, `marker`, `switch`, `a`, `title` / `desc` / `metadata` and comments are **kept**. Where DOMPurify's default SVG profile drops one of them (e.g. `use`), it is added explicitly, with the `href` hook of step 3 guarding it. The list is pinned by tests — one fixture per element kind must survive, one per attack vector must not.
5. Only the clean tree is imported into the live document. Raw input is never assigned to `innerHTML` anywhere in the project.

**Applies to every input path:** URL on load, paste, typing in ace, file open / drag-and-drop, clipboard paste of elements.

**What user sees:** ace keeps the text as typed (text is inert). Canvas renders the clean tree. Anything stripped is listed (element / attribute, from `DOMPurify.removed`) as warnings in the Problems tab (§4.14). First canvas edit writes the clean tree back to ace, so stripped parts disappear from the text and from the URL.

**Interface:**

```ts
type SanitizeResult = {
  root: SVGSVGElement | null; // null when input is not parsable svg
  removed: { kind: "element" | "attribute"; name: string }[];
  error: string | null; // xml parse error
};

function sanitizeSvg(text: string): SanitizeResult;
```

**Second layer — CSP** `<meta http-equiv="Content-Security-Policy">` on every page: no inline scripts, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `img-src 'self' data:`, fonts and styles limited to self + `rsms.me`. Ace is loaded from `node_modules` like the other packages (decided), so no external script origin is needed; exact policy is fixed in the P1 smoke test. Even if something slips past DOMPurify it cannot execute or call out.

**Testing:** browser-only (DOMPurify needs DOM) → `sanitize.e2e.ts` with `fixtures/attacks/*.svg` — one file per vector (`<script>`, `onload`, `onclick`, `javascript:` href, `<foreignObject>`, external `<use>`, external `<image>`, `<style>` with `url()`, `<animate>` targeting `href`). Each test asserts: no dialog fired, no network request left the page, vector absent from the rendered DOM, entry present in `removed`. Plus: every `fixtures/*.svg` clean icon passes through unchanged.

**Case study page** `sanitize.html`: paste hostile SVG on the left, see clean output and list of removed items on the right.

### 4.2 Path data (`pathdata.lib.ts`, `pathdata.html`, `pathdata.ts`, `pathdata.lib.test.ts`, `pathdata.e2e.ts`)

**Problem.** SVG can write the same shape in many ways. A rounded tab:

```
d="M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z"
```

Easy way to build an editor is to convert every path to one simple form (absolute `M L C Z`) and write that form back. Then dragging one corner by 5px turns the above into:

```
d="M10 10 L95 10 L90 40 C90 45.523 85.523 50 80 50 L10 50 Z"
```

Same picture, but: whole attribute changed although one point moved; the arc (true circle corner, radius 10) became a bezier approximation and its radius is no longer editable; `h80` ("this line is horizontal") became an anonymous `L`. That breaks principle §1.6 "editor only rewrites what user changed".

**Decision: keep original commands.** Same drag gives:

```
d="M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z"
```

Only the two segments around the moved anchor changed; arc and the rest are untouched, character for character.

**Model — two views of one path**

| view           | content                                                                                      | used for                                   |
| -------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------ |
| source segments | each segment as written: command letter, relative / absolute, raw number tokens, its text range in `d` | serialising, deciding what to rewrite, demo highlighting |
| normalised view | derived, absolute, only `M L C Z` (+ arcs kept as arcs), every segment linked back to its source segment | drawing, hit testing, anchors and handles for `bezier` |

**Edit rules**

1. **Locality** — an edit touches only the segment ending at the anchor and the segment starting from it. Nothing else is re-serialised, including its number formatting.
2. **Relative chain compensation** — relative segments are measured from the previous point, so moving an anchor changes the segment before it _and_ compensates the segment after it (`v30` → `l-5 30`), so following points stay where they were.
3. **Keep type when it can express the edit** — `h` stays `h` after a horizontal move, `l` stays `l`, `c` stays `c`, relative stays relative.
4. **Fallback (never wrong, at worst less pretty)** — when a touched segment cannot express the edit in its own type, that segment only is upgraded: `H`/`V` → `L`, `S` → `C`, `T` → `Q`, keeping its relative / absolute flavour.
5. **`S` / `T` dependants** — they borrow a handle from the previous segment; when that previous segment is touched, the dependant is first expanded to full `C` / `Q` so its shape does not change silently.
6. **Arcs** — dragging an arc endpoint keeps it an arc. Arcs have no bezier handles; getting handles needs explicit "convert to curve" action (destructive, flagged in UI).
7. **`Z`** — moving the first anchor of a closed subpath moves the closing point with it; `Z` is never replaced by `L`.
8. **Untouched paths** are never parsed-and-rewritten at all.

**Reliability — one invariant, tested on thousands of random edits** (`node --test`, pure core):

- _geometry:_ normalised view of the edited path equals the same edit applied to a fully normalised copy (within epsilon)
- _locality:_ every source segment outside the touched neighbourhood is textually identical to before
- plus: `parse → serialise` of any untouched `d` is string-equal to the input (all `fixtures/*.svg`, every command, implicit repeated commands, compact number forms like `1.5.5` and `1-2`)

**Case study page `pathdata.html`** — describes the problem and shows what happens under the hood:

1. **Text section "The problem"** — the explanation above in plain words: many spellings of one shape, what full rewrite destroys, what this lib does instead, and the edit rules with one example each.
2. **Live playground** — path drawn on top, its `d` printed below, split into segments. Hovering a segment in the text highlights it on the drawing and the other way round. Dragging an anchor flashes exactly the tokens that changed.
3. **Side by side comparison** — the same drag applied in two modes: "keep original commands" vs "rewrite to `M L C Z`", both `d` strings shown with changed tokens marked, so the difference is visible at a glance.
4. **Rule log** — each edit prints which rule fired ("kept `h`", "compensated next relative segment", "upgraded `V` → `L`", "expanded `S` → `C`").
5. **Demo animations in modal** (one per rule): the shape animates while the `d="M10 …"` string under it updates in step, changed tokens highlighted — relative vs absolute, locality, chain compensation, fallback upgrade, `S` / `T` expansion, arc endpoint drag, convert arc to curve.

Same convention for every other case study that changes geometry (`bezier`, `shapes`, `pathops`, …): demo animation shows the picture and the affected attribute text under it, changing together.

### 4.3 History (`history.lib.ts`, `history.lib.test.ts`) — one undo for everything

**Problem.** Ace has its own undo stack. If canvas had a second one, `Mod+Z` would mean different things depending on which pane has focus, and after one canvas edit the two stacks disagree — undo in ace would bring back text that no longer matches the canvas.

**Decision: single history for the document.**

1. Ace's own `UndoManager` is switched off (replaced by a no-op); ace's built-in undo / redo key bindings are rebound to call `history`.
2. `Mod+Z`, `Mod+Shift+Z`, `Mod+Y` do the same thing wherever the focus is.
3. A step = snapshot of serialised SVG text + selection. What makes a step:
   - canvas: one finished gesture (whole drag = one step, not one per frame)
   - ace: a burst of typing, closed by a pause (`history.typingPauseMs` in `config.json`, default 600) or by focus leaving ace; paste = its own step
4. Only **valid** documents become steps. While text in ace is invalid XML nothing is recorded; undo at that moment returns to the last valid step.
5. Undo / redo applies the snapshot with `origin: "history"`: text → ace (`setValue`), tree → morph (§1 "Sync"), so element identity and selection survive where possible; applying a snapshot never creates a new step.
6. New edit after undo drops the redo branch. Stack limited by `history.limit`.

Pure core (stack, coalescing, limit, redo-branch drop) tested with `node --test`; wiring of both panes tested in main editor e2e: edit on canvas → type in ace → drag on canvas → undo ×3 from ace focus → redo ×3 from canvas focus → same SVG at every stop.

### 4.4 Coordinates (`coords.lib.ts`, `coords.html`, `coords.ts`, `coords.lib.test.ts`, `coords.e2e.ts`)

Built **before `bezier`** — every interactive tool depends on it.

**What `<g transform>` does.** `<g>` is a group — a folder for shapes. `transform` on it says "everything inside, draw it moved / scaled / rotated". Numbers written inside the shapes do not change; only where they end up on screen changes.

```xml
<g transform="translate(100,50) scale(2)">
  <path d="M10 10 L50 10" />
</g>
```

| point in `d` (what is written) | × 2 (scale) | + 100,50 (translate) | where it is drawn |
| ------------------------------ | ----------- | -------------------- | ----------------- |
| 10, 10                         | 20, 20      | 120, 70              | **120, 70**       |
| 50, 10                         | 100, 20     | 200, 70              | **200, 70**       |

Every shape lives in two worlds: **local coordinates** (numbers in the file, the only thing the editor may change) and **screen coordinates** (what user sees, where the mouse is). Groups nest and multiply; a shape may have its own `transform`. The gap exists even with no `transform` at all — `viewBox="0 0 640 640"` shown 320px wide makes every unit half a pixel, plus editor zoom and pan.

**Errors when the two worlds are mixed** (each one gets its own demo and its own test, see below):

| id  | error                          | example                                                                                         |
| --- | ------------------------------ | ----------------------------------------------------------------------------------------------- |
| E1  | handles in the wrong place     | anchor dot drawn at 10,10 while the line end is visible at 120,70                               |
| E2  | drag by the wrong distance     | mouse moves 30px, editor writes `+30`, group doubles it, point jumps 60px away from the cursor  |
| E3  | drag in the wrong direction    | under `rotate(90)` dragging right moves the point down                                          |
| E4  | hit test never matches         | click at screen 120,70 compared to local 10,10 — anchor cannot be picked                        |
| E5  | wrong snap angle               | 45° snapped in local space of a skewed / unevenly scaled group is not 45° on screen             |
| E6  | zero scale                     | `scale(0)` has no inverse — conversion gives `NaN`, which would be written into `d`              |
| E7  | float noise                    | inverse returns `24.999999999`, written as is into `d`                                           |
| E8  | element not rendered           | shape inside `<defs>` / `<clipPath>` / `display:none` has no screen position                     |

**Solution.** Browser already knows the whole chain (viewBox + zoom + all parent groups + own transform) and gives it as `element.getScreenCTM()`. Local → screen = multiply by it; screen → local = multiply by its inverse. Transforms are affine, so conversion is exact, and collinear / mirrored handles stay collinear / mirrored.

```ts
type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

// pure core (node --test)
function apply(m: Matrix, p: Point): Point;
function multiply(m1: Matrix, m2: Matrix): Matrix;
function invert(m: Matrix): Matrix | null; // null when not invertible (E6)
function parseTransform(value: string): Matrix; // translate / scale / rotate / skewX / skewY / matrix
function round(value: number, precision: number): number; // E7

// controller (browser)
function localToScreen(el: SVGGraphicsElement, p: Point): Point | null; // null = E6 / E8
function screenToLocal(el: SVGGraphicsElement, p: Point): Point | null;
function isEditableOnCanvas(el: SVGGraphicsElement): boolean; // false = E6 / E8
```

Guards: E5 — snapping is done in screen space, then converted. E6 / E8 — `null` result, element shown as "not editable on canvas", nothing written. E7 — written values rounded to derived precision (§4.7). Editor zoom changes the outer `viewBox` only; no CSS `transform` on any ancestor of the canvas (browsers were buggy there).

Separate from this: **editing** of transforms (move / scale / rotate objects, changing `transform` attribute) is the `transform` module in P6.

**Case study page `coords.html`**

1. **Explanation** — the text above: what a group transform does, the two worlds, with the worked table.
2. **Playground** — a path inside a group; sliders for translate / scale / rotate / skew of the group and for viewBox / zoom. Live readout of mouse position in both worlds and of the current matrix. Anchor dots drawn through `coords`.
3. **Error gallery** — one card per error E1–E8. Each card has:
   - short description in plain words
   - **animated SVG** showing the failure: the cursor moves, the point goes somewhere else, the `d` text under the picture updates with the wrong number highlighted
   - switch **naive / fixed** on a live interactive copy, so the error can be felt with own mouse and then seen gone
   - readout of the measured error in pixels (distance between cursor and point)
4. "naive" implementations live in `coords.ts` (page script) only — never in `coords.lib.ts`.

**Tests — measuring, not eyeballing**

_Pure (`coords.lib.test.ts`):_

- `parseTransform` against hand-computed matrices for every transform function and their combinations
- property test on thousands of random invertible matrices: `apply(invert(m), apply(m, p)) ≈ p`
- `invert` returns `null` for singular matrices; `round` kills float noise

_Browser (`coords.e2e.ts`):_

- **Independent oracle.** Screen position of a point is not checked with the API under test. Fixture puts a tiny marker element at the same local coordinates in the same group as the path end; `getBoundingClientRect()` of the marker gives the true screen position, calculated by the browser's layout, not by `getScreenCTM()`.
- **Fixture matrix** — same path in: plain svg · `translate` · `scale` · uneven scale · `rotate` · `skewX` · nested groups · own `transform` on the path · `viewBox` different from size · `preserveAspectRatio` variants · editor zoomed in / out · page scrolled.
- **Measured assertions for each fixture** (tolerance `0.5px`):
  - E1: centre of anchor dot − centre of marker ≤ tolerance
  - E2 / E3: Playwright drags anchor by a known screen vector; afterwards marker of the path end − cursor position ≤ tolerance
  - E4: click at marker centre selects that anchor
  - E5: after `Shift`-drag, on-screen angle of the segment is a multiple of 45° (± 0.5°)
  - E6 / E8: element reported as not editable, `d` unchanged, no `NaN` anywhere in the document
  - E7: every number written to `d` has at most `precisionFor(…)` decimals (§4.7), never more than `precision.max`
- **Test of the tests.** The same assertions are run against the "naive" switch of the error gallery and **must fail** there (expected error in px is known: e.g. 30px for E2 with `scale(2)`). Proves the tests can actually see each error, not just pass by accident.
- Pixel check as last line of defence: screenshot pixel under the cursor after drag has the stroke colour.

### 4.5 Convention: error gallery on every case study

What §4.4 does for `coords` applies to every case study: each known failure mode of the module gets

1. an id and a plain-words description on the landing page
2. an animated SVG demonstrating it (picture + affected attribute text changing together)
3. a live naive / fixed switch where it makes sense
4. a test that measures it, and — where a naive mode exists — the same test proven to fail against it

List of failure modes is written first, before the lib — it is the specification of the module.

### 4.6 Overlay (`overlay.lib.ts`, `overlay.html`, `overlay.ts`, `overlay.e2e.ts`)

Built after `coords`, before `bezier`.

**What it is.** On the canvas there are two kinds of things:

- **artwork** — the user's drawing: what is in the SVG file, in ace, in the URL
- **editor graphics** — everything the editor draws _about_ the artwork: anchor dots, handle lines and dots, selection outline, bounding box with resize squares, marquee, canvas border, grid, snap guides, hover highlight

The second group is the **overlay** — a sheet of glass over the drawing on which the editor draws with a marker. It shows where things are and gives the mouse something to grab, but is not part of the picture and must never end up in the file.

**Errors when editor graphics are drawn inside the user's `<svg>`** (the shortcut this module exists to avoid):

| id  | what goes wrong                    | why                                                                                                                          |
| --- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| O1  | editor graphics leak into the file | live tree is the truth and gets serialised → anchor dots appear in ace, URL, history, copied SVG                              |
| O2  | text edit wipes the handles        | morph makes the live tree equal to the text; dots are not in the text, so morph deletes them                                  |
| O3  | handles change size with zoom      | inside the artwork 1 unit follows zoom: at 10× dots are blobs covering the shape, at 0.25× too small to see or grab            |
| O4  | handles get deformed               | inside a group with uneven scale or skew, round dots become ellipses                                                          |
| O5  | handles hidden                     | shapes later in the file cover them; `clip-path` / `mask` / `opacity` on a parent group hides them                            |
| O6  | user's styles repaint editor       | `<style>path { fill: red }</style>` inside the user's SVG applies to handle shapes too                                        |
| O7  | drag stops at the edge             | with plain mouse events, leaving the canvas during a drag loses the drag; touch / pen do not work                              |
| O8  | hit area too small                 | a 1px line or tiny dot must be hit exactly; no tolerance zone independent of what is drawn                                    |
| O9  | **drift** (risk of the solution itself) | overlay does not move by itself: artwork moved (zoom, pan, resize) and overlay not redrawn → handles sit in the wrong place |

**Solution — separate layer, stacked exactly over the artwork, living in screen pixels**

```
<div class="canvas">                position: relative — artwork and overlay share this box
  <div class="background">          checkerboard, CSS only
  <svg class="artwork">             the live tree — ONLY user's content, nothing else ever
  <svg class="overlay">             same size, on top, no viewBox → 1 unit = 1 screen pixel
    <g data-layer="viewport">       canvas border, grid
    <g data-layer="selection">      outlines, bounding box, marquee
    <g data-layer="bezier">         handle lines, anchors, handles
    <g data-layer="guides">         snap guides, hover
</div>
```

1. **Artwork stays clean** — nothing but user content is ever inserted into it. Overlay is never serialised, sanitised or morphed → O1, O2 impossible by construction.
2. **Positions come from `coords`** (§4.4): tool asks "where on screen is local point 10,10 of this path?", overlay draws there, in coordinates relative to the shared `.canvas` box.
3. **Sizes in screen pixels from `config.json`** (`overlay.anchorSizePx`, `handleSizePx`, `hitTolerancePx`): same dot at every zoom, always round → O3, O4.
4. **Always on top, never clipped** — different element above the artwork → O5.
5. **Pointer Events with capture** — `pointerdown` on a handle calls `setPointerCapture`; drag continues outside the canvas and ends reliably; one code path for mouse, pen, touch → O7.
6. **Invisible hit zones** — every handle has a larger transparent target (`hitTolerancePx`); segments get a wide transparent stroke for "drag the line to add an anchor" → O8.
7. **Click routing** — overlay root has `pointer-events: none`, only handles and hit zones have it enabled, so a click on empty overlay falls through to the artwork shape underneath (selection by click keeps working).
8. **One owner** — `overlay.lib.ts` creates the layers in fixed order and hands each tool its own `<g>`; tools never touch each other's layer or the artwork's structure.

**Against drift (O9)**

- one `redraw()` in `overlay.lib.ts`; tools register a draw callback for their layer, nobody draws outside of it
- `redraw()` scheduled (once per animation frame) on every cause of movement: document change, selection change, zoom, pan, canvas resize (`ResizeObserver`)
- artwork and overlay sit in the same positioned box → page scroll and layout shifts move both together, no redraw needed
- during a drag the overlay is redrawn in the same frame as the artwork is mutated

**Style isolation (O6) — confirmed on the case study (2026-12-30): plan A works.** `overlay.e2e.ts` runs every scene with the artwork hosted in a shadow root: marks sit on the line ends within 0.5px, real mouse drags end under the cursor, `shadowRoot.elementFromPoint` finds elements inside, and the style sheet of the artwork does not reach the page. In addition overlay marks are painted with inline `!important` styles. Plan B is not needed. Original text:

**Style isolation (O6) — to confirm on the case study**

Inline SVG `<style>` is page-global, so it can reach the overlay and the whole editor UI.

- **Plan A:** artwork rendered inside a **Shadow DOM** root — its CSS stays inside, editor CSS stays out. First task of the case study is to verify that `getScreenCTM()`, `elementFromPoint` hit testing and pointer events behave the same inside a shadow root (run the `coords` e2e fixture matrix against a shadow-hosted artwork).
- **Plan B (fallback, if A fails verification):** `sanitize` scopes the user's `<style>` to the artwork (CSS `@scope` / prefixing selectors) or strips it; overlay design is unchanged either way.

**Interface**

```ts
type Overlay = {
  layer(name: "viewport" | "selection" | "bezier" | "guides", draw: (g: SVGGElement) => void): void;
  redraw(): void; // schedules one redraw in next animation frame
  destroy(): void;
};

function mountOverlay(canvas: HTMLElement, artwork: SVGSVGElement, options: OverlayOptions): Overlay;
```

**Case study page `overlay.html`** — explanation above, plus error gallery (§4.5): one card per O1–O9 with animated SVG and naive / fixed switch (naive = dots appended into the artwork; for O9 naive = no redraw on zoom).

**Tests — measured e2e** (`overlay.e2e.ts`, tolerance `0.5px`, oracle = marker element as in §4.4):

- O1: after selecting a path, serialised SVG is string-equal to before selection
- O2: edit text in ace → handles of the selected path still present
- O3: at zoom 0.25× / 1× / 8× anchor `getBoundingClientRect()` is `anchorSizePx` in both directions
- O4: path inside `scale(3,1)` group → anchor width equals height
- O5: `elementFromPoint` at anchor centre returns the anchor, with another shape drawn over the path and with `clip-path` on the parent group
- O6: fixture with `<style>* { fill: red; display: none }</style>` → handles keep computed colour and are visible; editor toolbar unaffected
- O7: drag started on anchor, pointer moved outside canvas and back, released → anchor ends under the pointer
- O8: click `hitTolerancePx − 1` from anchor centre selects it; `hitTolerancePx + 2` does not; click on empty overlay over a shape selects the shape
- O9 (drift): after each of zoom, pan, window resize, page scroll, and their combination → anchor centre − marker centre ≤ tolerance
- every assertion also run against the naive switch and expected to fail there

### 4.7 Number precision (part of `geometry.lib.ts`, used by every module that writes numbers)

Two rules:

1. **Only values the user changed are rounded.** A number the edit did not touch is written back exactly as it was in the file (same digits, same notation). No global pass that reformats the document — follows from "rewrite only touched segments" (§4.2) and applies the same way to `x`, `cx`, `r`, `stroke-width`, `transform`, … of other elements.
2. **Precision of a changed value is derived, not fixed.** It depends on how big one unit of that element is on screen right now, so the written number is as short as possible while the rounding stays invisible.

```ts
// unitsPerPx: how many local units of this element fit in one screen pixel (from coords matrix, §4.4)
function precisionFor(unitsPerPx: number, options: { stepsPerPx: number; max: number }): number;
function formatNumber(value: number, decimals: number): string; // rounds, trims trailing zeros, never "-0"
```

Rounding step must be at most `1 / stepsPerPx` of a screen pixel: `decimals = clamp(ceil(log10(stepsPerPx / unitsPerPx)), 0, max)`.

| situation                                              | units per px | decimals written |
| ------------------------------------------------------ | ------------ | ---------------- |
| `viewBox` 640 wide shown 640px wide                    | 1            | 1                |
| same, zoomed in 8×                                     | 0.125        | 2                |
| 24-unit icon shown 480px wide                          | 0.05         | 3                |
| same icon, path inside `scale(0.01)` group             | 5            | 1                |
| 24-unit icon zoomed in 50×                             | 0.001        | 3 (capped by `max`) |

- `unitsPerPx` comes from the element's own matrix, so a path inside a scaled group gets precision fitting that group, not the document.
- `precision.max` in `config.json` is only the **upper bound**; `precision.stepsPerPx` says how fine relative to a pixel (default 10 = a tenth of a pixel).
- Zooming in before a fine adjustment gives more decimals — same as working closer gives more accuracy.

Tests (pure): table above as cases; `formatNumber` edge cases (`-0`, `1.0`, `0.30000000000000004`, large values, exponent notation never produced); in `pathdata` invariant test — untouched number tokens are string-equal after an edit, touched ones have at most `precisionFor(…)` decimals.

### 4.8 Paint property resolver (`styleprop.lib.ts`, `styleprop.html`, `styleprop.ts`, `styleprop.e2e.ts`)

Built first in P7; `color`, `style` and `paint` read and write shape properties **only through it**.

**Background: a shape can get its colour from five different places**

```xml
<!-- 1. attribute on the shape -->
<path fill="red" d="…" />

<!-- 2. inline style on the shape -->
<path style="fill: red" d="…" />

<!-- 3. rule in a <style> block, matched by class / tag / id -->
<style>.warn { fill: red }</style>
<path class="warn" d="…" />

<!-- 4. inherited from a parent group — the shape itself says nothing -->
<g fill="red">
  <path d="…" />
</g>

<!-- 5. currentColor — "use the text colour of wherever this SVG is placed" -->
<path fill="currentColor" d="…" />
```

Nothing at all = default (`fill` black, `stroke` none, `stroke-width` 1). When several are present the browser picks by fixed priority, strongest first:

**inline style → `<style>` rule → attribute → inherited from parent → default**

(a `<style>` rule beats an attribute on the shape). Same for every paint property: `stroke`, `stroke-width`, `opacity`, `stroke-linecap`, `fill-rule`, …

**Errors of an editor that reads and writes only the attribute**

| id  | what goes wrong                    | example                                                                                                                                  |
| --- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | panel shows the wrong value        | shape inside `<g fill="red">` has no `fill` attribute → panel says "black / none" while the shape is visibly red                          |
| S2  | change has no effect               | shape has `style="fill: blue"`; editor writes `fill="green"`; inline style is stronger → shape stays blue, file now has both              |
| S3  | change hits other shapes           | colour comes from `.warn` rule or parent `<g>`; editing it at the source recolours every other shape using that class / group             |
| S4  | `currentColor` shown as a colour   | browser resolves it to the text colour of the editor page → picker shows grey, saving writes `#333` and destroys `currentColor`           |
| S5  | palette of used colours incomplete | built from attributes only, misses colours in `style=""`, `<style>` rules and gradient stops                                              |
| S6  | notation rewritten                 | browser reports `rgb(255, 0, 0)`; writing that back replaces the user's `red` / `#f00`, and `red` and `#f00` look like two palette entries |

**Solution — two questions, one write policy**

```ts
type PropSource =
  | { kind: "inline"; owner: Element } // style="" on this element
  | { kind: "rule"; selector: string; sharedBy: number } // <style> rule, and how many elements it matches
  | { kind: "attribute"; owner: Element } // attribute on this element
  | { kind: "inherited"; owner: Element } // nearest ancestor that declares it (by any of the above)
  | { kind: "default" };

type ResolvedProp = {
  effective: string; // what is drawn, normalised (for comparing)
  declared: string | null; // text exactly as written in the file: "red", "#f00", "currentColor", "url(#g1)"
  source: PropSource;
};

type WriteResult = { ok: boolean; wroteTo: "attribute" | "inline"; warning: string | null };

function resolveProp(el: SVGElement, name: string): ResolvedProp;
function writeProp(el: SVGElement, name: string, value: string): WriteResult;
function resetProp(el: SVGElement, name: string): void; // remove own declaration → back to inherited / rule / default
function collectColors(root: SVGSVGElement): PaletteEntry[]; // for `color` module
```

1. **What value is in effect?** — `getComputedStyle(el)`; the browser applies the whole priority chain → S1.
2. **Where does it come from?** — walk the chain in priority order (inline → matching `<style>` rules → attribute → ancestors → default), stop at first hit → `source`.
3. **Write policy — always change this shape only, in the weakest place that still wins:**

| value currently comes from | editor writes to           | why                                                               |
| -------------------------- | -------------------------- | ----------------------------------------------------------------- |
| attribute on the shape     | the same attribute         | already the right place                                           |
| inline style on the shape  | the same inline style      | attribute would lose to it (S2)                                   |
| inherited from parent      | new attribute on the shape | overrides locally, parent and siblings untouched (S3)             |
| default                    | new attribute on the shape | simplest form                                                     |
| `<style>` rule             | inline style on the shape  | attribute would lose to the rule (S2); rule itself untouched (S3) |

- After every write the lib re-reads `getComputedStyle` and checks the new value really is in effect; if not (e.g. `!important` in a rule) → `warning`, shown to the user, never a silent no-op.
- `<style>` rules are read-only in v1. Changing a whole group = select the `<g>` and edit there (same policy applies to it).
- **Properties panel shows the source** next to every value: `own` · `inherited from <g#icons>` · `from rule .warn (5 shapes)` · `default`, plus "reset" action.
- **`currentColor` (S4)** — recognised from the _declared_ text, never from the computed colour; its own named swatch in picker and palette (like `none`); writing keeps the word. Canvas gets a preview text colour from `config.json` (`document.currentColorPreview`) so such icons are visible while editing.
- **Palette (S5, S6)** — `collectColors` gathers from attributes, inline styles, `<style>` rules and gradient stops. Entries compared in normalised form (`red`, `#f00`, `#ff0000`, `rgb(255,0,0)` = one entry), each remembers the notation first seen in the file and writes that one back. Special entries: `none`, `currentColor`, `url(#id)` paint servers.

**Case study page `styleprop.html`** — explanation above; five copies of the same red shape, one per source, panel next to each showing value + source; error gallery (§4.5) with cards S1–S6: animated SVG (picture + the changing piece of markup under it) and naive / fixed switch (naive = attribute only).

**Tests** — browser-only lib (needs `getComputedStyle`) → measured e2e (`styleprop.e2e.ts`), for every source × every paint property:

- S1: value shown in panel equals colour of the pixel sampled from the shape (screenshot)
- S2: after changing the value, sampled pixel has the new colour
- S3: after changing one shape, sampled pixels of sibling shapes / other members of the class unchanged; parent `<g>` and `<style>` text string-equal to before
- S4: shape with `currentColor` → panel shows `currentColor`; after changing another property of the same shape `fill="currentColor"` is still in the file
- S5: fixture with one colour in each place → palette lists all of them
- S6: fixture with `red` + `#f00` + `rgb(255,0,0)` → one palette entry; applying it to a new shape writes `red`
- diff check: each write changes only the one attribute / style property it should (string diff of the document)
- `!important` rule fixture → `writeProp` returns warning
- every assertion also run against the naive switch and expected to fail

### 4.9 Document frame and view (`viewport.lib.ts`, `viewport.html`, `viewport.ts`, `viewport.lib.test.ts`, `viewport.e2e.ts`)

Two different things are loosely called "canvas". They are kept apart everywhere — in code, in the panel, on screen:

|                    | **Document frame**                                                        | **View**                                                                                   |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| what it is         | the drawing area the SVG itself declares                                  | how the editor shows that drawing to you right now                                         |
| made of            | `viewBox`, `width`, `height`, `preserveAspectRatio` on the root `<svg>`   | zoom, pan, grid, background, frame border on / off, showing content outside the frame, preview colour for `currentColor` |
| **part of the SVG** | **yes** — changes the file, ace text and URL                              | **no** — never written to the file                                                         |
| undo / redo        | yes, a normal history step                                                | no, not in history                                                                         |
| remembered in      | the SVG                                                                   | browser `localStorage` (defaults from `config.json`)                                       |

**Where the frame is — resolution order.** Real files declare it in different ways, so the editor decides in this order and always tells which rule was used:

| order | the file has                                              | frame used                                         | shown as                                                    |
| ----- | --------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| 1     | `viewBox`                                                 | the `viewBox` rectangle                            | solid border, label `0 0 24 24 · from viewBox`              |
| 2     | no `viewBox`, absolute `width` + `height` (also `mm`, `pt`, `em` … converted by the browser to px) | `0 0 width height` | solid border, label `640 × 640 · from width / height`       |
| 3     | neither, or only percentages                              | bounding box of the content                        | **dashed** border, label `estimated from content — SVG declares no frame`, button "write as viewBox" |

Failure modes this covers (error gallery, §4.5): V1 `viewBox` only · V2 `width`/`height` only · V3 both, with different proportions (`preserveAspectRatio` decides) · V4 percentages · V5 physical units · V6 nothing declared · V7 `viewBox` not starting at `0 0` (negative origin) · V8 content lying outside the frame.

**How it is built.** The user's root `<svg>` (the document, with its frame) sits inside an editor-owned host `<svg>` (the view). Zoom and pan change only the host's `viewBox`; the user's element is never altered for viewing purposes. Frame border, its label and the grid are drawn in the overlay (§4.6). Content outside the frame is hidden by default as in a browser; the view option "show outside frame" reveals it dimmed (done with editor CSS on the host, not by writing `overflow` into the SVG).

**Controls — two clearly separated groups** in the side panel when nothing is selected (same two groups, same wording, in the toolbar tooltips):

```
┌──────────────────────────────────────────────┐
│ 📄 DOCUMENT — saved in the SVG               │
│    changes the file, the text and the URL     │
│                                              │
│  viewBox   x [0]  y [0]  w [24]  h [24]      │
│  width  [24]      height [24]   (optional)   │
│  preserveAspectRatio [xMidYMid meet ▾]       │
│  presets: 16  24  32  48  512                │
│  [fit frame to content] [resize on canvas]   │
│  frame from: viewBox                         │
├──────────────────────────────────────────────┤
│ 👁 VIEW — editor only, NOT part of the SVG    │
│    never saved to the file, not in undo       │
│                                              │
│  zoom [100%] [−] [+] [fit]                   │
│  background: checker | white | dark          │
│  [x] frame border   [ ] grid   [ ] outside   │
│  currentColor preview [■ #1f1f1f]            │
└──────────────────────────────────────────────┘
```

- the two groups differ visually (header, icon, tint), and every control's tooltip (`popover-vanilla-tooltip`) starts with "Saved in SVG:" or "View only:"
- `viewBox` = coordinate system of the drawing; `width` / `height` = size the image asks for when placed on a page — explained in one line under the fields, both editable, `width` / `height` can be removed
- "resize on canvas": drag handles on the frame border; changes `viewBox` only, artwork stays where it is
- "fit frame to content": `viewBox` = bounding box of content (+ optional padding)
- on the canvas the frame border is the only document thing drawn by the editor, and it carries its label; grid and background are visibly subdued

**Pure core** (`node --test`): `resolveFrame({ viewBox, width, height, contentBox }) → { rect, source: "viewBox" | "size" | "content" }`, parsing of `viewBox` and lengths, zoom / pan maths (zoom at cursor keeps the point under the cursor), fit-to-view.

**Tests — measured e2e** (`viewport.e2e.ts`): one fixture per V1–V8, each with a marker rectangle drawn at the expected frame → border `getBoundingClientRect()` equals the marker's (± 0.5px) and the label names the right source. **Separation test:** every View control changed in turn → serialised SVG string-equal, history length unchanged, `?svg=` unchanged; every Document control changed → SVG changed in exactly that attribute, one history step, undo restores it. Zoom at cursor: point under cursor before = point under cursor after.

### 4.10 Layers panel — element tree (`tree.lib.ts`, `tree.html`, `tree.ts`, `tree.lib.test.ts`, `tree.e2e.ts`)

Own panel in the layout (left column, under Source). Shows the document as a tree of its elements, so that anything can be found and selected without having to hit it on the canvas.

**Why it is needed** (error gallery, §4.5):

| id  | problem without a tree                                                                             |
| --- | -------------------------------------------------------------------------------------------------- |
| T1  | a shape completely covered by another cannot be clicked on the canvas                               |
| T2  | click hits a child, but the user wants its group (or the other way round) — nesting is invisible     |
| T3  | elements with no visible body cannot be selected at all: empty group, zero-size shape, `fill="none"` without stroke, things in `<defs>` |
| T4  | drawing order (what is on top) can be changed only blindly, one step at a time                      |
| T5  | renaming an `id` by hand in the text breaks everything pointing to it (`url(#id)`, `href="#id"`)     |

**What a row shows:** indent by depth · expand / collapse arrow for groups · icon of element type · label (`id` if present, else tag name + short hint such as `path · 12 anchors`, `rect 24×24`) · small swatch of its fill / stroke (from `styleprop`) · eye and lock toggles.

**Order:** top of the list = drawn on top (last in the file), as in other drawing tools; switchable to file order with `tree.order` in `config.json`. `<defs>` content (gradients, clip paths, patterns) is listed in its own collapsed section "Definitions" at the bottom.

**What can be done**

| action                         | how                                                             | part of SVG?                                           |
| ------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------ |
| select                         | click row; `⇧` / `⌘` click for several; arrows move up / down   | no (selection is editor state)                         |
| select all on a layer          | button on a group row = all its children; kind chips `all · shapes · text · opaque` + "select all shown" (§4.16) | no        |
| two-way sync with canvas       | selecting on canvas scrolls to and marks the row; hovering a row highlights the element on canvas | no                   |
| sync with Source               | selecting a row marks that element's text range in ace           | no                                                     |
| reorder / move into a group    | drag the row; drop line shows where it lands                     | **yes** — changes element order, one undo step         |
| group / ungroup, duplicate, delete | context menu on row (`popover-vanilla-context-menu`); delete guarded by `popover-vanilla-popconfirm` | **yes**            |
| rename                         | double click label → edit `id`                                   | **yes** — and every reference to the old `id` is updated in the same step (T5) |
| hide while working (eye)       | toggle on row                                                    | **no — view only**, element stays in the file untouched |
| lock while working             | toggle on row; locked element ignores clicks on canvas           | **no — view only**                                     |

View-only toggles follow the rule of §4.9: marked in the panel header ("eye / lock: editor only, not saved in SVG"), kept out of history and out of the file. Setting real `display="none"` is done in Properties, where it is labelled as saved.

**Stays in sync by construction.** Rows are bound to the live elements; the tree is rebuilt from the live tree on every document change (canvas edit, text edit after morph, undo / redo). Because morph keeps element identity (§1 "Sync"), expanded groups and selection survive a text edit.

**Pure core** (`node --test`): tree model built from a plain description of nodes; validation of a move (cannot drop into itself or own descendant, cannot drop into a non-container); label generation; `id` uniqueness; rewriting of references when an `id` changes (`url(#a)`, `href="#a"`, `xlink:href="#a"`, in attributes and inline styles).

**Tests — e2e** (`tree.e2e.ts`): T1 covered shape selected through its row gets handles on canvas · T2 group row vs child row select different things · T3 empty group / `<defs>` gradient selectable · T4 after dragging a row, pixel at an overlapping point changes colour and file order matches · T5 rename `id` used by a gradient → fill still rendered (pixel) and `url(#new)` in the file · text edit in ace adds an element → row appears, expanded state kept · eye / lock toggles leave serialised SVG string-equal and history unchanged · drop into own descendant refused.

### 4.11 Import / export (`fileio.lib.ts`, `fileio.html`, `fileio.ts`, `fileio.lib.test.ts`, `fileio.e2e.ts`)

Everything that brings a document in or takes it out, in one "File" group of the toolbar.

| action            | how                                                                                              | notes                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **New document**  | dialog (`popover-vanilla-modal-dialog`): size from presets (`document.sizePresets`) or custom    | creates `<svg xmlns viewBox="0 0 w h">`; if current document is not empty → `popover-vanilla-popconfirm` first; it is one undo step, so nothing is lost |
| **Open file**     | file picker, `.svg` only                                                                         | file is read as text → same path as paste                                                         |
| **Drag and drop** | drop a `.svg` file anywhere on the page; drop zone highlighted while dragging over                | several files dropped → first one opened, the rest reported; non-SVG refused with a message        |
| **Paste**         | paste SVG text into ace, or with focus on canvas                                                 | on canvas: whole `<svg …>` document replaces after confirm; a fragment is pasted as elements (`clipboard` module) |
| **Download**      | saves `name.svg`; name from the root `id` / `<title>` if present, else `icon.svg`, editable       | exactly the text shown in ace                                                                     |
| **Copy SVG**      | puts the SVG text on the system clipboard                                                        | toast confirms (`popover-vanilla-toast`)                                                          |
| **Copy URL**      | puts the current page URL (with `?svg=…`) on the clipboard                                       | shows URL length; warns if over `url.warnLength`                                                  |

Rules:

1. **Every way in goes through `sanitize` (§4.1)** — file, drop, paste and URL are the same untrusted input. What was stripped is reported the same way.
2. Every way in replaces the document as **one history step** (`origin: "import"`), so undo returns to the previous document.
3. Size guard: file over `fileio.maxFileBytes` (config) is refused with a message, before parsing.
4. Not SVG at all (no root `<svg>`, XML error) → message, current document untouched.
5. What goes out is always the serialised live tree — never contains editor graphics (overlay) or view-only state (eye / lock, zoom).

**Pure core** (`node --test`): file name derivation and cleaning, size / type checks, building of the empty document for a given size. **e2e:** each action round-trips (new → draw → download → open the downloaded file → same SVG; copy SVG → paste → same SVG; copy URL → open URL → same SVG); dropped hostile fixture is sanitised; oversize and non-SVG files refused with document unchanged; undo after import restores previous document.

Possible later, not in this plan: export to PNG, minified export.

### 4.12 Pen tool (`pen.lib.ts`, `pen.html`, `pen.ts`, `pen.lib.test.ts`, `pen.e2e.ts`)

Creating a new path is different logic from editing an existing one (`bezier`): there is no path yet, the shape grows point by point, and the same mouse press means different things depending on what came before. Built right after `bezier`, on top of its model.

**Gestures**

| gesture                         | result                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| click                           | adds a `corner` anchor without handles → straight segment from the previous anchor              |
| press + drag                    | adds a `symmetric` anchor, the drag pulls its handles out → curved segment                      |
| `⌥` while dragging the handle   | breaks the pair: only the outgoing handle follows the mouse, anchor becomes `corner`            |
| `⇧` while placing / dragging    | constrains to 45° steps (measured on screen)                                                    |
| click the first anchor          | closes the path (`Z`); first anchor is highlighted when the cursor is within `hitTolerancePx`   |
| `Enter`                         | finishes the path open                                                                          |
| `Backspace` (or `⌘Z` while drawing) | removes the last placed anchor, drawing continues                                           |
| `Esc`                           | discards the path being drawn                                                                   |
| click an end of an existing open path | continues that path instead of starting a new one                                         |
| switching tool mid-drawing      | same as `Enter` (path kept open) — nothing is silently lost                                     |

While drawing, the overlay shows a preview ("rubber band") of the segment from the last anchor to the cursor, so the result is visible before the click.

**Result.** A new `<path>` with paint defaults from `config.json` (`color.defaultFill`, `color.defaultStroke`, `stroke.defaultWidth`, linecap / linejoin), inserted into the group currently entered (or the root); its `d` written through `pathdata` with derived precision (§4.7). Coordinates go through `coords`, so drawing inside a transformed group lands under the cursor. **One finished path = one history step**; undo after finishing removes the whole path.

**Pure core** — a small state machine, no DOM: `penReduce(state, event) → state`, with events `press`, `drag`, `release`, `move`, `enter`, `escape`, `backspace` and modifiers; the path under construction is a `bezier` `Subpath`.

**Failure modes** (error gallery, §4.5): N1 a click with a 1px hand tremor creates a curved anchor with microscopic handles (fixed by `pointer.clickTolerancePx`) · N2 closing the path loses or distorts the handle of the first anchor · N3 drawing inside a scaled / rotated group puts anchors away from the cursor · N4 switching tool or pressing `Esc` mid-path leaves a half-made path or loses work unexpectedly · N5 anchor placed on top of the previous one (double click) creates a zero-length segment.

**Tests.** Pure: sequences of events → expected `d` (triangle by three clicks + close; S-curve by two drags; `Backspace` mid-way; `⌥` break; zero-length click ignored), random event sequences always end in a valid model. e2e: Playwright draws the same shapes with the real mouse and compares resulting `d`; N1–N5 each measured, also against naive switch; draw inside `scale(2) rotate(30)` group → every anchor under its click point (± 0.5px).

### 4.13 One-way actions (flag in `actions` registry, convention for every module)

Some actions cannot be turned back by another action of the editor, because they throw information away:

| action                           | what is lost                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------ |
| shape → path                     | it is no longer a `<rect>` / `<circle>` …: no `width`, `rx`, `r` to edit        |
| arc → curve                      | true arc (radius) becomes an approximating bezier                               |
| apply transform into coordinates | the `transform` attribute and the original numbers                              |
| flatten curve                    | curves become many straight segments                                            |
| simplify path                    | anchors are removed, shape changes slightly                                     |
| boolean operation                | the original shapes are replaced by the result                                  |
| offset path                      | (when replacing the original) the original outline                              |
| ungroup                          | the group, its `id`, its shared attributes are pushed down to children          |
| release clip / mask              | the link between shape and clip                                                 |

**Rules — clear information, and always revertable with undo**

1. Every such action is registered with `oneWay: { loses: "…" }`. From that one flag:
   - its button / menu item carries a visible **one-way mark** (icon + "one-way" label), the same everywhere
   - its tooltip says in plain words what will be lost (text of `loses`)
   - right after it runs, a toast (`popover-vanilla-toast`) says what happened and offers the way back: `Rectangle converted to path — Undo (⌘Z)` with an **Undo** button
2. **Exactly one history step.** Undo restores the document to the **identical text** as before the action (same element, same attributes, same place in the tree, same number notation); redo re-applies it.
3. No blocking "are you sure?" dialog by default — undo is the safety net and dialogs on every conversion get in the way (`actions.confirmOneWay` in `config.json` turns a popconfirm on for those who want it).
4. **Honest limit, stated in the tooltip of the one-way mark:** undo works while the page stays open. History is not stored in the URL — after reload or when opening a copied link only the current SVG exists, and the conversion can no longer be undone.
5. Conversions the editor does on its own while editing (e.g. `H` → `L`, `S` → `C` in §4.2) are not one-way actions: they keep the shape, are part of the user's edit step, and are shown in the rule log.

**Test (generic, in main editor e2e):** loops over every registered action with `oneWay` → run it on its fixture → mark and tooltip present, toast shown → undo → serialised SVG **string-equal** to before → redo → equal to after. A new one-way action without a fixture fails this test, so none can be added unflagged or un-undoable.

### 4.14 Problems tab (`problems.lib.ts`, `problems.html`, `problems.ts`, `problems.lib.test.ts`, `problems.e2e.ts`)

One place where everything wrong with the current document is listed — a third tab of the side panel, next to Properties and Shortcuts.

**Tab label signals the state without opening it:**

| state                       | tab label                                         |
| --------------------------- | ------------------------------------------------- |
| nothing to report           | `Problems`                                        |
| warnings only               | `Problems` + amber warning icon + count           |
| at least one error          | `Problems` + **red error icon** + count           |

(error icon: `svg/bxs-error.svg` — `bxs:error`, MIT, registered in `ai.md`; inlined in the tab label so it takes the red colour through `currentColor`. The same shape in amber is used for the warning state.)

**What is reported**

| severity | source      | example                                                                                   |
| -------- | ----------- | ----------------------------------------------------------------------------------------- |
| error    | XML         | text in ace is not well-formed: `line 4, column 17: attribute value not closed` — canvas keeps the last good drawing |
| error    | document    | root element is not `<svg>`; duplicate `id`; reference to an `id` that does not exist       |
| warning  | sanitiser   | `removed <script>`, `removed attribute onclick on <path>`, `removed external href on <image>` (§4.1) |
| warning  | paint       | a value was written but did not take effect (`!important` rule, §4.8)                       |
| warning  | URL         | link is longer than `url.warnLength` and may stop opening                                   |
| warning  | not editable | element cannot be edited on canvas (zero scale, not rendered — §4.4 E6 / E8)               |
| info     | frame       | SVG declares no frame, estimated from content (§4.9)                                        |

**Behaviour**

- it is a **live list, not a log**: an entry exists while the problem exists and disappears when it is fixed
- each entry: severity icon, message in plain words, source, and — when known — `line:column`; clicking it puts the cursor on that place in ace and, if it concerns an element, selects it in Layers and on canvas
- the same entries with a position are also shown as markers in the ace gutter on the offending line (ace annotations), so the error is visible right where the text is
- an error appearing does not steal focus and does not switch tabs — only the icon in the label lights up; a blocking alert (`alert-webcomponent`) is kept only for things that stop the editor itself (invalid `config.json`)
- other modules report through one call: `problems.set(source, entries)` replaces all entries of that source

**Pure core** (`node --test`): the store (set / replace per source, counts per severity, ordering errors first), extraction of line / column from the browser's XML error text (formats of Chrome, Firefox, Safari as fixtures). **e2e:** break the XML → red icon + count in tab label, entry with line, gutter marker on that line, click entry → ace cursor there; fix the text → icon gone; hostile fixture → warning entries, amber icon, no red; error + warning together → red wins; focus stays where it was.

### 4.15 Text tool (`text.lib.ts`, `text.html`, `text.ts`, `text.lib.test.ts`, `text.e2e.ts`)

Creating and editing `<text>` on the canvas. Built in P7, after `styleprop` (text is painted through it like any shape).

**What SVG text is — and what makes it awkward**

```xml
<text x="4" y="20" font-family="Inter" font-size="6" text-anchor="start">NEW</text>
```

- `x` / `y` is the position of the **baseline** of the first character, not the top-left corner of a box
- there is **no automatic line wrapping**: several lines exist only as separate `<tspan>` pieces, each moved down by hand (`dy`)
- the browser gives no built-in way to type into SVG text; an editor has to provide the typing itself
- the letters are drawn with whatever font the **viewer's** machine has — the same file can look different elsewhere

**What the tool does**

| action                    | how                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| create text               | text tool (`T`), click on canvas → new `<text>` at that point, typing starts at once                                                  |
| edit existing text        | double click it (select tool), or select + `Enter`                                                                                    |
| typing                    | a small input box attached to the text in the overlay; **the real SVG text on the canvas updates on every keystroke**, so what you see is the true rendering |
| new line                  | `Enter` in the input → new `<tspan x="…" dy="…">` line (`text.lineHeight` from config)                                                |
| finish / cancel           | `⌘Enter` or click outside = keep; `Esc` = drop the changes of this editing session; text left empty = element removed                 |
| move / scale / rotate     | as any object (select tool); dragging changes `x` / `y`                                                                                |
| font family               | list from `config.json` (`text.fonts`); current value of a pasted text is kept even if not in the list                                |
| size, weight, style       | `font-size` (presets + free value), bold, italic                                                                                      |
| alignment                 | `text-anchor`: start / middle / end; switching keeps the text where it visually is (x is recalculated)                                |
| letter spacing            | `letter-spacing`                                                                                                                      |
| colour, outline           | fill / stroke through `styleprop` + `color`, same as shapes                                                                           |

**Version 1 limit, stated openly:** typing happens in the attached input box, not with a blinking caret inside the SVG text itself. In-place caret editing (click between two letters on the canvas) is a later refinement; the model and tests below do not change for it.

**Simple text vs complex text.** Text made by this tool is always "simple": plain characters, optionally split into lines. Pasted files can contain much more — every letter placed separately (`x="1 5 9"`, `rotate="…"`), text following a curve (`<textPath>`), words with different styles inside one line (nested `<tspan>`). Rewriting such text from an input box would silently flatten it.

- pure function `classifyText(element description) → "simple" | "complex"` decides
- **simple** → fully editable with the tool
- **complex** → kept untouched, handled as a box (move / scale / delete, wording only in ace), badge "complex text — edit in source" in Layers and Properties; an explicit one-way action (§4.13) "simplify text" converts it to simple text for those who want to edit it

**Fonts — honest limits**

- the tool can only _name_ a font; it cannot put the font into the SVG. Properties shows a note next to the font field: "font is not embedded — looks the same only where this font is installed"
- "convert text to outlines" (text → paths, so it looks identical everywhere) needs the glyph shapes of the font, which the browser does not hand out. It would need a font-parsing library plus font files shipped with the editor → **not planned (decided)**; revisited only if a real need appears

**Pure core** (`node --test`): model `{ lines: string[], x, y, anchor, lineHeight, … }` ⇄ description of `<text>` / `<tspan>` nodes; `classifyText`; whitespace rule (below); anchor switch maths given measured widths; editing session state (start / change / commit / cancel).

**Failure modes** (error gallery, §4.5)

| id  | what goes wrong                                                                 | handling                                                                                   |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| X1  | typed `<`, `&`, `"` break the XML or get interpreted as markup                   | content is always set as text (`textContent`), never as markup; serialiser escapes it       |
| X2  | leading, trailing and double spaces vanish (XML collapses whitespace)            | when content has such spaces the element gets `xml:space="preserve"`                        |
| X3  | pressing Enter does nothing useful — SVG has no line breaks                      | lines are `<tspan>`s with `dy`; removing a line removes its `<tspan>`                       |
| X4  | editing complex text flattens per-letter layout                                  | `classifyText` → complex text is not opened in the tool                                     |
| X5  | input box appears away from the text under zoom / rotated group                  | positioned through `coords` (§4.4) from the text's real box                                 |
| X6  | changing alignment makes the text jump                                           | `x` recalculated from measured width so the picture stays put                               |
| X7  | empty `<text>` elements left behind                                              | committing empty content removes the element (one undo step)                                |
| X8  | half-typed characters of input methods / emoji committed too early               | updates wait for composition end                                                            |
| X9  | every keystroke becomes an undo step                                             | one editing session = one history step                                                      |
| X10 | text looks different on another machine                                          | cannot be fixed by the tool — the font note above makes it visible                          |

**Case study page `text.html`** — explanation above; playground (type, break lines, change font / size / alignment) with the markup shown under the picture and changing with it; one simple and one complex example side by side; error gallery X1–X9 with naive / fixed switch; demo animations: typing a word and watching `<text>` appear, Enter creating a `<tspan dy>`, alignment switch recalculating `x`.

**Tests**

- pure: lines ⇄ tspans round trip; `classifyText` on fixtures (plain, multi-line, per-letter `x`, `textPath`, nested styled tspans); whitespace rule; session → exactly one change on commit, none on cancel
- e2e (`text.e2e.ts`): click + type → `<text>` with that content in the file · type `<b>&"` → rendered literally and file still valid XML (X1) · two spaces → measured width larger than with one (X2) · Enter → second `<tspan>`, lower on screen (X3) · complex fixture → tool does not open, file string-equal after trying (X4) · input box within tolerance of the text box inside `rotate` + `scale` group (X5) · anchor switch → box position unchanged ± 0.5px (X6) · clear all + commit → element gone, undo brings it back (X7) · type 10 characters, undo once → all gone (X9) · `Esc` → file string-equal to before the session
- sanitiser allowlist includes `text`, `tspan`, `textPath` (checked in `sanitize.e2e.ts`)

### 4.16 Opaque elements — everything the editor has no tool for (`opaque.lib.ts`, `opaque.html`, `opaque.ts`, `opaque.lib.test.ts`, `opaque.e2e.ts`)

One generic rule instead of a special case per kind of element.

**Three classes — every element of a pasted file falls into exactly one:**

| class      | which elements                                                                                                  | what the editor does                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **known**  | the ones with tools: `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `g`, root `svg`, simple `text`; later gradients, patterns, clip paths, masks | full editing                                                            |
| **opaque** | **everything else that is safe**: `image`, `use` / `symbol`, complex text, shapes with a filter stay known but the `filter` itself, `marker`, `switch`, `a`, animations, anything the editor does not recognise | kept exactly as it is, treated as a sealed box — see below               |
| **unsafe** | whatever the sanitiser removes (§4.1): scripts, `foreignObject`, event handlers, links to outside               | removed on the way in, reported in the Problems tab                      |

"Opaque" is the default: the editor does not need a list of unsupported things. An element is opaque simply because no tool claims it — so a kind of element nobody thought of is still handled, the same way as the others.

**What can be done with an opaque element — and nothing more**

| allowed                                   | how it is done                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| see it                                    | rendered by the browser as it is                                                                           |
| select it                                 | click on canvas or its row in Layers; gets a plain bounding box, **no anchors, no handles inside**          |
| move, scale                               | drag the box / its corner handles — the editor changes **only the `transform` attribute of that element**   |
| **remove**                                | `Delete` / `Backspace` or context menu — removes the whole element from the file, one undo step              |
| reorder, group, duplicate                 | as any object                                                                                              |
| select all of them at once                | "select all on this layer" (below) — then move, scale or remove them together                               |
| change anything else                      | by hand in ace                                                                                             |

**Sealed means: the editor never writes inside it.** No attribute of the element other than `transform`, and nothing in its children, is ever changed by a tool. Moving and scaling work for any drawable element without understanding what it is, precisely because they are done from the outside. The properties panel for an opaque selection shows only position, size, and the note "no editing tools for `<image>` — move, scale, or edit in source".

**"Separate layer" — in the panel, not in the file.** Opaque elements are shown apart: marked with an "opaque" badge in Layers, with a filter "show only opaque / hide opaque", and drawn on the overlay with a different (dashed) selection box. They are **not** physically moved into a separate group in the SVG — that would change what is drawn on top of what and which inherited styles apply, i.e. change the picture. They stay exactly where they are in the file.

**Layers and "select all on this layer".** In this editor a layer is one of two things, and both can be selected whole:

| layer                         | what it contains                                                                 | how to select everything on it                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **a group** (`<g>`), or the root | its direct children — this is what exists in the file                          | "select all in group" button on the group's row in Layers and in its context menu; `⌘A` on canvas selects all on the level currently entered |
| **a kind** (virtual layer)    | all elements of one class across the document: **opaque**, editable shapes, text | chips at the top of Layers: `all · shapes · text · opaque`; picking one filters the list, and "select all shown" selects exactly those |

- with several elements selected, move and scale act on the selection as one box: each element gets its own `transform` change, calculated around the common box, so their arrangement is kept; opaque ones stay sealed
- remove acts on all of them, as one undo step
- a mixed selection (shapes + opaque) is allowed; the properties panel then offers only what applies to all (position, size, remove)
- virtual layers exist only in the panel (view only, §4.9) — nothing is written to the file for them

**Things with nothing to move** — `<filter>`, `<style>`, `<title>`, `<desc>`, `<metadata>`, comments, unknown content of `<defs>`: no box, nothing to drag. Kept untouched, listed in the "Definitions" section of Layers, editable in ace.

**What passes the sanitiser and how it is treated (decided)** — this table is the sanitiser's allowlist (§4.1) and the "treat as a box" rule in one:

| element                                                                 | kept? | treated as                                      | what you can do                                                                                                   |
| ----------------------------------------------------------------------- | ----- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `g`, `svg` | yes | known                                         | full editing with tools                                                                                           |
| `text`, `tspan` — simple                                                | yes   | known                                           | text tool (§4.15)                                                                                                 |
| `text` with per-letter positions, nested styled `tspan`, `textPath`     | yes   | opaque box                                      | move, scale, remove; wording in ace; "simplify text" to make it editable                                          |
| `image`                                                                 | yes — embedded (`data:`) only; picture from a web address is removed and reported | opaque box | move, scale, remove                                                               |
| `use`, `symbol`                                                         | yes — references inside the same document only; to other files removed and reported | opaque box (each instance) | move, scale, remove the instance; the source shape is edited with its own tools and changes every instance |
| `linearGradient`, `radialGradient`, `pattern`, `clipPath`, `mask`       | yes   | known once their module exists (P6 / P7), kept untouched until then | —                                                                                             |
| `filter` and its `fe…` parts, `filter="…"` on a shape                   | yes   | no box (definition); the shape using it stays known | effect visible; edit or remove the filter in ace (preset effects have their own tool, §4.17)                                |
| `animate`, `animateTransform`, `animateMotion`, `set`, CSS animations   | yes   | no box; the animated shape keeps its own class  | kept in the file; paused on canvas while editing                                                                  |
| `style`                                                                 | yes   | no box (definition)                             | rules respected and shown as source of values (§4.8); edited in ace                                               |
| `marker`, `switch`, `a`                                                 | yes (`a`: link target sanitised) | opaque box; `a` behaves like a group | move, scale, remove                                                                         |
| `title`, `desc`, `metadata`, comments                                   | yes   | no box (info)                                   | kept; listed under "Definitions"; edited in ace                                                                   |
| any other element the sanitiser considers safe                          | yes   | opaque box if it draws something, else no box   | move, scale, remove                                                                                               |
| `script`, `foreignObject`, `on…` attributes, `javascript:` links, links to outside | **no** | unsafe                                 | removed on the way in, listed in Problems                                                                         |

**Two rules (decided):**

1. **Animations are paused on the canvas while editing** (view only, nothing written to the file; they play again in the downloaded SVG) — otherwise animated shapes move away from their boxes and handles.
2. **Program-specific attributes** (`inkscape:…`, `sodipodi:…`, `sketch:…`) are not on the sanitiser's safe list and are dropped on paste, reported as one info line in Problems ("removed 14 Inkscape-specific attributes").

**Pure core** (`node --test`): `classify(element description) → "known" | "opaque"` (driven by the list of registered tools, so adding a tool automatically moves its elements to "known"); composing a move / scale into an existing `transform` value without touching the rest of it.

**Failure modes** (error gallery, §4.5): Q1 opaque element lost on paste (not let through) · Q2 a tool writes inside an opaque element (e.g. paint panel adds `fill` to an `<image>`) · Q3 moving one changes its inner markup instead of `transform` · Q4 existing `transform` of the element destroyed by the move instead of combined with it · Q5 element with nothing to draw gets a zero-size box that cannot be deselected / blocks clicks · Q6 animated element drifts away from its box.

**Tests — e2e** (`opaque.e2e.ts`), one fixture per kind (`image`, `use`, complex text, `marker`, `switch`, animated shape, made-up unknown element): after paste the element is present and string-equal (Q1) · select → box only, no anchors · move and scale → **only** the `transform` attribute of that element differs in the file, everything else string-equal (Q2, Q3), and the box ends under the cursor · element that already had a `transform` → picture after move equals expected (pixel compare), old transform still in effect (Q4) · `<filter>` / `<style>` not selectable on canvas, present in Definitions (Q5) · animated fixture → box stays on the shape (Q6) · picture-level round trip (§8.2) for every fixture · remove an opaque element → gone from file, undo restores it string-equal · "opaque" chip + "select all shown" selects exactly the opaque elements of the fixture; moving that selection changes only their `transform` attributes and keeps their relative positions (measured); remove on that selection is one undo step · "select all in group" selects exactly the direct children.

### 4.17 Filter effects — presets only (`filter.lib.ts`, `filter.html`, `filter.ts`, `filter.lib.test.ts`, `filter.e2e.ts`)

Decided: **a small set of ready effects with sliders, not a general filter editor.** SVG filters are small programs (about 17 building blocks wired into a graph); editing any filter would need a node-graph tool, which is a product of its own. Built last in P7.

**Presets**

| preset      | sliders                                         | written as                                                             |
| ----------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| drop shadow | offset x, offset y, blur, colour, opacity       | `<filter><feDropShadow dx dy stdDeviation flood-color flood-opacity/></filter>` |
| glow        | blur, colour, opacity                           | the same with zero offset                                              |
| blur        | amount                                          | `<filter><feGaussianBlur stdDeviation/></filter>`                      |
| none        | —                                               | `filter` attribute removed                                             |

Defaults and slider ranges come from `config.json` (`filter`). The browser renders filters itself, so the preview is live for free.

**How it works**

- applying a preset creates a `<filter id="…">` in `<defs>` and sets `filter="url(#…)"` on the selected shape — one undo step; moving a slider rewrites only the numbers of that filter
- **recognising**: pure function `recognise(filter description) → { preset, params } | "custom"`. A filter with exactly the structure above gets its sliders back after reload or paste; anything else is **custom**
- **custom filters are never touched** (§4.16): effect stays visible, panel says "custom filter — edit in source", the only offered action is "remove effect" (detaches it from this shape)
- colour goes through the `color` module; `currentColor` allowed

**Failure modes** (error gallery, §4.5)

| id  | what goes wrong                                                                                   | handling                                                                                              |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| L1  | shadow or blur is cut off — a filter draws only inside its own region, by default barely larger than the shape | region (`x`, `y`, `width`, `height`) calculated from the shape's box plus room for offset and blur; recalculated when sliders or the shape change |
| L2  | effect vanishes on a perfectly horizontal or vertical line — default region is a percentage of a box that has zero height | region given in absolute units (`filterUnits="userSpaceOnUse"`), never as percentages                 |
| L3  | changing a slider changes another shape too — both used the same filter                            | if more than one element uses the filter it is copied first; the edit goes to the copy                 |
| L4  | unused `<filter>` elements pile up in `<defs>`                                                     | when the last user of a preset filter is gone, the filter is removed in the same undo step; custom filters are never removed |
| L5  | a custom filter that only looks similar gets rewritten as a preset                                 | `recognise` matches exact structure only; any extra primitive or attribute → custom                    |
| L6  | new filter `id` collides with an existing one                                                      | ids generated unique against the whole document                                                       |

**Tests.** Pure: build → recognise round trip for every preset and random parameters; near-miss fixtures → "custom"; region maths. e2e (pixel sampling): shadow visible at the offset position in the chosen colour · large blur + far offset → pixel at the far edge not transparent (L1) · horizontal line with shadow still shows it (L2) · two shapes sharing a filter, change one → sampled pixels of the other unchanged (L3) · remove effect → filter gone from `<defs>`, undo restores it string-equal (L4) · custom fixture: file string-equal after selecting and moving the shape (L5) · all also against the naive switch.

### Editing

| module      | responsibility                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `bezier`    | **first case study** — anchor points, handles, node types (details in §5)                         |
| `pen`       | drawing a new path point by point: click = corner, drag = curve, close on first anchor, continue an open path (see §4.12) |
| `problems`  | Problems tab: live list of errors and warnings of the current document, red error icon in the tab label, markers in ace gutter (see §4.14) |
| `shapes`    | create/edit primitives: `line`, `polyline`, `polygon`, `rect` (+ `rx/ry`), `circle`, `ellipse`; convert any primitive → `path` |
| `selection` | click, shift-click, marquee, select inside groups, group/ungroup (`<g>`), z-order                 |
| `tree`      | Layers panel: element tree with two-way selection sync, reorder by drag, group / ungroup, rename `id` with reference update, view-only hide / lock (see §4.10) |
| `fileio`    | new document, open file, drag-and-drop, download, copy SVG, copy URL — every way in through `sanitize` (see §4.11) |
| `transform` | move/scale/rotate/flip with bbox handles, `transform` attribute handling, "apply transform" into coordinates |
| `clipboard` | copy/cut/paste/duplicate of selection (single or group) as SVG fragment, also to system clipboard |
| `styleprop` | shared resolver for paint properties: what value is in effect, where it comes from (attribute / inline style / `<style>` rule / inherited / default), one write policy; collects colours used in the document (see §4.8) |
| `color`     | color picker + palette of distinct colors used in current svg (from `styleprop.collectColors`: attributes, inline styles, `<style>` rules, gradient stops; `currentColor` and `none` as named swatches); pick existing or define new |
| `style`     | all plain paint properties of a shape in one module and one page. Stroke: `stroke`, `stroke-width` (presets from `config.json` + custom), `linecap`, `linejoin`, `miterlimit`, `dasharray`, `dashoffset`. Fill: `fill`, `fill-rule`, `fill-opacity`, `opacity`. Uses `color` for picking colours; reads and writes every property through `styleprop`, shows its source in the panel |
| `paint`     | `<defs>` servers: `linearGradient`, `radialGradient`, `pattern` — editor for stops and vectors    |
| `filter`    | preset effects on a shape: drop shadow, glow, blur with sliders; custom filters left untouched (see §4.17) |
| `opaque`    | generic handling of every element without a tool: classify, keep sealed, bounding box only, move / scale through `transform` (see §4.16) |
| `text`      | text tool: create and edit `<text>` on canvas, lines as `<tspan>`, font / size / alignment, simple vs complex text (see §4.15) |

### Path operations

| module      | responsibility                                                                 |
| ----------- | ------------------------------------------------------------------------------ |
| `pathops`   | split, join, close, reverse, trim, extend; user-facing "flatten curve" and "simplify path" (Ramer–Douglas–Peucker + curve refit) — maths from `geometry`, demo and UI here |
| `intersect` | path/path intersections                                                        |
| `boolean`   | union, difference, intersection, exclusion — depends on `geometry` (flatten) + `intersect` |
| `offset`    | parallel path                                                                  |
| `clipmask`  | `clipPath` and `mask` assign/edit/release                                      |

Hardest items (`boolean`, `offset`) go last; decision library vs own implementation taken when we get there.

---

## 5. `bezier` case study (first one to build)

Files: `bezier.html`, `bezier.ts`, `bezier.lib.ts`, `bezier.lib.test.ts`.

### Vocabulary (used in code and UI)

| term            | meaning                                             |
| --------------- | --------------------------------------------------- |
| Anchor Point    | point the curve passes through                      |
| Control Point   | handle endpoint, controls direction and curvature   |
| Incoming Handle | controls curve approaching the anchor               |
| Outgoing Handle | controls curve leaving the anchor                   |
| Handle Line     | visual line anchor → control point                  |

### Model

```ts
// the RULE linking two handles (editor-only knowledge)
type NodeType = "symmetric" | "smooth" | "corner";

type Anchor = {
  x: number;
  y: number;
  in: Point | null; // incoming handle endpoint, null = no handle (straight side)
  out: Point | null; // outgoing handle endpoint
  type: NodeType;
};

type Subpath = { anchors: Anchor[]; closed: boolean };
type BezierPath = Subpath[];
```

- `symmetric` — handles collinear, equal length; moving one mirrors the other
- `smooth` — collinear, lengths independent
- `corner` — no constraint between handles (independent / cusp); the only type possible when a handle is missing

**Two questions, each answered in one place.** How many handles an anchor has is a **fact** about the shape, stored in `in` / `out` (`null` = no handle, straight side). How the two handles are linked is a **rule**, stored in `type`. The "Independent" and "Disconnected" handle modes from the terminology are both `corner` — they differ only in the fact (handles present or not), not in the rule.

A linking rule needs two handles, so:

| handles present | allowed types                   |
| --------------- | ------------------------------- |
| in + out        | `symmetric`, `smooth`, `corner` |
| only one        | `corner`                        |
| none            | `corner`                        |

7 valid states, no contradictory ones (`symmetric` with a missing handle cannot exist). Every pure API function takes a valid state and returns a valid state.

"Disconnected" lives on as **operations on handles**:

| action                          | effect                                                                   | gesture                  |
| ------------------------------- | ------------------------------------------------------------------------ | ------------------------ |
| remove a handle                 | that side becomes straight; type forced to `corner`                       | select handle + `Delete` |
| pull a handle out of the anchor | missing handle created; type stays `corner`                               | `Alt`+drag from anchor   |
| set `symmetric` / `smooth`      | missing handle created first, opposite to the existing one                | keys `1` / `2`           |
| set `corner`                    | handles stay where they are, link removed                                 | key `3`                  |

`bezier` works on the normalised view of `pathdata` (§4.2) and sends edits back through it, so original commands of the path are kept; it never serialises `d` itself.

### Node type: estimated from positions, switched explicitly

SVG has no place to store node type — a curve is only coordinates. So the type is **calculated from the positions of the two handles**, and the user can **switch it explicitly** at any time. Nothing extra is written to the file, nothing extra is kept in history.

**Estimation** (pure function `inferNodeType(anchor, tolerance)`, strictest match wins):

| check (in this order)                                                        | result        |
| ---------------------------------------------------------------------------- | ------------- |
| a handle is missing                                                          | `corner`      |
| handles point in opposite directions (± `angleToleranceDeg`) **and** lengths equal (± `lengthTolerancePct`) | `symmetric`   |
| handles point in opposite directions (± `angleToleranceDeg`)                 | `smooth`      |
| anything else                                                                | `corner`      |

- Tolerances come from `config.json` (`nodeType`), so rounding of saved numbers (`20` vs `20.004`) does not flip the type.
- Estimation runs whenever the model is rebuilt from `d`: opening a link, text edit of that path in ace, undo / redo. While editing on canvas the type sits in the model and is not re-estimated.
- Estimation never changes geometry. Only the first drag of a handle applies the rule exactly (a jump of at most the tolerance).

**Consistency principle — switching a type is a geometry operation.** After a switch the handles are placed so that estimation would return exactly the chosen type. Type and picture never disagree, so re-estimation after undo or reload gives back what the user chose.

| switch to     | what happens to the handles                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `symmetric`   | both put on one line and given the same length. Reference = the handle that is selected / was dragged last; if none, the line is the average direction and the length the average length. Missing handle is created. |
| `smooth`      | both rotated onto one line (same reference rule), each keeps its own length. Missing handle is created.                   |
| `corner`      | nothing moves, the link is just removed                                                                                   |

**How to switch**

| way                                   | details                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| keys `1` `2` `3`                      | symmetric / smooth / corner, applied to all selected anchors                                                     |
| floating toolbar next to the anchor   | appears when anchor(s) selected (`popover-vanilla-floating-toolbar` skill): one icon button per type, current one highlighted, tooltip with name + key |
| properties panel                      | same buttons, plus text "estimated: smooth" / "mixed" for multi-selection                                        |
| double click anchor                   | quick toggle sharp ⇄ curved (no handles ⇄ symmetric)                                                             |
| `Alt`+drag handle                     | moves this handle alone and switches the anchor to `corner` — the gesture itself breaks the line, so the estimated type is `corner` anyway |

**Type is always visible** — anchor shape on the overlay encodes it: ◆ symmetric, ● smooth, ■ corner; properties panel adds the fact, e.g. "corner · 1 handle". A wrong estimate is seen before the first drag, not after.

**Known and accepted limit.** Two situations look identical in the file to a stricter type and will be estimated as that stricter type after undo / reload:

- `corner` chosen while handles still lie on one line → comes back as `smooth`
- `smooth` chosen while lengths happen to be equal → comes back as `symmetric`

Fix is one key press (`3` or `2`), and the anchor shape shows it. If this proves annoying in practice, types can later be carried in history snapshots or stored in a `data-*` attribute without changing anything above.

**Tests**

- pure: for every type — switch to it → serialise → `inferNodeType` → same type, on thousands of random anchors incl. numbers rounded to every precision from 0 to `precision.max`
- pure: thousands of random sequences of API calls starting from a valid state — result is always one of the 7 valid states (never `symmetric` / `smooth` with a missing handle)
- pure: tolerance edges — just inside / just outside angle and length tolerance
- pure: the two accepted-limit cases are asserted as such (documented behaviour, not accident)
- e2e (`bezier.e2e.ts`): each way of switching changes anchor shape and handle positions as in the table; after switch + undo + redo the shape (type) is the same

### Pure API (unit tested)

| function                     | what it does                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------- |
| `fromPathData`               | normalised view of `pathdata` (§4.2) → `BezierPath` model                         |
| `toPathData`                 | model → edits sent back through `pathdata` (original commands kept)               |
| `inferNodeType`              | estimates node type from handle positions, with tolerance                         |
| `moveAnchor`                 | moves anchor together with its handles                                            |
| `moveHandle`                 | moves one handle, the other follows the node type rule                            |
| `setNodeType`                | switches type and places handles so that estimation returns that type             |
| `removeHandle` / `addHandle` | makes a side straight / pulls a handle out; keeps state valid (type → `corner`)   |
| `insertAnchorAt(segment, t)` | adds anchor on a segment without changing the shape (de Casteljau split)          |
| `removeAnchor`               | deletes anchor, neighbours get connected                                          |
| `hitTest`                    | what is under a point: anchor, handle, segment (+ `t`), or nothing                |
| `closeSubpath` / `openSubpath` | connects last anchor to first / breaks the closing segment                      |

### Reference tables stay out of the main view

The vocabulary table and the pure API table are reference material, not something to look at while working. On `bezier.html` (and the same on every other case study page):

- main view = explanation, playground, error gallery — nothing else
- a **"Reference"** button in the page header opens a modal (`popover-vanilla-modal-dialog` skill) with two tabs (`vanilla-tabs` skill): **Vocabulary** (terms table from above) and **API** (function table from above)
- both tables are rendered from data exported by the lib's page script, so the page cannot drift from this plan's lists without a test noticing (`bezier.e2e.ts`: every exported pure function of `bezier.lib.ts` has a row in the API tab)
- in the main editor (`index.html`) the vocabulary is reachable from the shortcuts / help panel, also as a modal — never as a permanent panel

### Interactions

| action                                  | gesture                                               |
| --------------------------------------- | ----------------------------------------------------- |
| move anchor / handle                    | drag                                                  |
| add anchor                              | drag (or double click) on curve between anchors       |
| delete anchor                           | select + `Delete`/`Backspace` (primary); mouse: `Alt`+click anchor; `Ctrl`+click anchor as alias on Windows/Linux only |
| toggle anchor sharp ⇄ curved            | double click anchor (no handles ⇄ `symmetric`)        |
| move one handle alone (switches anchor to `corner`) | `Alt`+drag handle                         |
| pull missing handle out of anchor       | `Alt`+drag from anchor                                |
| remove a handle                         | select handle + `Delete`/`Backspace`                  |
| switch node type                        | keys `1` `2` `3`, floating toolbar, properties panel (see "Node type" above) |
| constrain to 45° steps                  | hold `Shift` while dragging                           |
| nudge selected anchors                  | arrows (`Shift` = ×10)                                |

Notes:

- `Ctrl`+click is **not** the delete gesture on mac: there it is the system right-click (context menu). `Alt`+click (`Option` on mac) works on every platform, same as pen tools in Illustrator / Figma.
- No conflict between the `Alt` gestures: `Alt`+**click** on an **anchor** deletes it, `Alt`+**drag** of a **handle** moves it alone and switches the anchor to `corner`, `Alt`+**drag** starting on an **anchor** pulls a missing handle out of it. Click = pointer released within a few px of where it went down (`pointer.clickTolerancePx` in `config.json`).
- No conflict between the double clicks: on the **curve** it adds an anchor, on an **anchor** it toggles sharp ⇄ curved.
- Sharp → curved creates symmetric handles along the direction of neighbouring anchors; curved → sharp removes both handles.

---

## 6. Keyboard shortcuts (proposal)

`Mod` = `Ctrl` on Windows/Linux, `Cmd` on mac. Active only when focus is on canvas, ace keeps its own bindings — except undo / redo, which are routed to the single `history` from both panes (§4.3).

**One list, two uses (decided).** There is exactly one list of shortcuts in the whole editor — the registry of the `shortcuts` lib. No module adds its own `keydown` listener (checked by a test: `addEventListener("keydown"` appears only in `shortcuts.lib.ts`), and no help table is written by hand. What comes out of the single list:

- **keyboard handling and the Shortcuts tab** always agree — the tab cannot show a shortcut that does not work or miss one that does
- **context highlighting** — each entry carries its `context`, so the tab puts the shortcuts of the active tool on top and says "typing in source — only undo / redo are active" (§6.5)
- **search by key** — press a combination in the tab's filter and the registry answers what it is bound to
- **per-module lists** — each case study page shows the same component filtered to its own entries, in its Reference modal
- **tests that loop over everything** — `shortcuts.e2e.ts` walks the registry: every entry fires in its context, does not fire inside an input, has a row in the tab; a shortcut added later is tested without anyone writing a test for it
- **conflicts found at startup** — the same keys bound twice in overlapping contexts are reported, not discovered by a confused user
- **the same idea is reused for actions**: one-way mark, tooltips and the generic undo test come from one `actions` registry (§4.13)

Every shortcut is written down exactly once, as one entry:

```ts
// in code: what the action is and what it does
shortcuts.register({ id: "undo", description: "Undo last change", scope: "everywhere", run: () => history.undo() });
```

```json
// in config.json: which keys trigger it
"shortcuts": { "undo": ["Mod+Z"] }
```

From that single list the editor does both things:

1. **listens to the keyboard** — key pressed → find the entry with those keys → call its `run`
2. **draws the help panel** — loop over the same entries → print keys + description

So the help panel is not a separate hand-written table that someone must remember to update. Add a shortcut → it appears in the panel by itself. Remap a key in `config.json` → the panel shows the new key. Remove one → it disappears. The panel can never show a shortcut that does not work, or miss one that does. (The table below is the initial content of that list, not a second copy to maintain.)

### 6.1 Symbols

| symbol | key                                                                                          |
| ------ | -------------------------------------------------------------------------------------------- |
| ⌘      | Command on mac. **On Windows / Linux the same shortcut uses ⌃ Ctrl** (this is `Mod` in config) |
| ⌃      | Control                                                                                      |
| ⌥      | Option on mac, Alt on Windows / Linux                                                        |
| ⇧      | Shift                                                                                        |

The UI always shows keys with these symbols, already translated for the platform it runs on (mac: `⌘Z`, Windows / Linux: `⌃Z`); tooltip spells the key names out in words.

### 6.2 Contexts — where a shortcut works

Which shortcut fires depends on where the focus is and which tool is active. Each shortcut belongs to exactly one context:

| context        | when it is active                                                             |
| -------------- | ----------------------------------------------------------------------------- |
| **everywhere** | whole page, also while typing in ace (only undo / redo and opening help)      |
| **canvas**     | focus on the canvas, any tool                                                 |
| **select**     | canvas + select tool                                                          |
| **node**       | canvas + node tool (editing anchors and handles of a path)                    |
| **draw**       | canvas + pen or shape tool                                                    |
| **ace**        | focus in the SVG source editor — ace's own text editing keys, not listed here |

### 6.3 Rules (why shortcuts do not fight the browser or each other)

1. **Focus decides.** Canvas shortcuts fire only when the canvas has focus (clicking it focuses it; focus ring visible). They **never** fire while typing in an `input`, `textarea`, colour field or ace — so `V`, `P`, `1`, `Delete` are safe to type there.
2. **Overriding the browser is explicit.** Some combinations already mean something to the browser (`⌘D` bookmark, `⌘G` find next, `⌘[` `⌘]` back / forward, `⌘0` reset zoom, `⌘`+wheel page zoom). Each such entry is marked `overridesBrowser: true` and only then calls `preventDefault()` — and only in its context, so outside the canvas the browser behaves as usual. Wheel listener is registered as non-passive for this reason.
3. **Never bound** — the browser does not let a page take them: `⌘W`, `⌘T`, `⌘N`, `⌘Q`, `⌘R`, `⌘L`.
4. **Copy / cut / paste are not key handlers.** They are handled on the browser's own `copy` / `cut` / `paste` events. That way they work with the system clipboard without a permission prompt, also from the browser's Edit menu and context menu, and ace keeps its own text copy / paste untouched.
5. **Mouse gestures with modifiers** are listed with the shortcuts, because they depend on the same keys.
6. Validation at startup (§7): no two entries with the same keys in the same or overlapping context; nothing from the "never bound" list.

### 6.4 The shortcuts

"Browser" column: **overrides** = the browser's own meaning of the keys is suppressed while in that context; empty = no conflict.

**Everywhere**

| keys          | action           | context    | browser | explanation                                                                                     |
| ------------- | ---------------- | ---------- | ------- | ----------------------------------------------------------------------------------------------- |
| `⌘Z`          | undo             | everywhere |         | one shared history for canvas and ace (§4.3); a whole drag or a burst of typing is one step       |
| `⇧⌘Z`, `⌘Y`   | redo             | everywhere |         | re-applies the undone step; any new edit clears what could be redone                             |
| `?` (`⇧/`)    | show shortcuts   | canvas     |         | opens the Shortcuts tab (§6.5); in ace `?` is just a character                                   |

**Canvas — any tool**

| keys                  | action                 | context | browser   | explanation                                                                         |
| --------------------- | ---------------------- | ------- | --------- | ----------------------------------------------------------------------------------- |
| `V`                   | select tool            | canvas  |           | pick, move and transform whole objects                                              |
| `A`                   | node tool              | canvas  |           | edit anchors and handles of the selected path                                       |
| `P`                   | pen tool               | canvas  |           | draw a new path point by point                                                      |
| `T`                   | text tool              | canvas  |           | click to place text and type (§4.15); while typing, no canvas shortcut fires — keys go to the text |
| `R` / `E` / `L`       | rectangle / ellipse / line tool | canvas |      | draw a new primitive by dragging                                                    |
| `Esc`                 | step back              | canvas  |           | cancels a drag in progress; else leaves node editing / group; else clears selection |
| `⌘`+wheel             | zoom at cursor         | canvas  | overrides | page zoom is suppressed over the canvas only                                        |
| `Space`+drag          | pan                    | canvas  | overrides | page does not scroll while Space is held on canvas                                  |
| `⌘0`                  | fit drawing to view    | canvas  | overrides | browser "reset zoom" suppressed on canvas                                           |
| `⌘C` / `⌘X` / `⌘V`    | copy / cut / paste     | canvas  |           | via clipboard events (rule 4); selection travels as SVG text, pastes into other apps too |

**Select tool — whole objects**

| keys                  | action                    | context | browser   | explanation                                                              |
| --------------------- | ------------------------- | ------- | --------- | ------------------------------------------------------------------------ |
| click                 | select object             | select  |           | replaces current selection                                               |
| `⇧`+click             | add / remove from selection | select |          | toggles that one object                                                  |
| drag on empty canvas  | marquee select            | select  |           | selects everything the rectangle touches; with `⇧` adds to selection     |
| double click          | go inside                 | select  |           | on a group: enter it (select its children); on a path: switch to node tool |
| `⌘A`                  | select all                | select  | overrides | all objects of the current group level, not the page text                |
| `⌘D`                  | duplicate                 | select  | overrides | copy placed slightly offset, becomes the selection                       |
| `⌘G`                  | group                     | select  | overrides | wraps selection in `<g>`                                                 |
| `⇧⌘G`                 | ungroup                   | select  | overrides | removes the `<g>`, its transform is pushed to the children               |
| `⌘]` / `⌘[`           | bring forward / send backward | select | overrides | moves object one step in drawing order                                  |
| `Delete`, `Backspace` | delete selection          | select  |           |                                                                          |
| arrows                | nudge                     | select  |           | by `nudge.small`; page does not scroll                                   |
| `⇧`+arrows            | big nudge                 | select  |           | by `nudge.big`                                                           |
| `⇧`+drag              | constrain                 | select  |           | move along 45° steps; while scaling keeps proportions                    |

**Node tool — anchors and handles (§5)**

| keys                  | action                     | context | browser   | explanation                                                                     |
| --------------------- | -------------------------- | ------- | --------- | ------------------------------------------------------------------------------- |
| click / `⇧`+click     | select anchor / add to selection | node |         |                                                                                 |
| drag anchor or handle | move it                    | node    |           | handle of a `symmetric` / `smooth` anchor moves its partner by the rule         |
| drag on a segment, or double click it | add anchor   | node    |           | shape stays the same, new anchor appears under the cursor                       |
| `Delete`, `Backspace` | delete anchor / handle     | node    |           | selected anchor is removed; selected handle is removed (side becomes straight)  |
| `⌥`+click anchor      | delete anchor              | node    |           | mouse way of the above (`⌃`+click also works on Windows / Linux only)           |
| double click anchor   | toggle sharp ⇄ curved      | node    |           | no handles ⇄ symmetric handles                                                  |
| `1` / `2` / `3`       | node type symmetric / smooth / corner | node |   | applied to all selected anchors; handles are repositioned to match the type     |
| `⌥`+drag handle       | move one handle alone      | node    |           | breaks the link, anchor becomes `corner`                                        |
| `⌥`+drag from anchor  | pull out a missing handle  | node    |           | for an anchor with a straight side                                              |
| `⇧`+drag              | constrain to 45° steps     | node    |           | angle measured on screen                                                        |
| arrows / `⇧`+arrows   | nudge selected anchors     | node    |           | by `nudge.small` / `nudge.big`                                                  |
| `⌘A`                  | select all anchors of the path | node | overrides |                                                                                |

**Draw tools — pen and shapes**

| keys             | action                | context | browser | explanation                                                   |
| ---------------- | --------------------- | ------- | ------- | ------------------------------------------------------------- |
| click            | add corner anchor     | draw    |         | pen: straight segment to the new point                        |
| click + drag     | add curved anchor     | draw    |         | pen: drag pulls symmetric handles out                         |
| click first anchor | close the path      | draw    |         | pen                                                           |
| `Enter`          | finish path open      | draw    |         | pen: ends drawing without closing                             |
| `Esc`            | cancel                | draw    |         | discards the shape being drawn                                |
| `Backspace`      | remove last anchor    | draw    |         | pen: step back one point while drawing                        |
| `⇧`+drag         | constrain             | draw    |         | square / circle / 45° line; pen: 45° steps                    |
| `⌥`+drag         | draw from centre      | draw    |         | rectangle / ellipse grow around the starting point            |

### 6.5 Shortcuts tab

A separate **"Shortcuts"** tab in the side panel of `index.html` (next to "Properties"; `vanilla-tabs` skill), opened by clicking the tab or pressing `?`. This replaces the earlier "collapsible panel" idea.

- content = the tables above, **rendered from the shortcuts list** (one list, two uses) — sections per context, columns: keys (symbols for current platform), action, explanation; "overrides browser" shown as a small badge
- **the section of the currently active context is highlighted and moved to the top** — switch to node tool and the node shortcuts are first; focus ace and the tab says "typing in source — only undo / redo are active"
- filter field: type an action name or press a key combination to find what it does
- each row has `data-testid` (`shortcut-row-undo`, …)
- each entry carries its `explanation` text in the registry (next to `description`), so the tab needs no separate texts
- every case study page shows the same component, limited to the shortcuts of its module, as a tab of its Reference modal

Tests: `shortcuts.lib.test.ts` (pure) — key string parsing, platform translation (`Mod+Shift+Z` → `⇧⌘Z` on mac, `⌃⇧Z` elsewhere), conflict detection, context matching. `shortcuts.e2e.ts` — for every entry: fires in its context, does **not** fire while focus is in an `input` and in ace (except "everywhere" ones); entries marked "overrides" really suppress the browser default (e.g. no page zoom on `⌘`+wheel over canvas, normal page zoom outside it); copy / paste round-trip through the real clipboard; tab highlights the active context; every registered entry has a row in the tab.

---

## 7. `config.json`

**Principle: every value that is a matter of taste, size, timing or preset lives in `config.json` — no such number or list is hardcoded in a lib.** Changing how the editor feels must never require touching code.

```json
{
  "document": {
    "newSize": { "width": 24, "height": 24 },
    "sizePresets": [16, 24, 32, 48, 512],
    "fitPadding": 0,
    "currentColorPreview": "#1f1f1f"
  },
  "stroke": {
    "widths": [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16],
    "defaultWidth": 1,
    "widthStep": 0.5,
    "dashPresets": ["", "4 2", "1 3", "8 4 2 4"],
    "defaultLinecap": "round",
    "defaultLinejoin": "round"
  },
  "color": {
    "palette": ["#000000", "#ffffff", "currentColor", "none"],
    "defaultFill": "none",
    "defaultStroke": "currentColor"
  },
  "precision": { "max": 3, "stepsPerPx": 10 },
  "nudge": { "small": 1, "big": 10 },
  "pointer": { "clickTolerancePx": 3, "doubleClickMs": 300 },
  "overlay": {
    "anchorSizePx": 8,
    "handleSizePx": 6,
    "hitTolerancePx": 6,
    "colors": { "anchor": "#1a73e8", "handle": "#1a73e8", "selection": "#1a73e8", "guide": "#e8710a", "canvasBorder": "#9aa0a6" }
  },
  "nodeType": { "angleToleranceDeg": 1, "lengthTolerancePct": 1 },
  "snap": { "grid": 0, "angleDeg": 45, "distancePx": 6 },
  "viewport": { "zoomMin": 0.1, "zoomMax": 64, "zoomStep": 1.2, "fitPaddingPx": 24, "minWindowWidthPx": 1024, "gridVisible": false, "frameBorderVisible": true, "showOutsideFrame": false, "background": "checker" },
  "pathops": { "flattenTolerance": 0.25, "simplifyTolerance": 0.5 },
  "filter": {
    "shadow": { "dx": 0.5, "dy": 0.5, "blur": 0.5, "color": "#000000", "opacity": 0.4 },
    "glow": { "blur": 1, "color": "#000000", "opacity": 0.6 },
    "blur": { "amount": 0.5 },
    "max": { "offset": 8, "blur": 8 }
  },
  "text": {
    "fonts": ["Inter", "Arial", "Helvetica", "Georgia", "Times New Roman", "Courier New", "sans-serif", "serif", "monospace"],
    "defaultFont": "sans-serif",
    "sizes": [4, 6, 8, 10, 12, 16, 24],
    "defaultSize": 6,
    "lineHeight": 1.2
  },
  "tree": { "order": "topFirst" },
  "actions": { "confirmOneWay": false },
  "fileio": { "maxFileBytes": 1000000, "defaultFileName": "icon.svg" },
  "history": { "limit": 200, "typingPauseMs": 600 },
  "url": { "param": "svg", "debounceMs": 300, "warnLength": 6000 },
  "editor": { "parseDebounceMs": 300, "theme": "chrome", "fontSize": 13, "wrap": true },
  "shortcuts": {
    "undo": ["Mod+Z"],
    "redo": ["Mod+Shift+Z", "Mod+Y"],
    "nodeSymmetric": ["1"],
    "nodeSmooth": ["2"],
    "nodeCorner": ["3"]
  }
}
```

(`shortcuts` shown shortened — every action from §6 has an entry, so any key can be remapped; the on-screen shortcut list is rendered from it.)

**What belongs in config**

| kind                       | examples                                                                  |
| -------------------------- | ------------------------------------------------------------------------- |
| presets offered to the user | stroke widths, dash patterns, palette, new document size                  |
| defaults for new objects   | fill, stroke, width, linecap, linejoin                                    |
| sizes and tolerances       | handle sizes, hit tolerance, click tolerance, snap distance, node type tolerances, flatten / simplify tolerance |
| limits                     | zoom range, history length, URL warning length, max precision             |
| timings                    | debounces, typing pause, double click                                     |
| look of editor graphics    | overlay colours, grid visibility, ace theme and font size                 |
| key bindings               | every shortcut                                                            |

**What does not belong there**

- logic and rules (how a symmetric handle behaves, edit rules of `pathdata`) — code, covered by tests
- security: sanitiser allowlist and CSP — code only, so that a config edit can never loosen them
- anything derived from other values (e.g. actual precision, §4.7)

**How it is used**

1. **Config first, everything else after (decided).** `config.ts` exports type `Config` and `async loadConfig()`, which downloads `./config.json` with `fetch`. The page script waits for it and only then starts anything:

   ```ts
   // index.ts (same pattern in every [tool].ts)
   const config = await loadConfig(); // nothing is mounted, no listener attached before this line
   start(config);
   ```

   ```ts
   // config.ts
   export async function loadConfig(url = "./config.json"): Promise<Config> {
     const response = await fetch(url, { cache: "no-cache" });
     if (!response.ok) {
       throw new Error(`config: cannot load ${url}: ${response.status}`);
     }
     const raw = await response.json();
     return validateConfig(raw); // pure, also used by node tests
   }
   ```

   - plain `fetch` works the same on the local `server.ts` and on GitHub Pages, whatever content type is sent
   - while waiting the page shows its static skeleton (layout is plain html / css), so there is no flash of a half-working editor; until `start` runs no shortcut and no pointer handler exists
   - download fails or the file is not valid JSON → the editor does not start, a blocking message says why (`alert-webcomponent`)
   - `cache: "no-cache"` — an edited `config.json` is picked up on the next reload, not hidden by the browser cache
   - node tests do not fetch: they read the file with `node:fs` and call `validateConfig` directly

   `validateConfig` **validates** it (types, ranges, known keys, valid key-binding syntax, duplicate shortcuts) and merges over built-in defaults. Missing key → default; wrong value → clear error on the page naming the key (`alert-webcomponent`), not a silent fallback.
2. Loaded once in the page script (`index.ts`, `[tool].ts`). **Libs never import `config.json` themselves** — they receive the values they need as `options` argument of their functions / `mount()`. Pure core stays pure, tests pass whatever values they want (e.g. tolerance edges).
3. Each case study page shows the config values it uses in a small "Config" tab of its Reference modal, and its playground lets them be overridden live (sliders), so the effect of a value can be seen before it is written into `config.json`.

Tests: `config.test.ts` (node) — shipped `config.json` passes validation; each kind of broken config gives its specific error; defaults fill missing keys. Rule check in the same test: no `*.lib.ts` contains an import of `config.json`.

Stroke UI shows presets as buttons plus free numeric input and `+` / `−` stepping (`stroke.widthStep`).

---

## 8. Testing strategy

1. **Unit (`node --test`)** — every `*.lib.ts` pure core; not applicable to browser-only libs `document` and `sanitize` (e2e only, see §1.3). Heavy on `pathdata` (round-trip of real-world icons, every command, relative forms, implicit repeats) and `bezier` (constraints per node type, split keeps shape within epsilon).
2. **Fixtures** — `fixtures/*.svg` real icons (start with the pencil icon from the prompt). "Loading a file and saving it again must not change it" is checked at two levels, each where it can actually be measured:
   - **Text level — node (`node --test`).** For every fixture and every `d` in it: `parse → serialise` with no edit gives back the **identical string** (§4.2). Node cannot draw an SVG, so here "unchanged" means unchanged characters — which is the stronger claim anyway.
   - **Picture level — browser (Playwright, `roundtrip.e2e.ts`).** For every fixture: page A shows the original file, page B shows the same file after it went through the whole editor path (URL → `sanitize` → live tree → serialise) with no edit. Both are screenshotted **in the same test run, same browser, same size**, and compared pixel by pixel — expected difference: zero. No stored baseline images, so nothing to regenerate and no mac-versus-CI rendering differences.
   - Same picture-level comparison is reused for edits that must not change the look: insert anchor on a segment, convert shape → path, `S` → `C` expansion, apply transform into coordinates (small tolerance for anti-aliasing where geometry is recalculated).
3. **Case-study pages** — manual playground, each page exposes state under `data-testid` for e2e.
4. **E2E (Playwright)** — per case-study page first, then main editor flows: paste svg → drag anchor → undo → reload from URL gives same svg. Details in §8.1.
5. **CI** — order `type` → `build` → `test` (unit, then e2e); all of them gate the deploy. No prettier in CI.

### 8.1 E2E setup (Playwright)

One setup for both local and GitHub Actions; the only difference is driven by the `CI` env var (set automatically by GitHub Actions).

| concern        | local (`xx e2e`)                           | GitHub Actions                                   |
| -------------- | ------------------------------------------ | ------------------------------------------------ |
| mode           | **always headed**                          | headless (runner has no display)                 |
| server         | reuse running `xx dev` or start `server.ts` | started by Playwright `webServer`                |
| retries        | 0                                          | 2                                                |
| `test.only`    | allowed                                    | forbidden (`forbidOnly`)                         |
| workers        | default                                    | 1                                                |
| artifacts      | html report opened on failure              | `playwright-report/` + traces uploaded on failure |

`playwright.config.ts` essentials:

```ts
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.e2e.ts",
  testIgnore: ["node_modules/**", "__linked/**"],
  forbidOnly: ci,
  retries: ci ? 2 : 0,
  workers: ci ? 1 : undefined,
  use: {
    baseURL: `http://localhost:${port}`,
    headless: ci, // locally always headed
    testIdAttribute: "data-testid",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "node server.ts", url: `http://localhost:${port}`, reuseExistingServer: !ci },
});
```

Rules:

1. Files named `[tool].e2e.ts`, next to the page they test (`bezier.e2e.ts` beside `bezier.html`). Suffix differs from `*.test.ts`, so `node --test` never picks them up.
2. Elements found only with `page.getByTestId(...)`.
3. No headed/headless flags in commands or test files — mode comes only from config, so the same command works locally and in CI.
4. Chromium only to start; more browsers = more entries in `projects`, no test changes.
5. `.gitignore`: `playwright-report/`, `test-results/`.
6. **Top comment of every e2e file** says what it covers and how to run just that file:

```ts
/**
 * E2E for bezier.html case study: moving anchors, adding and removing points, node types.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true):
 *   ./node_modules/.bin/playwright test bezier.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test bezier.e2e.ts -g "adds anchor"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test bezier.e2e.ts --debug
 */
```

---

## 9. Phases

### How the work proceeds (decided)

**Testing is not a phase — it happens while the code is written.** There is no "build everything, test at the end".

For every module, in this order, and the next module is not started before the last step is green:

1. **Design the lib** — `[tool].lib.ts`: interface first, list of failure modes first (§4.5).
2. **Write tests together with the code**, not after: unit tests (`[tool].lib.test.ts`) for the pure core, e2e (`[tool].e2e.ts`) for everything that needs a browser, against the case study page `[tool].html`.
3. **Run them for real, as many times as it takes.** `/bin/bash dev.sh` and `/bin/bash transpilation.sh` stay running in two terminal tabs the whole time; tests are executed against that live setup after every change until they pass — a test that was written but never run counts as not written.
4. **Only a lib whose tests pass is allowed into `index.ts`.** Assembling the editor in `index.ts` starts when the libs it needs are proven on their own pages, and continues lib by lib — `index.ts` never becomes the place where a lib is tried out for the first time.

**Definition of done for a module:** lib + unit tests + case study page + demo + e2e file, all passing locally and in the pipeline. Not "finished, tests later".

Every case study's e2e starts from the same smoke checks: page loads · no console errors · no failed network request · header link back to dashboard works · the main interaction of the module works.

### State of the work (2026-12-30)

**All phases P1 to P10 are built and green: 518 unit tests (`node --test`) and 390 browser tests (Playwright, also run against the assembled `_site/`).** Server port is 4435. The GitHub workflow has still never run: nothing was pushed. What is not built is named in the line of each module below.

Deviations from this plan made while building, to be confirmed or corrected:

| planned | built | why |
| --- | --- | --- |
| demo animations as SVG animations in a modal on every case study | a "play" button on the card / page which replays a real drag through the real code, picture and text changing together, in naive and fixed mode | it shows the actual behaviour instead of a drawn imitation, and the same replay is what the tests assert; the modal can wrap it later |
| vocabulary and API of `bezier` in a "Reference" modal with tabs | a collapsed `<details>` block "Reference: gestures and the seven valid states" | the modal and tabs skills are not brought in yet; content is the same and out of the main view |
| floating toolbar next to the anchor for node types | buttons (above the canvas on `bezier.html`, in Properties in the editor) + keys `1` `2` `3` | floating toolbar skill not brought in yet |
| source text follows a drag live | the text and history follow when the gesture ends | every write to the text would be a step of history; the canvas itself is live |
| a shortcut calls `preventDefault()` only when marked `overridesBrowser` (§6.3 rule 2) | every shortcut which ran suppresses the browser default and is not passed on; `overridesBrowser` is the mark shown in the tab | arrows must not scroll, `Backspace` must not navigate, and the source editor must not handle the same key again. A key which is not a shortcut in the current context is left alone completely |
| arrows nudge in contexts `select` and `node` | `nudge…` entries are in context `canvas`, the action looks at the tool | an entry has exactly one context |
| `Esc` in `draw` as a separate entry | one `stepBack` in `canvas`, which also cancels a shape being drawn | the same keys in `canvas` and `draw` would be a conflict by the registry's own rule |
| tooltip spells the keys in words | words are in `aria-label` of each key | tooltips skill not brought in yet |
| shortcuts of a module in its Reference modal | not yet | no Reference modal yet |
| double click through the browser `dblclick` event | recognised inside `mountBezier` from two clicks (`pointer.doubleClickMs`) | marks are redrawn between the clicks and the pointer is captured, so the browser reports no `click` / `dblclick` at all |
| blocking message through `alert-webcomponent` | plain `.fatal` box in `common.ts` | skill not brought in yet; planned with the editor layout (P3) |
| tooltips through `popover-vanilla-tooltip` | on buttons of registered actions (toolbar); other controls have none yet | arrives with each control as it becomes an action |
| new segments written without separator | a new segment gets a space before it when the path separates its segments with spaces | readability of the result (`L5 5 Z`, not `L5 5Z`) |
| insert an anchor on an arc, hit test of arc segments | not supported: arcs stay arcs and are left alone | stated as a limit of this version in `bezier.lib.ts` |
| paste of a whole svg on the canvas replaces the document after a confirm | it replaces at once and the toast offers Undo | same rule as one-way actions (§4.13 rule 3): undo is the safety net, the step is in history |
| download: file name editable | name is derived (root `id`, then `<title>`, then `fileio.defaultFileName`), not editable yet | no place for it in the toolbar yet; a field arrives with the Properties of the document |
| file dropped over the limit: message through `alert-webcomponent` | toast (`popover-vanilla-toast`), like every other message of `fileio` | one kind of message for one module |
| comments of a pasted svg kept | removed by the sanitiser (DOMPurify drops every comment and does not list it); found by a whole-editor flow test, now counted and reported in Problems with the words of the first one | keeping them means changing a security setting of the sanitiser: left for a decision. A licence note in a comment is lost on the way in |
| `xx dev` starting server and watcher | `xx dev` = server, `xx transpile` = watcher, two terminal tabs | as decided when `dev.sh` and `transpilation.sh` were created |

### Order of work — vertical slices (decided)

Not "all foundations first, features later". Each phase is a **slice that ends in something you can open and try**, and a lib is built when its first user needs it — so no interface is designed before anything uses it, and there is never a long stretch with nothing to look at. Inside a phase the modules are listed in build order.

| phase | modules, in build order                                                                                                           | what you can try at the end                                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| P1    | tooling and pipeline                                                                                                              | an empty dashboard, deployed to GitHub Pages by a green pipeline                                  |
| P2    | `geometry` (only what is needed) → `coords` → `overlay` → `pathdata` → `bezier`                                                    | `bezier.html` fully usable on its own: edit anchors and handles of a path, also inside transformed groups |
| P3    | `sanitize` → `document` → `viewport` → `problems`; `index.html` layout with ace                                                    | main editor: paste an SVG → drawn safely on the canvas with its frame; text edits are morphed in; errors show in Problems |
| P4    | `history` → `urlstate` → `shortcuts` → `actions` registry → `fileio`                                                               | undo / redo from both panes; the link restores the document; Shortcuts tab; open, download, copy  |
| P5    | `bezier` wired into `index.ts` → `selection` → `tree`                                                                              | edit any path of a pasted icon in the real editor; select through canvas or Layers                |
| P6    | `pen` → `shapes` → `transform` → `opaque` → `clipboard`                                                                            | draw new paths and shapes, move / scale / rotate, copy and paste; elements without a tool handled as sealed boxes |
| P7    | `styleprop` → `color` → `style` → `paint` → `text` → `filter`                                                                      | full control of fill, stroke, gradients; text tool; shadow / glow / blur effects                 |
| P8    | `pathops` → `intersect` → `clipmask`                                                                                               | split, join, reverse, simplify, flatten; clip paths and masks                                    |
| P9    | `boolean` → `offset`                                                                                                              | union, difference, intersection, exclusion; parallel paths                                       |
| P10   | whole-editor flows, README                                                                                                        | the finished editor, with tests that walk through it end to end                                  |

- [x] **P1 tooling and pipeline** (pipeline itself not yet run on GitHub: nothing was pushed)
  - [x] `.nvmrc` + `.tool-versions` (node 26.15.1, pnpm 10.33.0)
  - [x] `typescript`, `tsconfig.json`, `tsconfig.build.json`, `package.json` `"type": "module"`
  - [x] `server.ts`, `dev.sh`, `transpilation.sh`
  - [x] `.gitignore` (`*.js`, `!gitignore.js`)
  - [x] `xx` commands (`xx` skill), prettier (`prettier` skill, local only)
  - [x] `config.ts` (`loadConfig` with `fetch`, validation) + first `config.json`
  - [x] Playwright: `@playwright/test`, `playwright.config.ts`, `xx e2e`, one trivial test
  - [x] importmap + `thirdparty.json` for npm packages, **smoke test of the whole setup** (`.ts` importing `.ts`, a package through importmap, `LZString` classic script, config, CSP hash, same lib in `node --test`)
  - [x] `common.css` (Inter), `common.ts` (shared header), `casestudies.ts` registry + `dashboard.html` (§3.1)
  - [x] `.deployignore`, `site.sh`, `xx site` / `xx site:list`
  - [x] workflow `pages.yml` (type → build → test → deploy) + `github-actions-fix`
- [x] **P2 bezier standalone** — each with its case study page, error gallery and tests before the next one starts
  - [x] `geometry` (minimal)
  - [x] `coords` (§4.4)
  - [x] `overlay` (§4.6)
  - [x] `pathdata` (§4.2)
  - [x] `bezier` (§5)
- [x] **P3 document on screen**
  - [x] `sanitize` (§4.1) — 11 attack fixtures blocked, 9 harmless kinds kept. One setting to know about: DOMPurify `SANITIZE_DOM` is **off**. It removes ids which are also names of document properties (`blur`, `all`, `target`…) and so breaks references like `filter="url(#blur)"`. Safe here because the artwork lives in a shadow root, where ids are not exposed on `window` / `document`. Fixtures are in `sanitize.fixtures.ts`, not in `fixtures/attacks/*.svg`
  - [x] `document` (§1 "Sync")
  - [x] `viewport` (§4.9) — built as three nested svg: host (zoom / pan), an editor-owned frame element carrying the frame box, the user root inside it. Browsers ignore css width / height on a nested svg, so the plan of sizing the root from a style sheet does not work. Frame order is: absolute `width` + `height` first (the box a browser allocates), then `viewBox`, then content. Grid, snapping and remembering view settings in `localStorage` are not built yet
  - [x] `problems` (§4.14)
  - [x] `index.html` three-column layout with ace (`ace-editor-web-component` skill): source pane, canvas with document + viewport + frame border, side panel tabs (`vanilla-tabs` skill) with Properties (Document / View groups), Shortcuts (placeholder) and Problems. Ace is loaded from `node_modules/ace-builds` through the `<ace-editor>` web component (`ace-web-component.js`, committed as downloaded); its worker is off, so the CSP needs no change. Layers pane is a placeholder until `tree` (P5). Splitters between panes are not built yet
- [x] **P4 state and files**
  - [x] `history` (§4.3) — wired into the editor: one undo / redo for both panes, the undo and redo commands of ace are replaced by it, toolbar buttons. Selection is not part of a snapshot yet (there is no selection yet)
  - [x] `urlstate` — wired into the editor: document compressed in `?svg=`, link length in the toolbar, warning in Problems past `url.warnLength`
  - [x] `shortcuts` (§6) — catalog of every shortcut in `shortcuts.lib.ts`, keys of all of them in `config.json`, one capture-phase `keydown` listener, Shortcuts tab drawn from the registry. `index.ts` registers undo, redo, show shortcuts, fit view (the rest arrives with its tool: the tab lists only what is registered), `bezier.ts` registers node types, delete and nudge. Wrong bindings are reported in Problems. A unit test fails when a `keydown` listener appears outside of the lib
  - [x] `actions` registry with one-way flag (§4.13) — `actions.lib.ts` (lib-only, shown on `shortcuts.html`): a button is made from a registered action (label, tooltip with the keys of its shortcut, disabled state); a one-way action gets the mark, the words about what is lost and a toast with Undo after it ran. Toolbar of the editor is built from it. No one-way action exists in the editor yet (first ones come in P6), so the generic "run, undo, identical text" test is written with the first of them. `actions.confirmOneWay` asks through the browser's own confirm for now, popconfirm comes with the first one-way button. Tooltips (`popover-vanilla-tooltip`) and toasts (`popover-vanilla-toast`) are in; the `interestfor` polyfill is served from `node_modules`, not from a CDN, because the CSP allows own scripts only
  - [x] `fileio` (§4.11) — new document (dialog with presets, popconfirm when a drawing would be replaced), open file, drop anywhere on the page, paste of a whole svg outside of text fields, download, copy SVG, copy link; "File" group in the toolbar of the editor. Every way in is one step of history (`origin: "import"`); only the document the page starts with resets it. Found while testing undo here and fixed in `document.lib.ts`: a morph re-adds a removed attribute at the end, so undo gave the same picture but not the identical text; attribute order of the text is now restored after every morph
- [x] **P5 path editing in the editor**
  - [x] `bezier` wired into `index.ts` — tools `select` / `node` in the toolbar (`V` / `A`); with the node tool a click on a path edits it (the only path of a document is taken at once), anchors and handles work as on `bezier.html`; a gesture is one step of history and the text follows when it ends; marks follow text edits and undo; node type by keys `1` `2` `3` and by buttons in Properties ("Path: saved in the SVG"), delete, select all, arrows, `Esc` steps back (selection → path → tool). Which path is edited is decided in `index.ts` only until `selection` exists. After undo the node types are estimated again (explicit types are not in a snapshot)
  - [x] `selection` — works on one level at a time (root, or a group entered by double click): click, `⇧` + click, marquee over whole objects of the level, outline following the transform of the object, group, ungroup (transform and inherited paint are written onto the children; a group with opacity / filter / clip / mask is refused with the reason), bring forward / send backward (the rest of the file stays in place), delete, select all, `Esc`. Case study `selection.html` with gallery L1–L7. In the editor: "Selection" group in Properties, keys from §6.4, double click on a path opens the node tool for it. **Ungroup is the first one-way action**: mark, tooltip, toast with Undo, and the generic test (run → undo gives the identical text → redo) now loops over every one-way button and fails for one without a fixture. Not built here: moving by drag and arrows (`transform`, P6), duplicate (`clipboard`, P6), selection as part of a history snapshot. The gallery has no naive mode to switch to: the measured tests state the correct behaviour only
  - [x] `tree` (§4.10) — Layers panel under Source: rows rebuilt from the live tree (top row = drawn on top, `tree.order`), groups expand / collapse, labels (`id`, else tag + hint), Definitions listed apart, selection both ways with the canvas (a row inside of a group makes that group the level of the canvas), `⇧` / `⌘` click, "all" on a group row, hover marks the element on the canvas, reorder and move into a group by dragging a row, rename of an `id` with every `url(#id)` / `href` / `<style>` selector following in the same step, hide and lock which never touch the element (hide is a rule of an editor style sheet in the shadow root, addressed by position). Case study `tree.html`, gallery T1–T6. Not built yet: context menu on a row (group / ungroup / delete are in Properties), kind chips (`opaque`, P6), swatch of fill / stroke (`styleprop`, P7), marking the element's range in the source, arrows moving through rows, icons (rows use words; icons are chosen with the `stopsopa_icons` skill)
- [x] **P6 create and arrange**
  - [x] `pen` (§4.12) — state machine `penReduce` (click, drag, `⌥`, close on the first anchor, Enter, Backspace, Esc) tested with fixed and random sequences; controller draws the growing path into the drawing itself (so its real paint and transforms are seen) and anchors, handles and the rubber band into an overlay layer of its own (`pen`); coordinates of the root or of the entered group; one finished path = one step, paint from `config.json`. Case study `pen.html`, gallery N1–N5 measured with the real mouse. In the editor: tool `pen` (`P`), Enter / Backspace / Esc, `⌘Z` while drawing takes one anchor back, leaving the tool keeps the path, the finished path becomes the selection. Not built: continuing an existing open path from its end
  - [x] `shapes` — rect / ellipse / line drawn by a drag (any direction, `⇧` square / circle / 45° line, `⌥` from the centre, `Esc`), nothing created by a click; geometry of the one selected shape as fields in Properties (`rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`) with validation; **shape → path** as the second one-way action: outline written as the specification defines it, with true arcs, in the same place of the tree, keeping id / class / paint / transform; sizes in `%` or other units are refused with the reason. Case study `shapes.html`, gallery H1–H6. Not built: dragging the corners of a shape on the canvas (comes with `transform`), drawing of polyline / polygon (the pen does it as a path)
  - [x] `transform` — everything is done from the outside, through the `transform` attribute only: move by dragging an object (an unselected one is selected by the drag, `⇧` keeps to one axis) and by arrows (`nudge.small` / `nudge.big`), scale by eight handles (opposite side fixed, `⇧` proportional, `⌥` around the centre, dragging through the fixed side mirrors), rotate by the round handle (`⇧` in 15° steps), flip, `Esc` gives a drag back. A change is seen in screen pixels and converted into the coordinates of each object's parent, written in front of the existing transform as the shortest readable text (`translate`, `scale`, `rotate(a cx cy)`, else `matrix`); moves are merged, a move back removes the attribute. Several objects transform as one box. **Apply transform into coordinates** is the third one-way action: path (without arcs), line, polyline, polygon; own stroke width is rescaled; arcs, uneven stretch of a stroke and other shapes are refused with the reason. Handles stand outside of the box, so they do not cover a small object. Case study `transform.html`, gallery X1–X6 measured by where the browser paints. Not built: snapping to grid / guides, a pivot which can be moved, numeric fields for position / size / angle
  - [x] `opaque` (§4.16) — `classify(tag, tools)`: known / opaque / definition, opaque being the default for anything drawn without a tool; `allows(class, action)` is what every tool asks before writing. Most of the behaviour needed nothing new: selection, the transform box, reorder, group and delete already work from the outside for any element. Added: dashed outline and a note in Properties for a sealed element, "opaque" badge and chips `all · shapes · text · opaque` with "select all shown" in Layers, animations (SMIL and CSS) paused on the canvas as a view setting, an element with nothing to draw is not caught by the marquee. Case study `opaque.html`, gallery Q1–Q6 with image, use, complex text, switch and an animated shape. Differences from §4.16: a made-up element does not pass the sanitiser (DOMPurify keeps only known svg elements), so it is removed and reported, not kept as a box; `text` is listed under the chip "text" and stays sealed until the text tool exists (P7); there is no pixel-level round trip test here (text level is tested, string-equal)
  - [x] `clipboard` — copy / cut / paste on the browser's own clipboard events (text fields and the source editor keep theirs), duplicate (`⌘D`). What travels is a complete svg document marked as a fragment of this editor: the selected elements plus the definitions they point to, followed through chains of references. Paste adds it to the level the selection works on, a little aside (`nudge.big`, through the transform), selected, as one step; ids which clash get new names and references inside of the pasted piece follow; a definition which is already in the drawing character for character is not brought twice; a loose piece of svg without a root is accepted too; everything pasted goes through the sanitiser. A whole svg document from elsewhere is not a fragment: it replaces the drawing through `fileio`. Case study `clipboard.html`, gallery C1–C6, through the real clipboard
- [x] **P7 paint, text and effects**
  - [x] `styleprop` (§4.8) — `resolveProp` (what is in effect from `getComputedStyle`, the text as written, and the source: inline style, `<style>` rule with how many shapes share it, attribute, the ancestor it is inherited from, default), `writeProp` (this shape only, attribute or inline style by the policy table, read back afterwards: an `!important` rule gives a warning), `resetProp`, `collectColors` (attributes, inline styles, rules, gradient stops; one entry per colour in the notation first seen; `none`, `currentColor` and paint servers as kinds of their own), `normalizeColor` through a canvas (the style of an element keeps `red` as written, so it cannot be used to compare). Case study `styleprop.html`, gallery S1–S6, with a naive (attribute only) mode the same checks fail in. The oracle is the computed style of the shape, not a sampled pixel. Not wired into the editor yet: `color` and `style` use it
  - [x] `color` — picker: `none` and `currentColor` as choices of their own, then the colours of the drawing (one swatch per colour however written, most used first, picked in the notation of the file), then presets of `color.palette` not used yet, then any colour through the browser's colour dialog or typed as css. The dialog is dimmed for what it cannot show (gradient, `currentColor`, a transparent colour) and writes only what is chosen in it; text which is not a colour is refused. Case study `color.html`, gallery K1–K5
  - [x] `style` (stroke + fill) — panel for the selected shapes: fill, fill-rule, stroke, stroke-width (presets `stroke.widths`, free value, steps of `stroke.widthStep`), linecap, linejoin, dashes (`stroke.dashPresets`), opacity. Every row names the source of its value and offers reset for what the shape declares itself; several shapes with different values are marked mixed; values out of range are refused; a solid line removes the dashes (or says `none` under a parent with dashes); elements without a tool get no paint controls. Case study `style.html`, gallery Y1–Y6. In the editor: "Paint" group in Properties; `currentColor` is previewed on the canvas with `document.currentColorPreview`. Not built: fill-opacity / stroke-opacity / miterlimit / dashoffset controls, a free text for dashes
  - [x] `paint` — gradients as the fill of the one selected shape: plain colour ⇄ linear ⇄ radial (a new gradient is made from the colour the shape has, in the notation of the file, to white; it gets a free id), stops (a click on the strip adds one coloured as the gradient is there; offset and colour edited; a stop cannot pass its neighbours; two stops are the least), direction as numbers in the units the gradient declares, a shared gradient is announced with "make a copy for this shape", borrowed stops (`href`) become its own before they are edited, a gradient nobody uses is removed together with a `<defs>` it leaves empty. Case study `paint.html`, gallery G1–G6. In the editor: "Fill as a gradient" in the Paint group. Not built: gradient on the stroke, dragging the direction on the canvas, a colour dialog per stop, editing of `<pattern>` (kept and selectable as a paint, edited in the source)
  - [x] `text` (§4.15) — text tool (`T`): a click starts a text at that point, a click on a simple text opens its characters; typing happens in a box attached under the text as it is really drawn, the real text follows every keystroke (after a composition has ended); Enter = new line (`<tspan x dy>` with `text.lineHeight`), `⌘Enter` or a click outside keeps, `Esc` gives the text back as it was, text left empty is removed; one session = one step. Characters are always set as text; spaces xml would drop get `xml:space="preserve"`. `classifyText`: text with letters placed one by one, `rotate`, `textPath` or styled pieces is complex: not opened, a sealed box, with **simplify text** as the fourth one-way action. Font panel: family (`text.fonts`, an unknown font of a pasted text stays offered), size, bold, italic, alignment which recalculates `x` so that the text stays put, and the note that the font is not embedded. The two keys which end typing are a context of their own in the shortcuts registry (`text`), so no module binds keys itself. Case study `text.html`, gallery X1–X9. In the editor also: double click on a simple text with the select tool opens it; the view stays fitted when the canvas changes its size (the toolbar now wraps instead of squeezing labels). Not built: letter spacing, dragging changing `x` / `y` (a move goes through `transform` like for any object), a naive mode on the page
  - [x] `filter` (§4.17) — presets drop shadow, glow and blur with sliders (ranges `filter.max`, starting values `filter.shadow` / `glow` / `blur`) and a colour for the one selected object, also a sealed one (an effect is set from the outside). Written as the simplest filter doing it, with a region in absolute units calculated from the box of the shape, its stroke, the blur and the offset; `recognise` gives the sliders back for exactly such a filter and calls everything else custom: announced, never changed, only taken off. A change of a filter used by several shapes goes to a copy; the filter of the last user is removed with an emptied `<defs>`; a new one gets a free id, named after its kind. Case study `filter.html`, gallery L1–L6, measured on **pixels**: the text of the drawing is drawn by the browser into a canvas as an image and single pixels are read. Found there: a region in absolute units belongs to one place, so a preset filter shared by shapes at different places cuts one of them off (a copy made with duplicate is fine: its transform moves the region along). Not built: recalculating the region when the shape itself changes later (it is recalculated on every change of the effect), a naive mode on the page
- [x] **P8 path operations**
  - [x] `pathops` — reverse (handles of a curve change places, the sweep of an arc is flipped), break apart and combine, open / close (the closing line stays as a line), join of ends lying on each other, flatten (each curve and arc is cut until it is nowhere further from its pieces than `pathops.flattenTolerance`) and simplify (Ramer–Douglas–Peucker within `pathops.simplifyTolerance`; an open path keeps its ends, a closed one stays closed). All work on path data as text and write absolute commands. Case study `pathops.html`, gallery P1–P6, measured on the path elements of the browser (lengths, points along the path, inside / outside of the fill). In the editor: buttons in the Selection group for selected paths; **flatten** and **simplify** are the fifth and sixth one-way actions; break apart keeps the paint on every piece and gives new ids; combine needs the same group and the same transform. Not built: trim, extend, refitting curves after simplify (the result is straight pieces), split at a chosen anchor
  - [x] `intersect` — crossings of two paths and of a path with itself: curves and arcs are followed by straight pieces four times closer than the tolerance asked for, straight pieces are intersected exactly; touching ends count, pieces lying on each other give the two ends of the shared stretch, the closing side of a closed path is a side, near points are one point. Case study `intersect.html`, gallery I1–I5: every crossing found is checked to lie on the stroke of both path elements. It is the base of `boolean`; the editor does not use it directly yet
  - [x] `clipmask` — assign: the topmost of the selected objects moves into a `<clipPath>` / `<mask>` in `<defs>` and the others point to it (one other: itself; several: a group made for them); the transform of the clipped object is taken out of the clip so that it cuts where it stood; a second clip on an object is refused. Release (the seventh one-way action): the shape comes back above the object where it was cutting; a clip others still use stays and a copy comes back; an unused one is removed with an emptied `<defs>`, and a group made only to carry the clip is dissolved. Case study `clipmask.html`, gallery M1–M6, measured by what is hit at points of the drawing. Not built: changing the shape of a clip in place (release, change, assign). White space around an element taken out and put back is not restored: release after assign gives the same elements in the same order, not the identical text (undo does)
- [x] **P9 boolean geometry** — **decision taken: a library does the clipping.** `polygon-clipping` (MIT, Martinez-Rueda with robust arithmetic) with its two small dependencies `splaytree` and `robust-predicates`, loaded through the importmap like `dompurify` (the CSP hash of every page changed with the importmap). Writing polygon clipping which survives shared edges, touching corners and slivers is a field of its own; the code of this project around it is what is specific to svg
  - [x] `boolean` — union, intersection, difference (the bottom shape without the others), exclusion. Each shape is turned into the region it really fills: curves followed within a tolerance (the size things have on screen), subpaths combined by the fill rule and the direction they are drawn in, its transform applied. The result replaces the bottom shape (its id and paint) as a path without a transform; an operation which would leave nothing is refused. The four operations are one-way actions eight to eleven. Case study `boolean.html`, gallery B1–B6: for a grid of points the browser is asked whether each is inside of the two originals and of the result, and the result has to answer what the operation says (16 combinations of shapes and operations, no point wrong)
  - [x] `offset` — a new path parallel to the selected shape, grown or shrunk by a distance, or the outline of a stroke of a width. Built from the same library: a band (a capsule around every edge) along the outline, united with the shape or cut out of it, so there are no loops to remove, narrow parts vanish and parts which meet merge; corners towards the side the outline moves to are round. The original stays, so these are ordinary steps. The library fails on points which are almost the same: band coordinates are put on a grid much finer than the tolerance, with a retry. Case study `offset.html`, gallery O1–O5: points along the result are checked to be at the distance by asking the browser whether they are inside of a stroke of the original a little narrower and a little wider than twice the distance. Not built: mitre and bevel corners, curves in the result (it is straight pieces)
- [x] **P10 whole-editor flows** (`flows.e2e.ts`, `README.md`: built) — only the tests that cannot exist earlier: flows through the assembled editor (paste → edit → undo → reload from URL; import / export round trips; shortcuts across panels); README. All other testing has already happened, module by module (see "How the work proceeds" above). There is no separate "polish" phase: demo animations and tests are part of "done" for each module

---

## 10. Decisions and what is left open

Nothing blocks the start of work. Decided on 2026-12-30:

| topic                 | decision                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| ace editor source     | from `node_modules` (package `ace-builds`, ready classic scripts), listed in `thirdparty.json` like the other packages — works offline, `script-src 'self'` stays enough; wiring per `ace-editor-web-component` skill |
| filters               | preset effects only — `filter` case study (§4.17); custom filters stay untouched                                                                      |
| text to outlines      | **not planned.** Deferred until there is a real need; it would require a font-parsing library and font files shipped with the editor                  |
| boolean / offset      | library or own implementation is decided **in P9**, when the need is concrete — not before                                                            |
| elements without tool | opaque: kept sealed, move / scale / remove only (§4.16); animations paused on canvas while editing; program-specific attributes dropped and reported  |
| error icon (Problems tab) | `bxs:error`, saved as `svg/bxs-error.svg` (§4.14)                                                                                                 |

Nothing is left open.