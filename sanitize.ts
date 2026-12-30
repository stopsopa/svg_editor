/**
 * Page script of sanitize.html - case study of sanitize.lib.ts (PLAN.md section 4.1).
 * Left: svg text as it arrives (presets of attacks and of harmless documents, or typed by hand).
 * Right: what is drawn (only the clean tree, hosted in a shadow root like in the editor), the list of what
 * was removed and the clean document as text.
 */
import { boot, el } from "./common.ts";
import { createArtworkRoot } from "./overlay.lib.ts";
import { attacks, harmless } from "./sanitize.fixtures.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";

boot("sanitize", () => {
  const input = document.querySelector('[data-testid="sz-input"]') as HTMLTextAreaElement;

  const wrapper = input.closest(".input-wrapper") as HTMLElement;

  const errorBox = document.querySelector('[data-testid="sz-error"]') as HTMLElement;

  const renderHost = document.querySelector('[data-testid="sz-render"]') as HTMLElement;

  const removedBox = document.querySelector('[data-testid="sz-removed"]') as HTMLElement;

  const countBox = document.querySelector('[data-testid="sz-count"]') as HTMLElement;

  const cleanBox = document.querySelector('[data-testid="sz-clean"]') as HTMLElement;

  const shadow = createArtworkRoot(renderHost);

  function run(): void {
    const result = sanitizeSvg(input.value);

    renderHost.setAttribute("data-state", result.root === null ? "error" : "ok");

    if (result.root === null) {
      // the last good drawing stays
      wrapper.setAttribute("data-error", "");

      input.setAttribute("aria-invalid", "true");

      errorBox.textContent = result.error;

      return;
    }

    wrapper.removeAttribute("data-error");

    input.removeAttribute("aria-invalid");

    errorBox.textContent = "";

    const live = document.importNode(result.root, true);

    live.setAttribute("width", "320");

    live.setAttribute("height", "192");

    shadow.replaceChildren(live);

    cleanBox.textContent = new XMLSerializer().serializeToString(result.root);

    countBox.textContent = String(result.removed.length);

    removedBox.replaceChildren(
      ...result.removed.map((item) => el("li", { "data-kind": item.kind, "data-name": item.name }, [describeRemoved([item])[0] || `removed ${item.kind} ${item.name}`])),
    );

    if (result.removed.length === 0) {
      removedBox.replaceChildren(el("li", {}, ["nothing: the document is clean"]));
    }
  }

  function presets(host: string, list: { id: string; label: string; svg: string }[], kind: string): void {
    (document.querySelector(`[data-testid="${host}"]`) as HTMLElement).replaceChildren(
      ...list.map((item) => {
        const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `sz-${kind}-${item.id}` }, [item.label]);

        button.addEventListener("click", () => {
          input.value = item.svg;

          run();

          renderHost.setAttribute("data-preset", `${kind}-${item.id}`);
        });

        return button;
      }),
    );
  }

  presets("sz-attacks", attacks, "attack");

  presets("sz-harmless", harmless, "harmless");

  input.addEventListener("input", () => run());

  input.value = attacks[0].svg;

  run();
});
