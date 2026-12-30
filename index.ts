/**
 * The central, final script of the svg editor (index.html).
 * It is only glue: loads the *.lib.ts modules which were each built and tested on their own
 * case study page and wires them into the editor. It owns no geometry or editing logic of its own
 * (PLAN.md section 1.4) - anything complicated found growing here is moved out into a lib with tests.
 *
 * State: nothing is wired in yet, libs arrive one by one in the order of PLAN.md section 9.
 */
import { boot } from "./common.ts";

boot("index", () => {});
