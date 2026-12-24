/** The function of the hosting: the whole server part (`tools/hosting/output.ts` packs it into one file). */
import { waitUntil } from '@vercel/functions';
import { nodeHandler } from './node.ts';
import { startApp } from './start.ts';

export default nodeHandler(startApp(process.env), waitUntil);
