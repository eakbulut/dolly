/* Writes src/dolly.min.css, the file the CDN snippet and the site link to.

     npm run build

   Comments are most of dolly.css, so dropping them and the whitespace is
   nearly all there is to win. It never touches the space around + and -,
   which calc() needs, or the one before a colon, which is a descendant
   combinator in a selector. `npm test` fails if the output is stale. */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const minify = (css) => css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/ ?([{};,>]) ?/g, '$1')
  .replace(/: /g, ':')
  .replace(/;}/g, '}')
  .trim();

const at = (p) => new URL(p, import.meta.url);
export const banner = '/* Dolly · usedolly.dev · MIT */\n';
export const build = () => banner + minify(readFileSync(at('../src/dolly.css'), 'utf8')) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(at('../src/dolly.min.css'), build());
}
