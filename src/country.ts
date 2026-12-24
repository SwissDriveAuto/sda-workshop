import type { ObjectFile } from 'your-map-your-rules/tools/object-check';

export type Country = 'ch';
/** An object.json has no country. The one that is sure comes from the map of its place. */
export const countryOf = ({ real, place }: Pick<ObjectFile, 'real' | 'place'>): Country | undefined => (real && place?.map === 'lv95' ? 'ch' : undefined);
