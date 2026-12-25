/** The checked zip on its way from "Make an object" to "My objects", also over a sign-in. It stays in this browser: only the person sends it. */
const NAME = 'checked-zip';
const TIME = 'x-kept-at';
/** Long enough for a sign-in. */
const KEPT_MS = 60 * 60 * 1000;

export async function keepZip(file: Blob): Promise<void> {
  const kept = await caches.open(NAME);
  await kept.put(`/${NAME}`, new Response(file, { headers: { [TIME]: String(Date.now()) } }));
}
export async function forgetZip(): Promise<void> {
  await caches.delete(NAME).catch(() => false);
}
/** Undefined when there is none, or when the browser keeps nothing: then the person chooses the file again. */
export async function keptZip(): Promise<File | undefined> {
  try {
    const found = await caches.match(`/${NAME}`, { cacheName: NAME });
    if (!found) return undefined;
    if (Date.now() - Number(found.headers.get(TIME)) < KEPT_MS) return new File([await found.blob()], 'object.zip');
  } catch {
    return undefined;
  }
  await forgetZip();
  return undefined;
}
