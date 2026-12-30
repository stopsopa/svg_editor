/**
 * Page script of shortcuts.html - case study of shortcuts.lib.ts (PLAN.md section 6).
 *
 * Every shortcut of the catalog is registered here with an action which only writes to the log, so each one
 * can be pressed and watched (and the e2e test can loop over all of them without knowing what they do
 * in the editor). The Shortcuts tab on the right is the same component the editor shows.
 * The gallery gives real mistakes in bindings to the registry and shows what it reports.
 * It also demonstrates actions.lib.ts: two buttons made from registered actions, one of them one-way.
 */
import { bindAction, createActions } from "./actions.lib.ts";
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { catalog, createShortcuts, detectPlatform, formatCombo, mountShortcuts, mountShortcutsTab, parseKeys } from "./shortcuts.lib.ts";
import type { Tool } from "./shortcuts.lib.ts";
import { show } from "./toast.ts";

// S1...S4: bindings with one mistake each
const mistakes: Record<string, Record<string, string[]>> = {
  S1: { toolSelect: ["V"], deleteNode: ["V"], undo: ["Mod+Z"], redo: ["Mod+Z"] },
  S2: { duplicate: ["Mod+W"], group: ["Mod+T"] },
  S3: { undoo: ["Mod+Z"] },
  S4: { undo: ["Mod+Zed"], redo: ["Hyper+Y"] },
};

boot("shortcuts", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const platform = detectPlatform(navigator.platform);

  const canvas = byId("sc-canvas");

  const fired = byId("sc-fired");

  const log = byId("sc-log");

  let tool: Tool = "select";

  const registry = createShortcuts({ bindings: config.shortcuts, platform });

  for (const [id, definition] of Object.entries(catalog)) {
    if (definition.gesture === undefined) {
      registry.register(id, () => {});
    } else {
      registry.register(id);
    }
  }

  const keys = mountShortcuts(window, registry, {
    canvas,
    tool: () => tool,
    onFire: (entry, event) => {
      fired.textContent = `${entry.description} (${entry.id})`;

      fired.setAttribute("data-id", entry.id);

      fired.setAttribute("data-count", String(Number(fired.getAttribute("data-count")) + 1));

      fired.setAttribute("data-prevented", String(event.defaultPrevented));

      log.prepend(el("li", {}, [`${entry.context}: ${entry.description}`]));

      while (log.children.length > 6) {
        (log.lastElementChild as Element).remove();
      }
    },
  });

  const tab = mountShortcutsTab(byId("sc-tab"), registry, { state: keys.state });

  function showState(): void {
    const state = keys.state();

    byId("sc-state").textContent = `focus: ${state.focus} · tool: ${state.tool}`;

    canvas.setAttribute("data-focus", state.focus);

    for (const name of ["select", "node", "draw"]) {
      byId(`sc-tool-${name}`).classList.toggle("secondary", name !== state.tool);
    }

    tab.render();
  }

  keys.subscribe(showState);

  for (const name of ["select", "node", "draw"] as Tool[]) {
    byId(`sc-tool-${name}`).addEventListener("click", () => {
      tool = name;

      keys.refresh();
    });
  }

  byId("sc-form").addEventListener("submit", (event) => event.preventDefault());

  byId("sc-text-form").addEventListener("submit", (event) => event.preventDefault());

  showState();

  // ---- buttons from the registry of actions: a one-way conversion and its way back ---------------------
  const RECT = '<rect x="2" y="2" width="10" height="6"/>';

  const PATH = '<path d="M2 2h10v6h-10z"/>';

  let text = RECT;

  const showDoc = (): void => {
    byId("sc-act-doc").textContent = text;
  };

  const actions = createActions({
    keysOf: (id) =>
      registry
        .list()
        .filter((entry) => entry.id === id)
        .flatMap((entry) => entry.combos.map((combo) => formatCombo(combo, platform))),
    notify: (notice) => {
      show({ message: notice.message, intent: "success", key: "one-way", action: { text: "Undo", onClick: () => actions.run("demoUndo") } });
    },
  });

  actions.register({
    id: "demoConvert",
    label: "rectangle to path",
    describe: "Convert the rectangle into a path",
    enabled: () => text === RECT,
    oneWay: { loses: "it is no longer a rectangle: no width, height or corner radius to edit", done: "Rectangle converted to path" },
    run: () => {
      text = PATH;

      showDoc();
    },
  });

  actions.register({
    id: "demoUndo",
    label: "undo",
    describe: "Undo the last change",
    shortcut: "undo",
    enabled: () => text === PATH,
    run: () => {
      text = RECT;

      showDoc();
    },
  });

  bindAction(byId("sc-act-convert") as HTMLButtonElement, actions, "demoConvert");

  bindAction(byId("sc-act-undo") as HTMLButtonElement, actions, "demoUndo");

  showDoc();

  // ---- one config, two platforms ----------------------------------------------------------------------
  byId("sc-platform").textContent = platform === "mac" ? "mac" : "Windows / Linux";

  (byId("sc-platforms").querySelector("tbody") as HTMLElement).replaceChildren(
    ...registry
      .list()
      .filter((entry) => entry.keys.length > 0)
      .map((entry) =>
        el("tr", { "data-testid": `sc-platform-${entry.id}` }, [
          el("td", {}, [entry.description]),
          el("td", {}, [el("code", {}, [entry.keys.join(", ")])]),
          el("td", { "data-platform": "mac" }, [entry.keys.map((text) => formatCombo(parseKeys(text, "mac"), "mac")).join("  ")]),
          el("td", { "data-platform": "other" }, [entry.keys.map((text) => formatCombo(parseKeys(text, "other"), "other")).join("  ")]),
        ]),
      ),
  );

  // ---- gallery: what the registry says about bindings with a mistake ------------------------------------
  for (const [id, bindings] of Object.entries(mistakes)) {
    byId(`sc-${id}-bindings`).textContent = `"shortcuts": ${JSON.stringify(bindings)}`;

    const problems = createShortcuts({ bindings, platform }).problems();

    byId(`sc-${id}-problems`).replaceChildren(...problems.map((problem) => el("li", {}, [problem])));

    byId(`sc-${id}-problems`).setAttribute("data-count", String(problems.length));
  }
});
