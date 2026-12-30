/**
 * Lib of the "setup smoke test" case study. It has no real job in the editor:
 * it exists so that one *.lib.ts file is imported both by a browser page (smoke.ts, through the
 * transpiled smoke.lib.js) and by a node test (smoke.lib.test.ts, directly as .ts) - proving that
 * the same source works in both worlds, which every other lib of the project relies on.
 */

export type RoundTrip = { compress: (value: string) => string; decompress: (value: string) => string | null };

/**
 * Pure: compresses and decompresses given text with injected functions and reports if it survived.
 * Functions are injected because lz-string cannot be imported in the browser (it ships no ESM),
 * the same way urlstate lib will receive them (PLAN.md section 2, "Third-party packages").
 */
export function roundTrip(text: string, codec: RoundTrip): { compressed: string; ok: boolean } {
  const compressed = codec.compress(text);

  const restored = codec.decompress(compressed);

  return { compressed, ok: restored === text };
}

/**
 * Pure: the smallest possible calculation, to have something to assert on.
 */
export function add(a: number, b: number): number {
  return a + b;
}
