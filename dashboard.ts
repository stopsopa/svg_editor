/**
 * Entry point to all case studies: cards generated from casestudies.ts, filters kept in the url.
 */
import { caseStudies, type CaseStudy } from "./casestudies.ts";
import { byTestId, escapeHtml, startPage } from "./common.ts";
import { createLocationStore } from "./queryparams/core/locationStore.ts";
import { createQueryParams } from "./queryparams/core/queryParams.ts";

const groups = ["foundation", "editing", "path operations"];

const statuses = ["done", "in progress", "todo"];

const oneOf = (allowed: string[]) => (value: string) => (allowed.includes(value) ? value : "all");

const store = createLocationStore(
  createQueryParams({
    text: { default: "", key: "q", fastChanging: true, encode: (v) => v, decode: (v) => v },
    group: { default: "all", key: "g", encode: (v) => v, decode: oneOf(groups) },
    status: { default: "all", key: "s", encode: (v) => v, decode: oneOf(statuses) },
  }),
);

function card({ slug, title, description, phase, status, errors, kind, shownIn }: CaseStudy): string {
  const open = status === "todo" ? "" : `<a class="gcp-css" href="./${slug}.html" data-testid="open-${slug}">open</a>`;

  const chips = errors
    .map((e) => `<a href="./${slug}.html#${e.id}" data-testid="chip-${slug}-${e.id}">${e.id}</a>`)
    .join("");

  const action = kind === "case study" ? open : `library only, shown in <b>${shownIn}</b>`;

  return `
    <article class="dashboard-card" data-status="${status}" data-testid="card-${slug}">
      <h3>${escapeHtml(title)} <span class="badge" data-status="${status}">${status}</span></h3>
      <p>${escapeHtml(description)}</p>
      <div class="chips">${chips}</div>
      <div class="gcp-small">P${phase} ${action}</div>
    </article>`;
}

startPage(null, () => {
  const text = byTestId<HTMLInputElement>("filter-text");

  const group = byTestId<HTMLSelectElement>("filter-group");

  const status = byTestId<HTMLSelectElement>("filter-status");

  const list = byTestId("dashboard-list");

  function render(): void {
    const params = store.getParams();

    if (text.value !== params.text) {
      text.value = params.text;
    }

    group.value = params.group;

    status.value = params.status;

    const words = params.text.toLowerCase();

    const visible = caseStudies.filter(
      (s) =>
        (params.group === "all" || s.group === params.group) &&
        (params.status === "all" || s.status === params.status) &&
        `${s.slug} ${s.title} ${s.description}`.toLowerCase().includes(words),
    );

    list.innerHTML = groups
      .map((name) => [name, visible.filter((s) => s.group === name)] as const)
      .filter(([, items]) => items.length > 0)
      .map(([name, items]) => `<h2>${name}</h2><div class="dashboard-cards">${items.map(card).join("")}</div>`)
      .join("");
  }

  const done = caseStudies.filter((s) => s.status === "done").length;

  byTestId("dashboard-progress").textContent = `${done} / ${caseStudies.length} done`;

  store.subscribe(render);

  render();

  text.addEventListener("input", () => store.setParam("text", text.value));

  group.addEventListener("change", () => store.setParam("group", group.value));

  status.addEventListener("change", () => store.setParam("status", status.value));
});
