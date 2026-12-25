import { KINDS, type ModelKind } from 'your-map-your-rules/tools/object-check';
import type { MessageKey } from './i18n.ts';

/** The words for each kind of the standard. A kind that the engine adds is a type error here, until it has its words. */
export const KIND_TEXT: Readonly<Record<ModelKind, MessageKey>> = {
  bench: 'kindBench',
  'street-lamp': 'kindStreetLamp',
  'traffic-light': 'kindTrafficLight',
  'street-furniture': 'kindStreetFurniture',
  'bus-stop': 'kindBusStop',
  fountain: 'kindFountain',
  playground: 'kindPlayground',
  garden: 'kindGarden',
  animal: 'kindAnimal',
  structure: 'kindStructure',
  landmark: 'kindLandmark',
  vehicle: 'kindVehicle',
  other: 'kindOther',
};
/** What the workshop asks for: real things. A vehicle of the game has an invented name and stands nowhere, so it is not one of them. */
export const OFFERED_KINDS = (Object.keys(KINDS) as ModelKind[]).filter((kind) => kind !== 'vehicle');
export const isKindName = (value: string): value is ModelKind => Object.hasOwn(KIND_TEXT, value);
/** Short, as a name in a list. */
export const KIND_NAME: Readonly<Record<ModelKind, MessageKey>> = {
  ...KIND_TEXT,
  'street-furniture': 'kindStreetFurnitureShort',
  structure: 'kindStructureShort',
  landmark: 'kindLandmarkShort',
};
