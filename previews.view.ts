/**
 * The drawing as it will be seen on a page: in a few usual sizes and in one chosen by the user, live.
 *
 * An icon which is fine on a big canvas can be unreadable in 16 pixels, and that is the size in which it is used.
 * Every picture is a copy of the document in a shadow root of its own: ids and styles of copies don't meet each other.
 * Nothing here is a part of the document.
 */
import type { LiveDocument } from "./document.lib.ts";
import { numberField } from "./numbers.ts";
import type { Viewport } from "./viewport.lib.ts";

export type PreviewOptions = {
  doc: LiveDocument;
  viewport: Viewport;
  sizes: number[];
  /** first size of the picture controlled by the user */
  size: number;
  onSize?: (size: number) => void;
};

const MAX_SIZE = 1024;

export function mountPreviews(host: HTMLElement, { doc, viewport, sizes, size, onSize }: PreviewOptions): void {
  host.classList.add("previews");

  const picture = (name: string | number, label: string): string =>
    `<figure><div class="preview" data-testid="preview-${name}"></div><figcaption>${label}</figcaption></figure>`;

  host.innerHTML = `
    <fieldset data-testid="group-previews">
      <legend>Preview: real size on a page</legend>
      <div class="preview-list">${sizes.map((s) => picture(s, String(s))).join("")}</div>
      <div class="preview-own">
        ${numberField({ testid: "preview-size", label: "size, px", value: size, range: 200, min: 1, max: MAX_SIZE })}
        <div class="preview-scroll"><div class="preview" data-testid="preview-own"></div></div>
      </div>
    </fieldset>`;

  const input = host.querySelector("input") as HTMLInputElement;

  const boxes = [...host.querySelectorAll<HTMLElement>(".preview")].map((element) => ({
    element,
    shadow: element.attachShadow({ mode: "open" }),
  }));

  let own = size;

  function draw(): void {
    const { rect } = viewport.frame();

    const longer = Math.max(rect.width, rect.height);

    if (!(longer > 0)) {
      return;
    }

    boxes.forEach(({ element, shadow }, i) => {
      const scale = (sizes[i] ?? own) / longer;

      const [width, height] = [`${rect.width * scale}px`, `${rect.height * scale}px`];

      const copy = doc.root().cloneNode(true) as SVGSVGElement;

      // a file without viewBox would be cut instead of being smaller
      if (!copy.hasAttribute("viewBox")) {
        copy.setAttribute("viewBox", [rect.x, rect.y, rect.width, rect.height].join(" "));
      }

      copy.style.setProperty("width", width, "important");

      copy.style.setProperty("height", height, "important");

      copy.style.setProperty("display", "block", "important");

      Object.assign(element.style, { width, height });

      shadow.replaceChildren(copy);

      // the same moment as on the canvas, otherwise an animation would start again with every change
      copy.pauseAnimations();

      copy.setCurrentTime(0);
    });
  }

  let frame = 0;

  let visible = false;

  /** many changes in one frame are drawn once. A closed tab costs nothing, it is drawn when it is opened */
  function redraw(): void {
    if (visible && frame === 0) {
      frame = requestAnimationFrame(() => {
        frame = 0;

        draw();
      });
    }
  }

  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;

    redraw();
  }).observe(host);

  function look(): void {
    const { background, currentColor } = viewport.settings();

    host.style.setProperty("--preview-color", currentColor);

    boxes.forEach(({ element }) => (element.dataset.background = background));
  }

  doc.subscribe(redraw);

  viewport.subscribe(look);

  input.addEventListener("input", () => {
    const { valueAsNumber } = input;

    if (valueAsNumber >= 1 && valueAsNumber <= MAX_SIZE) {
      own = valueAsNumber;

      redraw();

      onSize?.(own);
    }
  });

  look();
}
