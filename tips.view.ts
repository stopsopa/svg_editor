/**
 * Explanation of "cut tips of corners": a card opened by the button "?" next to the select, on hover or by a click.
 *
 * One corner opens and closes all the time, and radio buttons change the setting of this very corner. The picture is
 * not made up: the browser draws it with real stroke-miterlimit, so the tip disappears exactly when it would in the
 * drawing. The red shape behind shows what was cut off. Nothing here changes the document.
 *
 * One card for the whole page, outside of the panel: the panel is drawn again after every change.
 */
import { isCut, TIP_CHOICES } from "./tips.lib.ts";

const ID = "tips-help";

const [SHARPEST, WIDEST] = [10, 120];

/** opening and closing. Long enough to see at which angle the tip goes away, short enough to not wait for it */
const ROUND_MS = 7000;

const [X, Y, LEG, THICKNESS] = [80, 90, 74, 14];

export const tipsButton = (): string =>
  `<button type="button" class="help-button" popovertarget="${ID}" popovertargetaction="show" data-testid="tips-help-button" aria-label="What are tips of corners?">?</button>`;

function cornerPath(degrees: number): string {
  const half = (degrees * Math.PI) / 360;

  const [dx, dy] = [LEG * Math.sin(half), LEG * Math.cos(half)];

  return `M${X - dx} ${Y + dy}L${X} ${Y}L${X + dx} ${Y + dy}`;
}

type Card = {
  element: HTMLElement;
  /** setting with which the demonstration begins */
  choose: (limit: number) => void;
};

let card: Card | null = null;

function createCard(): Card {
  const element = document.createElement("div");

  element.id = ID;

  element.className = "left gcp-popover-card tips-card";

  element.setAttribute("popover", "");

  element.dataset.popover = "";

  element.dataset.testid = ID;

  element.innerHTML = `
    <h3>Sharp corners have long tips</h3>
    <p>The sharper the corner, the further its tip sticks out. Choose a setting and watch when the tip is cut off.
      <span class="cut">Red</span> is what was cut.</p>
    <div class="tips-demo gcp-css">
      <svg viewBox="0 0 160 190" data-testid="tips-picture" role="img" aria-label="corner which opens and closes">
        <path class="whole" fill="none" stroke="#f28b82" stroke-width="${THICKNESS}" stroke-miterlimit="100"/>
        <path class="real" fill="none" stroke="#1a73e8" stroke-width="${THICKNESS}"/>
        <text x="${X}" y="185" text-anchor="middle" data-testid="tips-angle"></text>
      </svg>
      <div role="radiogroup" aria-label="cut tips of corners">
        <small>cut tips of corners:</small>
        ${TIP_CHOICES.map(
          ({ limit, label }) =>
            `<label><input type="radio" name="tips-choice" value="${limit}" data-testid="tips-choice-${limit}" /> ${label} <b class="cut" data-limit="${limit}">cut</b></label>`,
        ).join("")}
      </div>
    </div>
    <p class="quiet">Works only when <b>join</b> is miter. In the file it is <code>stroke-miterlimit</code>.</p>`;

  document.body.append(element);

  const [whole, real] = [".whole", ".real"].map((name) => element.querySelector(name) as SVGPathElement);

  const label = element.querySelector("text") as SVGTextElement;

  const marks = [...element.querySelectorAll<HTMLElement>("[data-limit]")];

  const radios = [...element.querySelectorAll<HTMLInputElement>("input")];

  function draw(degrees: number): void {
    const d = cornerPath(degrees);

    whole.setAttribute("d", d);

    real.setAttribute("d", d);

    label.textContent = `${Math.round(degrees)}°`;

    // every setting says what it would do with this corner now
    marks.forEach((mark) => mark.classList.toggle("on", isCut(degrees, Number(mark.dataset.limit))));
  }

  const use = (limit: string): void => real.setAttribute("stroke-miterlimit", limit);

  element.addEventListener("change", (event) => use((event.target as HTMLInputElement).value));

  let time = 0;

  let last = 0;

  let frame = 0;

  function play(now: number): void {
    // a tab in the background gets no frames, it continues from the same place
    time += Math.min(50, now - last);

    last = now;

    // slower at both ends, like a pendulum. Most settings differ for sharp corners, so there is time to see them
    const open = (Math.cos((time / ROUND_MS) * 2 * Math.PI) + 1) / 2;

    draw(SHARPEST + (WIDEST - SHARPEST) * open);

    frame = requestAnimationFrame(play);
  }

  element.addEventListener("toggle", (event) => {
    cancelAnimationFrame(frame);

    if ((event as ToggleEvent).newState === "open") {
      time = 0;

      last = performance.now();

      frame = requestAnimationFrame(play);
    }
  });

  draw(WIDEST);

  return {
    element,
    choose: (limit) => {
      const known = radios.find((r) => Number(r.value) === limit) || radios.find((r) => r.value === "4");

      if (known) {
        known.checked = true;

        use(known.value);
      }
    },
  };
}

/** The button can be drawn again at any time, so its events are taken from the panel */
export function mountTipsHelp(panel: HTMLElement): void {
  card ||= createCard();

  const { element, choose } = card;

  /** opened by a click: stays until a click outside or escape */
  let pinned = false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  const buttonOf = (event: Event): HTMLElement | null =>
    (event.target as Element).closest<HTMLElement>(`[popovertarget="${ID}"]`);

  /** the same setting as the selected shape has */
  const begin = (): void => {
    const select = panel.querySelector<HTMLSelectElement>('[data-prop="stroke-miterlimit"]');

    choose(Number(select?.value));
  };

  const leave = (): void => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      if (!pinned) {
        element.hidePopover();
      }
    }, 400);
  };

  panel.addEventListener("pointerover", (event) => {
    const button = buttonOf(event);

    if (button) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        if (button.isConnected && !element.matches(":popover-open")) {
          begin();

          (element as unknown as { showPopover: (options: { source: Element }) => void }).showPopover({
            source: button,
          });
        }
      }, 200);
    }
  });

  panel.addEventListener("pointerout", (event) => {
    if (buttonOf(event)) {
      leave();
    }
  });

  panel.addEventListener("click", (event) => {
    if (buttonOf(event)) {
      // clicked before hovering has opened it
      if (!element.matches(":popover-open")) {
        begin();
      }

      pinned = true;
    }
  });

  element.addEventListener("pointerenter", () => clearTimeout(timer));

  element.addEventListener("pointerleave", leave);

  element.addEventListener("click", () => {
    pinned = true;
  });

  element.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      pinned = false;
    }
  });
}
