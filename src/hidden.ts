/** Asks the server which objects a maintainer has hidden. Without an answer, the page stays as it was built. */
export async function hiddenObjects(): Promise<ReadonlySet<string>> {
  try {
    const answer = await fetch('/api/hidden', { signal: AbortSignal.timeout(5000) });
    const { objects } = (await answer.json()) as { objects?: unknown };
    return new Set(Array.isArray(objects) ? (objects as string[]) : []);
  } catch {
    return new Set();
  }
}
