/**
 * The only list of keyboard shortcuts. The same entries handle the keys and draw the help, so the help can't show
 * a shortcut which doesn't work or miss one which does.
 *
 * Rules:
 *   1. an entry works in one context: "everywhere", "canvas" (any tool) or a tool. The page tells which are active
 *   2. nothing except "everywhere" fires while typing in input, textarea or in the source editor
 *   3. default action of the browser is prevented only when an entry really ran, and such entries are marked
 *   4. two entries with the same keys in overlapping contexts, or keys which browsers never give to a page, are
 *      reported as an error when registering
 *   5. mouse gestures are entries without "run": only for the help
 */
export type Context = "everywhere" | "canvas" | "select" | "node" | "draw";

export type Shortcut = {
  id: string;
  keys: string[]; // "Mod+Shift+Z"; for gestures any description: "Alt+click anchor"
  context: Context;
  action: string;
  explanation?: string;
  overridesBrowser?: boolean;
  /** keys mean something themselves (arrows are directions), config can't change them */
  fixed?: boolean;
  run?: (event: KeyboardEvent) => void;
};

type Combination = { key: string; mod: boolean; ctrl: boolean; alt: boolean; shift: boolean };

/** What is left of KeyboardEvent when only things needed here are taken */
export type KeyLike = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const NEVER = ["Mod+W", "Mod+T", "Mod+N", "Mod+Q", "Mod+R", "Mod+L"];

const SYMBOLS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
};

export function parseKeys(text: string): Combination {
  const parts = text.split("+");

  const key = parts.pop() as string;

  const names = new Set(parts);

  const result = {
    key: key.length === 1 ? key.toLowerCase() : key,
    mod: names.delete("Mod"),
    ctrl: names.delete("Ctrl"),
    alt: names.delete("Alt"),
    shift: names.delete("Shift"),
  };

  if (key === "" || names.size > 0) {
    throw new Error(`shortcut: cannot understand "${text}"`);
  }

  return result;
}

export function matches(text: string, event: KeyLike, mac: boolean): boolean {
  const wanted = parseKeys(text);

  // option changes letters on mac (⌥p = π), then the physical key is what counts
  const physical = event.code.replace(/^(Key|Digit)/, "").toLowerCase();

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  if (key !== wanted.key && !(event.altKey && physical === wanted.key)) {
    return false;
  }

  const mod = mac ? event.metaKey : event.ctrlKey;

  const ctrl = mac ? event.ctrlKey : false;

  // shift is a way of typing "?" on some keyboards and "+" on others
  const shiftMatters = /^([a-z0-9]|.{2,})$/i.test(wanted.key);

  return (
    mod === wanted.mod &&
    ctrl === wanted.ctrl &&
    event.altKey === wanted.alt &&
    (!shiftMatters || event.shiftKey === wanted.shift) &&
    (mac || !event.metaKey)
  );
}

/** "Mod+Shift+Z" -> "⇧⌘Z" on mac, "⌃⇧Z" elsewhere. Works for gestures too: "Alt+click anchor" -> "⌥ click anchor" */
export function display(text: string, mac: boolean): string {
  const parts = text.split("+");

  const key = parts.pop() as string;

  const order = mac ? ["Ctrl", "Alt", "Shift", "Mod"] : ["Mod", "Ctrl", "Alt", "Shift"];

  const symbols: Record<string, string> = { Mod: mac ? "⌘" : "⌃", Ctrl: "⌃", Alt: "⌥", Shift: "⇧" };

  const prefix = order
    .filter((name) => parts.includes(name))
    .map((name) => symbols[name])
    .join("");

  const name = SYMBOLS[key] || (key.length === 1 ? key.toUpperCase() : key);

  return prefix + (prefix !== "" && name.length > 1 && !SYMBOLS[key] ? " " : "") + name;
}

const TOOLS: Context[] = ["select", "node", "draw"];

/** Can both be active at the same moment */
export function overlap(a: Context, b: Context): boolean {
  return a === b || !(TOOLS.includes(a) && TOOLS.includes(b));
}

export type Registry = {
  register: (list: Shortcut[]) => void;
  list: () => Shortcut[];
  /** returns the entry which was run */
  handle: (event: KeyboardEvent) => Shortcut | null;
  /** to call when everything is registered: ids in config which nobody has registered. A typo would be silent */
  unknown: () => string[];
  destroy: () => void;
};

export type RegistryOptions = {
  mac: boolean;
  /** contexts active now, "everywhere" doesn't have to be given */
  active: () => Context[];
  /** keys from config.json, stronger than those given by tools. []: the shortcut is switched off */
  keys?: Record<string, string[]>;
  /** element on which keys are listened to, usually document */
  target?: EventTarget;
};

export function createShortcuts({ mac, active, keys: chosen = {}, target }: RegistryOptions): Registry {
  const entries: Shortcut[] = [];

  function register(list: Shortcut[]): void {
    for (const given of list) {
      // gestures of the mouse are only described, changing their text would not change them
      const entry =
        given.run && !given.fixed && Object.hasOwn(chosen, given.id) ? { ...given, keys: chosen[given.id] } : given;

      if (entries.some((e) => e.id === entry.id)) {
        throw new Error(`shortcut "${entry.id}" is registered twice`);
      }

      if (entry.run) {
        for (const keys of entry.keys) {
          parseKeys(keys);

          if (NEVER.includes(keys)) {
            throw new Error(`shortcut "${entry.id}": browser never gives ${keys} to a page`);
          }

          const other = entries.find((e) => e.run && e.keys.includes(keys) && overlap(e.context, entry.context));

          if (other) {
            throw new Error(`shortcut "${entry.id}": ${keys} is already used by "${other.id}"`);
          }
        }
      }

      entries.push(entry);
    }
  }

  function handle(event: KeyboardEvent): Shortcut | null {
    const typing = isTyping(event);

    const contexts: Context[] = typing ? ["everywhere"] : ["everywhere", ...active()];

    const entry = entries.find(
      (e) => e.run && contexts.includes(e.context) && e.keys.some((keys) => matches(keys, event, mac)),
    );

    if (!entry) {
      return null;
    }

    event.preventDefault();

    // the source editor has its own undo, it must not see the key at all
    event.stopPropagation();

    entry.run?.(event);

    return entry;
  }

  const listener = (event: Event): void => void handle(event as KeyboardEvent);

  // capture: before anything on the page reacts to the key
  target?.addEventListener("keydown", listener, { capture: true });

  return {
    register,
    list: () => [...entries],
    handle,
    unknown: () => Object.keys(chosen).filter((id) => !entries.some((e) => e.id === id && e.run && !e.fixed)),
    destroy: () => target?.removeEventListener("keydown", listener, { capture: true }),
  };
}

function isTyping(event: Event): boolean {
  const element = event.composedPath()[0];

  if (typeof HTMLElement === "undefined" || !(element instanceof HTMLElement)) {
    return false;
  }

  return (
    element.isContentEditable ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLInputElement && !["button", "checkbox", "radio", "submit"].includes(element.type))
  );
}

/** Keys which mean something only while they are held, like space for panning. Here, because nobody else listens to keys */
export function trackHeld(
  target: EventTarget,
  key: string,
  allowed: () => boolean,
  onChange: (held: boolean) => void,
): () => void {
  let held = false;

  const set = (value: boolean): void => {
    if (held !== value) {
      held = value;

      onChange(value);
    }
  };

  const down = (event: Event): void => {
    if ((event as KeyboardEvent).key === key && allowed() && !isTyping(event)) {
      event.preventDefault();

      set(true);
    }
  };

  const up = (event: Event): void => {
    if ((event as KeyboardEvent).key === key) {
      set(false);
    }
  };

  const lost = (): void => set(false);

  target.addEventListener("keydown", down);

  target.addEventListener("keyup", up);

  window.addEventListener("blur", lost);

  return () => {
    target.removeEventListener("keydown", down);

    target.removeEventListener("keyup", up);

    window.removeEventListener("blur", lost);
  };
}

export const isMac = (): boolean => /mac|iphone|ipad/i.test(navigator.platform);
