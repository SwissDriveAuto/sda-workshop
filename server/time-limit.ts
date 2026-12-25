import { Script } from 'node:vm';

/** Runs `work`, which must not wait for anything, and breaks it off after `ms` with an error, also when it never ends by itself. */
export function limited<T>(work: () => T, ms: number): T {
  const place = globalThis as { limitedWork?: () => T };
  place.limitedWork = work;
  // a timer cannot stop code that never waits; the time limit of a script can
  return new Script('globalThis.limitedWork()').runInThisContext({ timeout: ms }) as T;
}
