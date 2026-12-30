/**
 * Error gallery: one card per known failure mode of a module.
 *
 * Each card has a live copy which can be switched between "naive" (the failure can be felt with the mouse)
 * and "fixed" (the lib is used), and an animation explaining it. Titles come from casestudies.ts.
 * Naive implementations live in page scripts only, never in *.lib.ts.
 *
 * Tests run the same measurement against both modes: it has to fail in naive mode, otherwise the test proves nothing.
 */
import { caseStudies } from "./casestudies.ts";
import { escapeHtml } from "./common.ts";
import { formatNumber, type Point } from "./geometry.lib.ts";
import type { ModalElement } from "./ui/modal.ts";

export type Mode = "naive" | "fixed";

/** One frame of an animation: t goes from 0 to 1. code is html, put changed tokens in <mark> */
export type Frame = { svg: string; code: string; text: string };

export type Demo = { seconds: number; viewBox: string; frame: (t: number) => Frame };

export type Card = {
  id: string;
  text: string;
  mount: (stage: HTMLElement, mode: Mode) => void | (() => void);
  demo?: Demo;
};

/** Plays the animation in a loop in a modal, until the modal is closed. */
export function playDemo(title: string, demo: Demo): void {
  const modal = document.createElement("popover-modal") as ModalElement;

  modal.className = "gcp-css iter demo-player";

  modal.setAttribute("header", title);

  modal.setAttribute("width", "720px");

  modal.setAttribute("light-dismiss", "");

  modal.dataset.testid = "demo-modal";

  modal.innerHTML = `
    <div class="stage demo-stage"><svg viewBox="${demo.viewBox}" data-testid="demo-svg"></svg></div>
    <div class="code" data-testid="demo-code"></div>
    <p data-testid="demo-text"></p>
  `;

  document.body.append(modal);

  const svg = modal.querySelector("svg") as SVGSVGElement;

  const code = modal.querySelector(".code") as HTMLElement;

  const text = modal.querySelector("p") as HTMLElement;

  const begin = performance.now();

  function tick(now: number): void {
    if (!modal.isConnected) {
      return;
    }

    // the last 20% of the time is a pause on the final frame
    const t = Math.min(1, (((now - begin) / 1000 / demo.seconds) % 1) / 0.8);

    const frame = demo.frame(t);

    svg.innerHTML = frame.svg;

    code.innerHTML = frame.code;

    text.textContent = frame.text;

    requestAnimationFrame(tick);
  }

  modal.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      modal.remove();
    }
  });

  modal.show();

  requestAnimationFrame(tick);
}

export function mountGallery(host: HTMLElement, slug: string, cards: Card[]): void {
  const titles = new Map(caseStudies.find((s) => s.slug === slug)?.errors.map((e) => [e.id, e.title]));

  host.classList.add("gallery");

  for (const card of cards) {
    const title = `${card.id} ${titles.get(card.id)}`;

    const element = document.createElement("section");

    element.className = "gallery-card";

    element.id = card.id;

    element.dataset.testid = `card-${card.id}`;

    element.innerHTML = `
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(card.text)}</p>
      <div class="gallery-actions gcp-css gcp-small">
        <div class="button-group">
          <button type="button" data-mode="naive" data-testid="naive-${card.id}">naive</button>
          <button type="button" data-mode="fixed" data-testid="fixed-${card.id}">fixed</button>
        </div>
        ${card.demo ? `<button type="button" class="secondary" data-testid="demo-${card.id}">▶ animation</button>` : ""}
      </div>
      <div class="stage" data-testid="stage-${card.id}"></div>
    `;

    host.append(element);

    const stage = element.querySelector(".stage") as HTMLElement;

    const buttons = element.querySelectorAll<HTMLButtonElement>("button[data-mode]");

    let unmount: void | (() => void);

    function set(mode: Mode): void {
      unmount?.();

      stage.replaceChildren();

      stage.dataset.mode = mode;

      buttons.forEach((button) => button.classList.toggle("secondary", button.dataset.mode !== mode));

      unmount = card.mount(stage, mode);
    }

    buttons.forEach((button) => button.addEventListener("click", () => set(button.dataset.mode as Mode)));

    element.querySelector(`[data-testid="demo-${card.id}"]`)?.addEventListener("click", () => {
      playDemo(title, card.demo as Demo);
    });

    set("naive");
  }

  // cards did not exist when the browser looked for the target of the link
  if (location.hash.length > 1) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
}

// pieces of animations

export const cursor = (p: Point): string => `<path d="M0 0v14l4-3 3 6 2-1-3-6h5z" transform="translate(${p.x} ${p.y})"
  fill="#202124" stroke="#fff"/>`;

export const dot = (p: Point, color = "#1a73e8"): string =>
  `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#fff" stroke="${color}" stroke-width="2"/>`;

export const n1 = (value: number): string => (Number.isFinite(value) ? formatNumber(value, 1) : String(value));

/** Animation which only shows something, viewBox 0 0 400 200 */
export function stillDemo(svg: (t: number) => string, code: (t: number) => string, text: string): Demo {
  return { seconds: 4, viewBox: "0 0 400 200", frame: (t) => ({ svg: svg(t), code: code(t), text }) };
}
