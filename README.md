# SVG editor

**Open it: https://stopsopa.github.io/svg_editor/**

Editor of SVG icons in the browser. Static pages, TypeScript, no framework, no bundler. The whole document lives in the url, after `#`, so it is never sent to the server.

**After cloning nothing works until `*.js` files are generated**, they are not in git:

```sh
pnpm install
./node_modules/.bin/tsc -p tsconfig.build.json    # or keep transpilation.sh running
```

## Working on it

Two scripts running all the time, each in its own terminal tab. Both start their process again when it dies.

```sh
/bin/bash transpilation.sh    # every saved *.ts -> *.js
/bin/bash dev.sh              # http://localhost:4439
```

- http://localhost:4439/ the editor
- http://localhost:4439/dashboard.html all modules, each with a page explaining it and showing what goes wrong without it

| command        | what                                                               |
| -------------- | ------------------------------------------------------------------ |
| `xx type`      | typecheck                                                          |
| `xx test`      | unit tests, `*.test.ts`                                            |
| `xx e2e`       | browser tests, `*.e2e.ts`, headed. `HEADLESS=true` without windows |
| `xx site:list` | which files are published, controlled by `.deployignore`           |
| `xx style:fix` | formatting                                                         |

## Where is what

- `[tool].lib.ts` rules, most of them pure and tested in node
- `[tool].controller.ts`, `*.panel.ts`, `*.view.ts` the part with mouse and page
- `[tool].html`, `[tool].ts` page of the module, `[tool].e2e.ts` its tests
- `editor.core.ts` canvas with all tools, used by the editor and by pages of tools
- `index.ts` the editor: only connections
- `config.json` everything what can be tuned, `thirdparty.json` files of packages used in the browser
- `pagehead.ts` the same `<head>` in all pages, run it after changing `thirdparty.json`

Decisions and reasons: [PLAN.md](PLAN.md).
