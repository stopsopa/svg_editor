/**
 * Explanation of "cut tips of corners": a card opened by the button "?" next to the select, on hover or by a click.
 *
 * Every tab is a corner of another angle, and an animation goes through all choices of the select. The picture is not
 * made up: the browser draws it with real stroke-miterlimit, the red shape behind shows what was cut off.
 *
 * One card for the whole page, outside of the panel: the panel is drawn again after every change.
 */
import { isCut, TIP_CHOICES, tipLength } from "./tips.lib.ts";
import { vanillaTabs } from "./ui/vanilla-tabs.ts";

const ID = "tips-help";

const ANGLES = [90, 60, 30, 15];

const SECONDS_PER_CHOICE = 1.8;

const THICKNESS = 16;

export const tipsButton = (): string =>
  `<button type="button" class="help-button" popovertarget="${ID}" popovertargetaction="show" data-testid="tips-help-button" aria-label="What are tips of corners?">?</button>`;

/** the same steps for everything what changes together */
const animate = (attribute: string, values: (string | number)[]): string =>
  `<animate attributeName="${attribute}" calcMode="discrete" values="${values.join(";")}" dur="${values.length * SECONDS_PER_CHOICE}s" repeatCount="indefinite"/>`;

function picture(angle: number): string {
  const half = (angle * Math.PI) / 360;

  const [x, y, leg] = [66, 78, 72];

  const [dx, dy] = [leg * Math.sin(half), leg * Math.cos(half)];

  const d = `M${x - dx} ${y + dy}L${x} ${y}L${x + dx} ${y + dy}`;

  const cut = TIP_CHOICES.map(({ limit }) => isCut(angle, limit));

  const line = `d="${d}" fill="none" stroke-width="${THICKNESS}"`;

  return `
    <svg viewBox="0 0 330 160" data-testid="tips-${angle}" role="img" aria-label="corner of ${angle}°">
      <path ${line} stroke="#f28b82" stroke-miterlimit="100"/>
      <path ${line} stroke="#1a73e8">${animate(
        "stroke-miterlimit",
        TIP_CHOICES.map((c) => c.limit),
      )}</path>
      <text x="146" y="14" class="quiet">cut tips of corners:</text>
      <rect x="140" width="188" height="22" rx="4" fill="#e8f0fe">${animate(
        "y",
        TIP_CHOICES.map((_, i) => 22 + i * 26),
      )}</rect>
      ${TIP_CHOICES.map(
        ({ label }, i) =>
          `<text x="146" y="${37 + i * 26}">${label}</text>${cut[i] ? `<text x="324" y="${37 + i * 26}" text-anchor="end" class="cut">cut</text>` : ""}`,
      ).join("")}
    </svg>`;
}

function describe(angle: number): string {
  const first = TIP_CHOICES.find(({ limit }) => isCut(angle, limit));

  return `The tip is <b>${tipLength(angle).toFixed(1)}×</b> as long as the line is thick. It is cut from the choice <b>${first?.label}</b> down.`;
}

function createCard(): HTMLElement {
  const card = document.createElement("div");

  card.id = ID;

  card.className = "left gcp-popover-card tips-card";

  card.setAttribute("popover", "");

  card.dataset.popover = "";

  card.dataset.testid = ID;

  card.innerHTML = `
    <h3>Sharp corners have long tips</h3>
    <p>The sharper the corner, the further its tip sticks out. Choose from which corner tips are cut off.
      <span class="cut">Red</span> is what was cut.</p>
    <div data-vanilla-tabs>
      <div data-buttons>${ANGLES.map((a) => `<button type="button" data-testid="tips-tab-${a}">${a}°</button>`).join("")}</div>
      <div data-tabs>${ANGLES.map((a) => `<div>${picture(a)}<p>${describe(a)}</p></div>`).join("")}</div>
    </div>
    <p class="quiet">Works only when <b>join</b> is miter. In the file it is <code>stroke-miterlimit</code>.</p>`;

  document.body.append(card);

  vanillaTabs.autoenable();

  return card;
}

/** The button can be drawn again at any time, so its events are taken from the panel */
export function mountTipsHelp(panel: HTMLElement): void {
  const card = document.getElementById(ID) || createCard();

  /** opened by a click: stays until a click outside or escape */
  let pinned = false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  const buttonOf = (event: Event): HTMLElement | null =>
    (event.target as Element).closest<HTMLElement>(`[popovertarget="${ID}"]`);

  const leave = (): void => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      if (!pinned) {
        card.hidePopover();
      }
    }, 400);
  };

  panel.addEventListener("pointerover", (event) => {
    const button = buttonOf(event);

    if (button) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        if (button.isConnected && !card.matches(":popover-open")) {
          (card as unknown as { showPopover: (options: { source: Element }) => void }).showPopover({ source: button });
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
      pinned = true;
    }
  });

  card.addEventListener("pointerenter", () => clearTimeout(timer));

  card.addEventListener("pointerleave", leave);

  card.addEventListener("click", () => {
    pinned = true;
  });

  card.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      pinned = false;
    }
  });
}
