/**
 * History: the only undo / redo of the document, shared by the canvas and the source pane (PLAN.md section 4.3).
 *
 * Why one: the source editor has an undo stack of its own. A second one for the canvas would make undo mean
 * different things depending on where the focus is, and after one canvas edit the two would disagree.
 * So the undo of the source editor is switched off and both panes use this one.
 *
 * A step is a snapshot of the serialised svg text. What makes a step is decided by the caller:
 *   canvas : one finished gesture (a whole drag is one step, not one per frame)
 *   source : a burst of typing. Steps recorded with the same "group" within typingPauseMs of each other
 *            are merged into one - the snapshot of the burst is replaced, no new step is added
 * Only valid documents are recorded (invalid text never reaches the document, so it never gets here).
 * Applying a snapshot (undo / redo) is done by the caller and must not be recorded again.
 *
 * Pure lib, no DOM, time is passed in: tested in node (history.lib.test.ts).
 * Lib-only module: it is shown working in the editor and on the document case study.
 *
 * Usage:
 *
 *   const history = createHistory({ limit: 200, typingPauseMs: 600 });
 *   history.reset(initialText);
 *   history.record(textAfterDrag);
 *   history.record(textWhileTyping, { group: "typing", time: performance.now() });
 *   const previous = history.undo();     // text to apply, or null when there is nothing to undo
 */

export type HistoryOptions = { limit: number; typingPauseMs: number };

export type RecordOptions = {
  // steps with the same group close in time are merged (typing)
  group?: string;
  // milliseconds, any monotonic clock. Needed only together with group
  time?: number;
};

export type History = {
  // forgets everything and starts from given text (a document was loaded)
  reset: (text: string) => void;
  // records a new state. Returns false when the text equals the current one (nothing happened)
  record: (text: string, options?: RecordOptions) => boolean;
  // steps back and returns the text to apply, null when at the beginning
  undo: () => string | null;
  // steps forward and returns the text to apply, null when at the end
  redo: () => string | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  // text of the current step, null before reset / first record
  current: () => string | null;
  // number of steps kept and position of the current one (0 based)
  size: () => number;
  position: () => number;
};

type Step = { text: string; group: string | undefined; time: number | undefined };

export function createHistory(options: HistoryOptions): History {
  let steps: Step[] = [];

  let index = -1;

  // after undo / redo the next typing starts a step of its own, even inside the pause
  let sealed = true;

  return {
    reset: (text) => {
      steps = [{ text, group: undefined, time: undefined }];

      index = 0;

      sealed = true;
    },
    record: (text, record = {}) => {
      if (index >= 0 && steps[index].text === text) {
        return false;
      }

      const top = index >= 0 ? steps[index] : undefined;

      const merge =
        !sealed &&
        top !== undefined &&
        // the very first state is never overwritten: there has to be something to return to
        index > 0 &&
        record.group !== undefined &&
        top.group === record.group &&
        record.time !== undefined &&
        top.time !== undefined &&
        record.time - top.time <= options.typingPauseMs;

      // a new state after undo: what could be redone is gone
      steps = steps.slice(0, index + 1);

      if (merge) {
        steps[index] = { text, group: record.group, time: record.time };
      } else {
        steps.push({ text, group: record.group, time: record.time });

        index += 1;
      }

      const overflow = steps.length - Math.max(2, options.limit);

      if (overflow > 0) {
        steps = steps.slice(overflow);

        index -= overflow;
      }

      sealed = false;

      return true;
    },
    undo: () => {
      if (index <= 0) {
        return null;
      }

      index -= 1;

      sealed = true;

      return steps[index].text;
    },
    redo: () => {
      if (index < 0 || index >= steps.length - 1) {
        return null;
      }

      index += 1;

      sealed = true;

      return steps[index].text;
    },
    canUndo: () => index > 0,
    canRedo: () => index >= 0 && index < steps.length - 1,
    current: () => (index >= 0 ? steps[index].text : null),
    size: () => steps.length,
    position: () => index,
  };
}
