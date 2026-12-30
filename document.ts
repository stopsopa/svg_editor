/**
 * Page script of document.html - case study of document.lib.ts (PLAN.md section 1, "Sync").
 * Left: svg source as text. Right: the live tree, buttons acting like tools, and counters proving
 * that a text edit is morphed into the tree (elements keep their identity) instead of replacing it.
 */
import { boot } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { describeRemoved } from "./sanitize.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" viewBox="0 0 180 100">
  <g id="group" fill="#1a73e8">
    <circle id="dot" cx="40" cy="50" r="18"/>
    <path id="wave" d="M80 50 C80 30 100 30 110 50 S140 70 140 50" fill="none" stroke="#202124" stroke-width="3"/>
  </g>
</svg>`;

boot("document", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const input = byId("doc-input") as HTMLTextAreaElement;

  const wrapper = input.closest(".input-wrapper") as HTMLElement;

  const doc = createDocument(byId("doc-canvas"));

  let events = 0;

  let remembered: Element | null = null;

  // counts what happens to elements of the live tree
  let created = 0;

  let removedNodes = 0;

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) {
          created += 1 + (node as Element).querySelectorAll("*").length;
        }
      }

      for (const node of record.removedNodes) {
        if (node.nodeType === 1) {
          removedNodes += 1 + (node as Element).querySelectorAll("*").length;
        }
      }
    }
  });

  function showIdentity(): void {
    if (remembered === null) {
      byId("doc-identity").textContent = "-";
    } else {
      byId("doc-identity").textContent = remembered.isConnected && doc.shadow().querySelector("#dot") === remembered ? "still the same element" : "replaced by another element";
    }
  }

  doc.subscribe((change) => {
    events += 1;

    byId("doc-events").textContent = String(events);

    byId("doc-origin").textContent = change.origin;

    byId("doc-sanitised").textContent = change.removed.length === 0 ? "nothing" : describeRemoved(change.removed).join("; ");

    // echo guard: what came from the text is not written back over what is being typed
    if (change.origin !== "text") {
      input.value = change.text;
    }
  });

  function applyText(origin: "text" | "url"): void {
    created = 0;

    removedNodes = 0;

    const result = doc.setText(input.value, origin);

    // mutation records are delivered asynchronously: read them now
    for (const record of observer.takeRecords()) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) {
          created += 1 + (node as Element).querySelectorAll("*").length;
        }
      }

      for (const node of record.removedNodes) {
        if (node.nodeType === 1) {
          removedNodes += 1 + (node as Element).querySelectorAll("*").length;
        }
      }
    }

    if (result.ok) {
      wrapper.removeAttribute("data-error");

      input.removeAttribute("aria-invalid");

      byId("doc-error").textContent = "";
    } else {
      wrapper.setAttribute("data-error", "");

      input.setAttribute("aria-invalid", "true");

      byId("doc-error").textContent = result.error;
    }

    const root = doc.root();

    const total = root === null ? 0 : root.querySelectorAll("*").length + 1;

    byId("doc-created").textContent = String(created);

    byId("doc-removed-nodes").textContent = String(removedNodes);

    byId("doc-kept").textContent = String(total - created);

    byId("doc-canvas").setAttribute("data-applied", String(Number(byId("doc-canvas").getAttribute("data-applied") || "0") + 1));

    showIdentity();
  }

  input.value = INITIAL;

  applyText("url");

  observer.observe(doc.shadow(), { childList: true, subtree: true });

  // typing (and pasting several lines) arrives as a burst of input events: the text is applied once,
  // after a short pause - the same way the editor will debounce the source pane (config editor.parseDebounceMs)
  let timer = 0;

  input.addEventListener("input", () => {
    window.clearTimeout(timer);

    timer = window.setTimeout(() => applyText("text"), 60);
  });

  byId("doc-remember").addEventListener("click", () => {
    remembered = doc.shadow().querySelector("#dot");

    showIdentity();
  });

  // tools mutate the live tree directly and tell the document
  byId("doc-tool-move").addEventListener("click", () => {
    const dot = doc.shadow().querySelector("#dot");

    if (dot !== null) {
      dot.setAttribute("cx", String(Number(dot.getAttribute("cx")) + 10));

      doc.commit("canvas");

      showIdentity();
    }
  });

  byId("doc-tool-color").addEventListener("click", () => {
    const wave = doc.shadow().querySelector("#wave");

    if (wave !== null) {
      wave.setAttribute("stroke", wave.getAttribute("stroke") === "#d93025" ? "#202124" : "#d93025");

      doc.commit("canvas");
    }
  });
});
