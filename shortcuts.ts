/** Case study of shortcuts.lib.ts and shortcuts.view.ts. */
import { stillDemo, type Card } from "./gallery.ts";
import { createShortcuts, display, isMac, type Shortcut } from "./shortcuts.lib.ts";
import { startToolPage, svgOf } from "./toolpage.ts";

const TOOLS: Record<string, string> = { v: "select", p: "pen", r: "rectangle" };

function typing(): Card {
  return {
    id: "K1",
    text: 'Type a name, for example "paper". Letters are also names of tools.',
    mount: (stage, mode) => {
      stage.innerHTML = `<div style="padding: 20px; background: #fff; height: 100%"><input data-testid="name" aria-label="name" placeholder="name" />
        <p>tool: <b data-testid="chosen">select</b></p></div>`;

      const chosen = stage.querySelector("b") as HTMLElement;

      const choose = (key: string): void => {
        chosen.textContent = TOOLS[key] || chosen.textContent;
      };

      if (mode === "naive") {
        // reacts to every letter, wherever it was typed
        stage.addEventListener("input", (event) => choose((event as InputEvent).data || ""));

        return;
      }

      const registry = createShortcuts({ mac: isMac(), active: () => ["canvas"], target: stage });

      registry.register(
        Object.keys(TOOLS).map((key): Shortcut => ({
          id: key,
          keys: [key.toUpperCase()],
          context: "canvas",
          action: TOOLS[key],
          run: () => choose(key),
        })),
      );

      return registry.destroy;
    },
    demo: stillDemo(
      (t) =>
        `<rect x="60" y="60" width="280" height="50" fill="#fff" stroke="#5f6368"/><text x="76" y="93" font-size="24">${"paper".slice(0, Math.ceil(t * 5))}</text>`,
      (t) => `tool: <mark>${t < 0.2 ? "pen" : t < 0.8 ? "pen" : "rectangle"}</mark>`,
      "The user only writes a name, and tools jump.",
    ),
  };
}

function help(): Card {
  return {
    id: "K2",
    text: "The key of undo is changed in the config. A help written by hand doesn't know about it.",
    mount: (stage, mode) => {
      let keys = ["Mod+Z"];

      const written = display("Mod+Z", isMac());

      stage.innerHTML = `<div style="padding: 20px; background: #fff; height: 100%" class="gcp-css gcp-small"><button type="button" data-testid="remap">change to U</button>
        <p>help: undo <kbd data-testid="shown"></kbd></p><p>works: <kbd data-testid="works"></kbd></p></div>`;

      const render = (): void => {
        const real = display(keys[0], isMac());

        (stage.querySelector('[data-testid="works"]') as HTMLElement).textContent = real;

        (stage.querySelector('[data-testid="shown"]') as HTMLElement).textContent = mode === "naive" ? written : real;
      };

      stage.querySelector("button")?.addEventListener("click", () => {
        keys = ["U"];

        render();
      });

      render();
    },
    demo: stillDemo(
      (t) =>
        `<text x="60" y="80" font-size="20">help: undo ⌘Z</text><text x="60" y="120" font-size="20" fill="${t > 0.5 ? "#d93025" : "#202124"}">works: ${t > 0.5 ? "U" : "⌘Z"}</text>`,
      (t) => `"undo": ["<mark>${t > 0.5 ? "U" : "Mod+Z"}</mark>"]`,
      "Two lists which should be the same, and nothing what would keep them the same.",
    ),
  };
}

startToolPage({
  slug: "shortcuts",
  text: svgOf(`<path id="p" d="M10 45 C20 5 40 5 50 30 S80 55 90 15" fill="none" stroke="#1a73e8" stroke-width="3"/>`),
  tools: ["select", "node", "pen", "rect", "ellipse", "line"],
  side: "shortcuts",
  cards: () => [typing(), help()],
});
