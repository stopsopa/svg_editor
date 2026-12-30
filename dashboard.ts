/**
 * Page script of dashboard.html - entry point to all case studies, so none of them gets lost
 * as their number grows. Everything is rendered from the registry in casestudies.ts, no link is written by hand.
 *
 * What it shows:
 *   1. link to the main editor and progress (done / all)
 *   2. filters: text, group, status - state kept in the url (queryparams), so a filtered view can be linked
 *   3. cards of case studies grouped as in PLAN.md section 4, in build order
 *   4. lib-only modules (no page) with link to the case study which demonstrates them
 */
import { caseStudies, filterCaseStudies, groups, statuses } from "./casestudies.ts";
import type { CaseStudy, CaseStudyGroup, CaseStudyStatus } from "./casestudies.ts";
import { boot, el } from "./common.ts";
import { createQueryParams } from "./queryparams/core/queryParams.ts";
import { createLocationStore } from "./queryparams/core/locationStore.ts";

const qp = createQueryParams({
  text: {
    default: "",
    key: "t",
    fastChanging: true,
    encode: (value) => value,
    decode: (value) => value,
  },
  group: {
    default: "all" as CaseStudyGroup | "all",
    key: "g",
    encode: (value) => value,
    decode: (value) => {
      const found = groups.find((group) => group === value);

      return found === undefined ? "all" : found;
    },
  },
  status: {
    default: "all" as CaseStudyStatus | "all",
    key: "s",
    encode: (value) => value,
    decode: (value) => {
      const found = statuses.find((status) => status === value);

      return found === undefined ? "all" : found;
    },
  },
});

function card(item: CaseStudy): HTMLElement {
  const hasPage = item.status !== "todo";

  const children: (Node | string)[] = [
    el("div", { class: "dashboard-card-head" }, [
      el("h3", {}, [item.title]),
      el("span", { class: "badge", "data-status": item.status, "data-testid": `dashboard-status-${item.slug}` }, [
        item.status,
      ]),
    ]),
    el("div", { class: "dashboard-card-phase" }, [`P${item.phase} · ${item.slug}`]),
    el("p", {}, [item.description]),
  ];

  if (item.errors.length > 0) {
    const chips = item.errors.map((error) => {
      if (hasPage) {
        return el(
          "a",
          {
            class: "chip",
            href: `./${item.slug}.html#${error.id}`,
            "data-testid": `dashboard-error-${item.slug}-${error.id}`,
            "aria-label": `${error.id}: ${error.title}`,
          },
          [error.id],
        );
      }

      return el("span", { class: "chip", "aria-label": `${error.id}: ${error.title}` }, [error.id]);
    });

    children.push(el("div", {}, chips));
  }

  if (hasPage) {
    children.push(
      el("div", {}, [
        el("a", { class: "gcp-css gcp-small", href: `./${item.slug}.html`, "data-testid": `dashboard-open-${item.slug}` }, [
          "open",
        ]),
      ]),
    );
  }

  return el("article", { class: "dashboard-card", "data-testid": `dashboard-card-${item.slug}` }, children);
}

function option(value: string, label: string): HTMLElement {
  return el("option", { value }, [label]);
}

boot("dashboard", () => {
  const store = createLocationStore(qp);

  const main = document.querySelector('[data-testid="dashboard"]') as HTMLElement;

  const pages = caseStudies.filter((item) => item.kind === "case study");

  const libOnly = caseStudies.filter((item) => item.kind === "lib-only");

  const done = caseStudies.filter((item) => item.status === "done").length;

  const text = el("input", {
    type: "search",
    id: "filter-text",
    placeholder: " ",
    "data-testid": "dashboard-filter-text",
  }) as HTMLInputElement;

  const group = el("select", { id: "filter-group", "data-testid": "dashboard-filter-group" }, [
    option("all", "all groups"),
    ...groups.map((name) => option(name, name)),
  ]) as HTMLSelectElement;

  const status = el("select", { id: "filter-status", "data-testid": "dashboard-filter-status" }, [
    option("all", "all statuses"),
    ...statuses.map((name) => option(name, name)),
  ]) as HTMLSelectElement;

  const cards = el("div", { "data-testid": "dashboard-groups" });

  main.replaceChildren(
    el("div", { class: "dashboard-top" }, [
      el("a", { class: "gcp-css", href: "./index.html", "data-testid": "dashboard-open-editor" }, ["Open SVG editor"]),
      el("span", { class: "dashboard-progress", "data-testid": "dashboard-progress" }, [
        `progress: ${done} / ${caseStudies.length} done`,
      ]),
    ]),
    el("form", { class: "gcp-css dashboard-filters", "data-testid": "dashboard-filters" }, [
      el("div", { class: "input-wrapper" }, [text, el("label", { for: "filter-text" }, ["Filter case studies"])]),
      el("div", { class: "input-wrapper" }, [group, el("label", { for: "filter-group" }, ["Group"])]),
      el("div", { class: "input-wrapper" }, [status, el("label", { for: "filter-status" }, ["Status"])]),
    ]),
    cards,
    el("h2", { class: "dashboard-group-title" }, ["lib-only (no page)"]),
    el(
      "ul",
      { class: "dashboard-libonly", "data-testid": "dashboard-libonly" },
      libOnly.map((item) =>
        el("li", { "data-testid": `dashboard-libonly-${item.slug}` }, [
          el("code", {}, [item.slug]),
          ` - ${item.description} Shown in: ${item.shownIn}. `,
          el("span", { class: "badge", "data-status": item.status }, [item.status]),
        ]),
      ),
    ),
  );

  function render(): void {
    const params = store.getParams();

    if (text.value !== params.text) {
      text.value = params.text;
    }

    group.value = params.group;

    status.value = params.status;

    const visible = filterCaseStudies(pages, params);

    const sections: Node[] = [];

    for (const name of groups) {
      const inGroup = visible.filter((item) => item.group === name);

      if (inGroup.length > 0) {
        sections.push(el("h2", { class: "dashboard-group-title" }, [name]));

        sections.push(el("div", { class: "dashboard-cards" }, inGroup.map(card)));
      }
    }

    if (sections.length === 0) {
      sections.push(el("div", { class: "dashboard-empty", "data-testid": "dashboard-empty" }, ["Nothing matches the filter."]));
    }

    cards.replaceChildren(...sections);

    cards.setAttribute("data-count", String(visible.length));
  }

  store.subscribe(render);

  render();

  text.addEventListener("input", () => store.setParam("text", text.value));

  group.addEventListener("change", () => store.setParam("group", group.value as CaseStudyGroup | "all"));

  status.addEventListener("change", () => store.setParam("status", status.value as CaseStudyStatus | "all"));

  const form = main.querySelector("form") as HTMLFormElement;

  form.addEventListener("submit", (event) => event.preventDefault());
});
