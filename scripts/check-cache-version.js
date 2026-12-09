// Fails when a file the service worker caches has changed since <base> but
// VERSION in sw.js has not. Without a new VERSION, returning visitors keep
// the old files from their cache and never see the update.
//
// Usage: node scripts/check-cache-version.js <base-ref>
// CI runs it against origin/gh-pages, the version that is live now.
import { execFileSync } from 'node:child_process';

const base = process.argv[2];
if (!base) {
  console.error('Usage: node scripts/check-cache-version.js <base-ref>');
  process.exit(2);
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};

if (tryGit('rev-parse', '--verify', '--quiet', `${base}^{commit}`) === null) {
  console.log(`${base} does not exist yet, so there is nothing to compare with.`);
  process.exit(0);
}

const versionOf = (source) => source?.match(/const VERSION = '([^']+)'/)?.[1] ?? null;
const filesOf = (source) =>
  [...source.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1] || 'index.html');

const headSw = git('show', 'HEAD:sw.js');
const baseSw = tryGit('show', `${base}:sw.js`);
const headVersion = versionOf(headSw);
const baseVersion = versionOf(baseSw);

const changed = [...new Set(filesOf(headSw))].filter(
  (file) => tryGit('rev-parse', `HEAD:${file}`) !== tryGit('rev-parse', `${base}:${file}`),
);

if (changed.length === 0) {
  console.log(`No cached file changed since ${base}.`);
} else if (headVersion === baseVersion) {
  console.error(`These cached files changed since ${base}, but VERSION in sw.js is still '${headVersion}':`);
  for (const file of changed) console.error(`  ${file}`);
  console.error('Change VERSION in sw.js so returning visitors get the new files.');
  process.exit(1);
} else {
  console.log(`${changed.length} cached file(s) changed and VERSION went from '${baseVersion}' to '${headVersion}'.`);
}
