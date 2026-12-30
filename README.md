# SVG editor

An editor for simple SVG icons which runs entirely in the browser: static html pages, native ES modules, no
bundler, no server side. Source of the SVG on the left (ace), the drawing on the right, both always the same
document. The document is kept in the link (`?svg=…`, compressed), so a link is a backup and a way to share.

The plan the project is built by, with every decision and every deviation from it, is [PLAN.md](PLAN.md).

## Run it

Node and pnpm versions are pinned in `.tool-versions` / `.nvmrc`.

```sh
pnpm install

# each in its own terminal tab, both keep running and restart themselves
/bin/bash transpilation.sh     # typescript in watch mode: *.ts -> *.js next to the sources
/bin/bash dev.sh               # static server on http://localhost:4435
```

- editor: http://localhost:4435/
- dashboard of all modules: http://localhost:4435/dashboard.html

Other commands are in the `xx` menu (`xx.ts`): `type`, `build`, `test`, `e2e`, `site`, `site:list`,
`style:check`, `style:fix`, `style:list`.

| what                                   | command                                                    |
| -------------------------------------- | ---------------------------------------------------------- |
| typecheck                              | `./node_modules/.bin/tsc -p tsconfig.json`                 |
| emit `*.js`                            | `./node_modules/.bin/tsc -p tsconfig.build.json`           |
| unit tests                             | `NODE_OPTIONS= node --test "*.test.ts"`                    |
| browser tests (headed)                 | `./node_modules/.bin/playwright test`                      |
| browser tests (headless)               | `HEADLESS=true ./node_modules/.bin/playwright test`        |
| one browser test file                  | `./node_modules/.bin/playwright test bezier.e2e.ts`        |
| assemble what is deployed into `_site/` | `/bin/bash site.sh` (`--list` only prints the files)       |

## How it is built

Every complicated thing is a module of its own, built and tested on its own page before the editor uses it.
A module `foo` is up to six files next to each other:

| file              | what                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `foo.lib.ts`      | the module. A pure core (no DOM, tested in node) and, when needed, a controller for the browser |
| `foo.lib.test.ts` | unit tests of the pure core (`node:test`)                                                       |
| `foo.html`        | the case study page: what the problem is, a playground, a gallery of what goes wrong            |
| `foo.ts`          | script of that page                                                                             |
| `foo.css`         | styles of that page                                                                             |
| `foo.e2e.ts`      | browser tests of that page (Playwright), measured against what the browser really does          |

`casestudies.ts` is the registry of all modules: the dashboard and the header of every page are made from
it. `index.ts` (the editor) is glue only: it wires the libs together and owns no logic of its own.

Rules which hold everywhere:

- generated `*.js` files are not committed; the pipeline builds them
- libs never read `config.json`: the page loads it first (`config.ts`) and passes values as options
- every value which is a matter of taste, size, timing or preset is in `config.json`
- no module listens to the keyboard except `shortcuts.lib.ts`: one registry handles keys and draws the
  Shortcuts tab (a unit test fails otherwise)
- every way a document comes in (link, paste, file, typing) goes through `sanitize.lib.ts`
- an action which throws information away is registered as one-way: marked, explained, undoable. A browser
  test runs every such action and requires undo to give back the identical text

## Modules

| group     | modules                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------- |
| base      | `geometry`, `coords`, `overlay`, `pathdata`, `sanitize`, `document`, `viewport`, `problems`               |
| state     | `history`, `urlstate`, `shortcuts`, `actions`, `fileio`                                                   |
| objects   | `selection`, `tree` (Layers), `transform`, `opaque`, `clipboard`                                          |
| drawing   | `bezier` (node tool), `pen`, `shapes`, `text`                                                             |
| paint     | `styleprop`, `color`, `style`, `paint` (gradients), `filter` (effects)                                    |
| paths     | `pathops`, `intersect`, `clipmask`, `boolean`, `offset`                                                   |

## Third party code

No CDN at run time: the content security policy of every page allows own scripts only.

- from npm, served from `node_modules` at the same paths (listed in `thirdparty.json`, copied by `site.sh`):
  `dompurify` (sanitiser), `idiomorph` (morphing text edits into the live tree), `lz-string` (the link),
  `ace-builds` (source editor), `polygon-clipping` + `splaytree` + `robust-predicates` (boolean operations
  and offset), `interestfor` (polyfill for tooltips)
- copied in from skills, listed in [ai.md](ai.md): `gcp-css.css`, `vanilla-tabs`, `ace-web-component.js`,
  `queryparams/`, `toast`, `popover.css`, `modal`

Adding a package to the importmap changes the hash in the CSP of every page: `thirdparty.test.ts` checks
that all pages and `page.tmpl.sh` agree with `thirdparty.json`.

## Deploy

`.github/workflows/pages.yml`: typecheck, build, assemble `_site/`, unit tests, browser tests against
`_site/`, deploy to GitHub Pages. What is deployed is decided by `.deployignore` (an allowlist) and
`thirdparty.json`.

## Limits worth knowing

- desktop browsers only (mouse or trackpad and a keyboard)
- comments of an SVG are removed by the sanitiser (reported in Problems)
- flatten, simplify, boolean operations and offset give straight pieces, not curves
- text names a font, it does not embed it
- everything not built is listed per module in the state section of [PLAN.md](PLAN.md)
