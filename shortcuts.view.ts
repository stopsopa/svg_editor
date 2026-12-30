/**
 * Help drawn from the registry of shortcuts, the same component for the editor and for case study pages.
 * Sections of active contexts go first. Typing filters by name, pressing a combination in the filter finds by keys.
 */
import { escapeHtml } from "./common.ts";
import { display, isMac, matches, type Context, type Shortcut } from "./shortcuts.lib.ts";

const TITLES: Record<Context, string> = {
  everywhere: "Everywhere",
  canvas: "Canvas, any tool",
  select: "Select tool",
  node: "Node tool: points of a path",
  draw: "Drawing",
};

export function renderShortcuts(host: HTMLElement, list: Shortcut[], active: Context[]): void {
  const mac = isMac();

  const order = Object.keys(TITLES) as Context[];

  order.sort((a, b) => Number(active.includes(b)) - Number(active.includes(a)));

  host.classList.add("shortcuts");

  host.innerHTML = order
    .map((context) => [context, list.filter((s) => s.context === context)] as const)
    .filter(([, items]) => items.length > 0)
    .map(
      ([context, items]) => `
      <section data-context="${context}" class="${active.includes(context) ? "active" : ""}">
        <h3>${TITLES[context]}</h3>
        <table>${items
          .map(
            (s) => `
          <tr data-testid="shortcut-${s.id}" data-id="${s.id}">
            <td>${s.keys.map((keys) => `<kbd>${escapeHtml(display(keys, mac))}</kbd>`).join(" ")}</td>
            <td><b>${escapeHtml(s.action)}</b> ${escapeHtml(s.explanation || "")}
              ${s.overridesBrowser ? '<span class="overrides">instead of the browser\'s own</span>' : ""}</td>
          </tr>`,
          )
          .join("")}</table>
      </section>`,
    )
    .join("");
}

/** Shows only rows fitting the text or the pressed keys */
export function filterShortcuts(host: HTMLElement, list: Shortcut[], query: string | KeyboardEvent): void {
  const fits = (s: Shortcut): boolean =>
    typeof query === "string"
      ? `${s.action} ${s.explanation} ${s.keys.join(" ")}`.toLowerCase().includes(query.toLowerCase())
      : s.run !== undefined && s.keys.some((keys) => matches(keys, query, isMac()));

  const visible = new Set(list.filter(fits).map((s) => s.id));

  host.querySelectorAll<HTMLElement>("tr").forEach((row) => (row.hidden = !visible.has(row.dataset.id as string)));

  host.querySelectorAll<HTMLElement>("section").forEach((section) => {
    section.hidden = section.querySelector("tr:not([hidden])") === null;
  });
}
