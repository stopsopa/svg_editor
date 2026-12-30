/** lz-string has no ESM version, it is loaded with a classic <script> and leaves a global. Typed access to it. */
import type LZStringType from "lz-string";

const { LZString } = globalThis as unknown as { LZString: typeof LZStringType };

export const compress = (text: string): string => LZString.compressToEncodedURIComponent(text);

export const decompress = (text: string): string | null => LZString.decompressFromEncodedURIComponent(text);
