/** One version of an object on a page: its 3D view, and its object.json. */
import type { ObjectFile, ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { byId } from './dom.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { send } from './request.ts';
import { openView } from './view.ts';

export interface VersionFile {
  path: string;
  bytes: number;
  url: string;
}
const urlOf = (files: readonly VersionFile[], path: string): string => files.find((file) => file.path === path)?.url ?? '';

export function showModel(name: string, files: readonly VersionFile[]): void {
  const box = byId('preview', HTMLElement);
  box.dataset.model = urlOf(files, 'model.glb');
  box.dataset.label = t('previewLabel', { name: foreign(name) });
  void openView();
}

/** Undefined when one of them cannot be read. */
export async function readFiles(files: readonly VersionFile[]): Promise<Map<string, Uint8Array> | undefined> {
  try {
    const read = await Promise.all(files.map(async ({ path, url }) => {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(path);
      return [path, new Uint8Array(await answer.arrayBuffer())] as const;
    }));
    return new Map(read);
  } catch {
    return undefined;
  }
}

/** Undefined when it cannot be read: the rest of a page works without it. */
export async function readObject(files: readonly VersionFile[]): Promise<ObjectFile | undefined> {
  try {
    const answer = await fetch(urlOf(files, 'object.json'));
    // the server took it only after the check, so the fields are those of the standard
    return answer.ok ? ((await answer.json()) as ObjectFile) : undefined;
  } catch {
    return undefined;
  }
}

/** The place of the newest version of a draft: null when it has none, undefined when that cannot be read. */
export async function lastPlace(id: string): Promise<ObjectPlace | null | undefined> {
  const answer = await send('GET', `/api/draft?id=${encodeURIComponent(id)}`);
  const object = answer.ok ? await readObject(answer.body.files as VersionFile[]) : undefined;
  return object && (object.place ?? null);
}
