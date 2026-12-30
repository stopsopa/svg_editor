/**
 * Tooltips: data-tip="text" on any element. One shared popover placed next to the hovered element by ui/popover.css.
 * The polyfill recommended for popovers on hover comes from a CDN, which the security policy of the pages forbids.
 */
const DELAY = 350;

const tip = document.createElement("span");

tip.className = "bottom tooltip";

tip.id = "tooltip";

tip.setAttribute("popover", "manual");

tip.dataset.popover = "";

tip.dataset.testid = "tooltip";

let timer: ReturnType<typeof setTimeout> | undefined;

let shown: Element | null = null;

function hide(): void {
  clearTimeout(timer);

  shown = null;

  if (tip.isConnected && tip.matches(":popover-open")) {
    tip.hidePopover();
  }
}

function show(element: HTMLElement): void {
  if (!element.isConnected || !element.dataset.tip) {
    return;
  }

  if (!tip.isConnected) {
    document.body.append(tip);
  }

  tip.textContent = element.dataset.tip;

  (tip as unknown as { showPopover: (options: { source: Element }) => void }).showPopover({ source: element });
}

function over(event: Event): void {
  const element = (event.target as Element | null)?.closest?.<HTMLElement>("[data-tip]") || null;

  if (element === shown) {
    return;
  }

  hide();

  if (element) {
    shown = element;

    timer = setTimeout(() => show(element), DELAY);
  }
}

document.addEventListener("pointerover", over);

document.addEventListener("focusin", (event) => {
  if ((event.target as Element).matches(":focus-visible")) {
    over(event);
  }
});

document.addEventListener("focusout", hide);

document.addEventListener("pointerdown", hide);
