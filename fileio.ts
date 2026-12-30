/** Case study of fileio.lib.ts and fileio.view.ts. */
import { byTestId } from "./common.ts";
import { mountFiles } from "./fileio.view.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";
import { show } from "./ui/toast.ts";

const BROKEN = `<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0"/></svg>`;

startToolPage({
  slug: "fileio",
  text: svgOf(
    `<title>My first icon</title><path d="M20 40L50 10l30 30z" fill="#1a73e8"/><rect x="28" y="40" width="44" height="14" fill="#fbbc04"/>`,
  ),
  tools: ["select"],
  side: "tree",
  more: (editor) => {
    mountFiles(byTestId("extra"), editor, {
      tell: (message, intent) => void show({ message, intent, position: "bottom" }),
      url: () => location.href,
    });
  },
  cards: () => [
    markupCard(
      "F1",
      "A file which was not saved completely is opened. The old drawing is removed first, then it turns out there is nothing to show.",
      "The order matters: first check the new document, then let the old one go.",
      {
        markup: `<path d="M20 40L50 10l30 30z" fill="#1a73e8"/><rect x="28" y="40" width="44" height="14" fill="#fbbc04"/>`,
        button: "open a broken file",
        naive: (root) => {
          root.replaceChildren();

          return `error: ${sanitizeSvg(BROKEN).error?.message}`;
        },
        fixed: (root) => {
          const { root: next, error } = sanitizeSvg(BROKEN);

          if (next) {
            root.replaceChildren(...next.childNodes);
          }

          return `error: ${error?.message}`;
        },
      },
    ),
  ],
});
