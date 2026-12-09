// Browser checks for Docket: npm run test:browser
// Starts Docket on a free port, then runs the functional, touch, feature and
// accessibility suites in Chromium, one after another. Each starts from a fresh
// browser profile, so it begins with the sample board.
//
// Needs Playwright with its Chromium and axe-core:
//   npm install
//   npx playwright install chromium
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDocketServer } from '../../scripts/serve.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const suites = ['functional.cjs', 'touch.cjs', 'features.cjs', 'regressions.cjs', 'a11y.cjs'];

const server = createDocketServer();
await new Promise((resolve) => server.listen(0, resolve));
const address = server.address();
const url = `http://localhost:${typeof address === 'object' && address ? address.port : 0}/`;
const out = await mkdtemp(join(tmpdir(), 'docket-browser-'));

const failed = [];
for (const suite of suites) {
  console.log(`\n# ${suite}\n`);
  const code = await new Promise((resolve) => {
    spawn(process.execPath, [join(here, suite), url, out], { stdio: 'inherit' }).on('exit', resolve);
  });
  if (code !== 0) failed.push(suite);
}
server.close();

console.log(`\nScreenshots and exported files: ${out}`);
console.log(failed.length ? `Failed: ${failed.join(', ')}` : `All ${suites.length} suites passed.`);
process.exitCode = failed.length ? 1 : 0;
