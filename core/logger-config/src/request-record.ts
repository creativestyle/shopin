/** What the request metrics know of one incoming request while it runs. */
export interface RequestRecord {
  startedAt: number;
  /** The route's pattern (`/product/:slug`), never the path. */
  route?: string;
  degraded?: boolean;
}

// On globalThis: a bundler may load this module more than once in one process
const MARKER = Symbol.for("shopin.markDegraded");
const shared = globalThis as { [MARKER]?: () => void };

/** What `markDegraded` calls while metrics are on; `undefined` switches it off. */
export function setDegradedMarker(marker: (() => void) | undefined): void {
  shared[MARKER] = marker;
}

/**
 * Call it where a failure is caught and the request is answered with fallback or empty content: the request then
 * counts in the error rate although its status is a success. Does nothing while metrics are off.
 */
export function markDegraded(): void {
  shared[MARKER]?.();
}
