import type { ObjectFile } from 'your-map-your-rules/tools/object-check';

export type Country = 'ch';

/** The codes of ISO 3166-1, and xk for Kosovo. Their English names come from the language data of Node. */
const CODES = (
  'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz ' +
  'de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it ' +
  'je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz ' +
  'na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz ' +
  'tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws xk ye yt za zm zw'
).split(' ');

const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (code: string): string => names.of(code.toUpperCase()) ?? code;

const plain = (name: string): string => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('&', 'and').replace(/[^a-z]+/g, ' ').trim();
/** Other ways to write a name. */
const OTHER_NAMES: Readonly<Record<string, string>> = { usa: 'us', 'united states of america': 'us', uk: 'gb', 'great britain': 'gb', england: 'gb', scotland: 'gb', wales: 'gb', 'czech republic': 'cz', turkey: 'tr', 'the netherlands': 'nl' };
const byName = new Map<string, string>([...CODES.map((code) => [plain(countryName(code)), code] as const), ...Object.entries(OTHER_NAMES)]);
/** The code of a country that a person wrote in English, when it is one of the known ones. */
export const countryCode = (name: string): string | undefined => byName.get(plain(name));
/** An object.json has no country. The one that is sure comes from the map of its place. */
export const countryOf = ({ real, place }: Pick<ObjectFile, 'real' | 'place'>): Country | undefined => (real && place?.map === 'lv95' ? 'ch' : undefined);
