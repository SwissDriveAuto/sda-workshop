/** The function of the hosting: the whole server part (`tools/hosting/output.ts` packs it into one file). */
import { waitUntil } from '@vercel/functions';
import { nodeHandler } from './node.ts';
import { startApp } from './start.ts';

/** The ids of the objects of Git: `tools/hosting/output.ts` puts them in. */
declare const SITE_OBJECTS: readonly string[];

export default nodeHandler(startApp(process.env, SITE_OBJECTS), waitUntil);
