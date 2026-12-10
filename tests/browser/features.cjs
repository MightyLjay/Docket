// Checks for the features built on the board's history, in Chromium: time
// travel, flow insights, syncing two devices (by file and by a direct link),
// share links, protected exports, saving to a file, and the assistant (with a
// stand-in for the browser's built-in model, and a stand-in Claude API).
// Each browser context is a separate device with its own storage.
// Run through run.js, or: node features.cjs <url> <outdir>
const { chromium } = require('playwright');
const fs = require('fs');
const [,, url, out] = process.argv;

const results = [];
const problems = [];
function check(name, ok, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
async function step(name, fn) {
  try { await fn(); } catch (error) { results.push(`FAIL  ${name}  (threw: ${String(error.message).split('\n')[0]})`); }
}
function watch(page, label) {
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[${label}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
}
const settle = (page, ms = 250) => page.waitForTimeout(ms);
const titles = (page) => page.evaluate(() => [...document.querySelectorAll('.card:not([hidden]) .card__title')].map((t) => t.textContent));
const toastText = (page) => page.evaluate(() => document.querySelector('.toast__text')?.textContent || '');
const cardBody = (page, title) => page.locator('.card__body', { has: page.locator('.card__title', { hasText: title }) }).first();

async function addCard(page, title) {
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.click('#new-card');
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await settle(page, 200);
}

async function moveRight(page, title) {
  await cardBody(page, title).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await settle(page, 250);
}

/** A stand-in for the browser's built-in model (the Prompt API). */
function fakeModel() {
  globalThis.__prompts = [];
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async (text, options = {}) => {
        globalThis.__prompts.push({ text, constrained: Boolean(options.responseConstraint) });
        if (text.includes('Break this task')) return JSON.stringify({ steps: ['Draft the outline', 'Write the intro', 'Ask Sam to review'] });
        if (text.includes('Turn the text below')) return JSON.stringify({ cards: [{ title: 'Book the venue', notes: '' }, { title: 'Send invites', notes: 'By Friday' }, { title: 'Write the agenda', notes: 'Sam' }] });
        return 'Two cards are in progress. “Open Under the hood” has been there longest.';
      },
      destroy() {},
    }),
  };
}

/** Opens Under the hood unless it is open already. */
async function openHood(page) {
  if (await page.locator('#hood').isVisible()) return;
  await page.click('#hood-toggle');
  await page.waitForSelector('#hood', { state: 'visible' });
}

(async () => {
  const browser = await chromium.launch();
  const newDevice = async (label, options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...options });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    const page = await context.newPage();
    watch(page, label);
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('.card');
    await settle(page, 500);
    return { context, page };
  };

  const { context: ctxA, page: a } = await newDevice('A');

  /* ---------- Time travel ---------- */
  await step('time travel', async () => {
    await addCard(a, 'Travel one');
    await addCard(a, 'Travel two');
    await moveRight(a, 'Travel one');
    await a.locator('body').click({ position: { x: 5, y: 300 } });
    await a.keyboard.press('h');
    await settle(a, 300);
    check('H opens the time bar', await a.locator('#travel').isVisible());
    check('the slider has focus', (await a.evaluate(() => document.activeElement.id)) === 'travel-range');
    const max = Number(await a.locator('#travel-range').getAttribute('max'));
    check('the slider covers every change, plus the start', max === 4, String(max));
    check('Restore is off at the present', await a.locator('[data-travel="restore"]').isDisabled());
    await a.keyboard.press('ArrowLeft');
    await settle(a, 300);
    const what = await a.locator('[data-travel="what"]').textContent();
    check('stepping back names the change', what.startsWith('Added “Travel two”'), what);
    check('stepping back shows the board before the move', (await a.evaluate(() => [...document.querySelectorAll('.column')][0].textContent.includes('Travel one'))));
    await a.keyboard.press('Home');
    await settle(a, 300);
    check('the first step is the sample board', !(await titles(a)).includes('Travel one') && (await a.locator('.card').count()) === 6);
    check('the band says you are viewing the past', await a.locator('.status__item--past').isVisible() && await a.locator('#status-saved').isHidden());
    check('aria-valuetext describes the step', /^Step 1 of 4\. The start\./.test(await a.locator('#travel-range').getAttribute('aria-valuetext')));
    await a.screenshot({ path: `${out}/travel.png` });
    await a.keyboard.press('n');
    await settle(a, 200);
    check('no editing while travelling', (await a.locator('form.composer:not([hidden])').count()) === 0);
    await a.keyboard.press('End');
    await a.keyboard.press('ArrowLeft');
    await a.keyboard.press('ArrowLeft');
    await settle(a, 200);
    await a.click('[data-travel="restore"]');
    await settle(a, 400);
    check('restore leaves time travel', await a.locator('#travel').isHidden());
    check('restore brings back that version', (await titles(a)).includes('Travel one') && !(await titles(a)).includes('Travel two'), (await titles(a)).join(' | '));
    check('restore offers Undo', (await toastText(a)) === 'The board is back to that version.');
    await a.click('.toast__action');
    await settle(a, 400);
    check('Undo after restore brings the present back', (await titles(a)).includes('Travel two'));
    await a.keyboard.press('h');
    await a.click('[data-travel="play"]');
    await a.waitForFunction(() => document.querySelector('#travel-range').value === document.querySelector('#travel-range').max, null, { timeout: 8000 });
    check('Play replays to the present', true);
    await a.click('[data-travel="done"]');
    await settle(a, 200);
    check('Back to now closes the bar and returns focus to History', (await a.locator('#travel').isHidden()) && (await a.evaluate(() => document.activeElement.id)) === 'history-toggle');
    // Escape leaves time travel even when focus is on the board, not in the bar.
    await a.keyboard.press('h');
    await settle(a, 200);
    await a.locator('.card__body').first().focus();
    await a.keyboard.press('Escape');
    await settle(a, 200);
    check('Escape on the board leaves time travel', await a.locator('#travel').isHidden());
  });

  /* ---------- Insights ---------- */
  await step('insights', async () => {
    await moveRight(a, 'Travel one');
    await a.click('#history-toggle');
    await settle(a, 500);
    check('History opens', await a.locator('#history').isVisible());
    const stats = await a.evaluate(() => [...document.querySelectorAll('#history .stat')].map((s) => s.querySelector('dt').textContent + (s.querySelector('dd .sr-only')?.textContent ?? s.querySelector('dd').textContent)));
    check('three figures', stats.length === 3, stats.join(' | '));
    check('one card finished in the last 14 days', stats[0] === 'Finished, 14 days1', stats[0]);
    check('the finished-per-day chart is drawn', (await a.locator('#history .chart svg').count()) === 1);
    check('it has a table view', (await a.locator('#history details.table-view').count()) === 1);
    // A board with one day of history has nothing to plot over time yet, so it says so.
    check('the column chart explains it fills in from tomorrow', /fills in from tomorrow/.test(await a.locator('#history [aria-labelledby="insights-flow"]').textContent()));
    check('time in each column lists every column', (await a.locator('#history .bars li').count()) === 3);
    await a.hover('#history .chart__hit >> nth=13');
    await settle(a, 100);
    check('hovering a day shows a tooltip', (await a.locator('#history .chart__tip:not([hidden])').count()) === 1);
    await a.screenshot({ path: `${out}/history-panel.png` });
    await openHood(a);
    await settle(a, 200);
    check('opening another panel closes History', (await a.locator('#history').isHidden()) && (await a.locator('#hood').isVisible()));
    await a.click('#hood [data-action="close"]');
  });

  /* ---------- Sync by file ---------- */
  const { context: ctxB, page: b } = await newDevice('B');
  await step('sync file', async () => {
    await addCard(b, 'Made on B');
    await openHood(a);
    await settle(a, 300);
    const [download] = await Promise.all([a.waitForEvent('download'), a.click('[data-action="sync-save"]')]);
    const path = `${out}/${download.suggestedFilename()}`;
    await download.saveAs(path);
    const file = JSON.parse(fs.readFileSync(path, 'utf8'));
    check('sync file holds the history', file.format === 'docket-sync' && file.ops.length >= 6, `${file.ops.length} ops`);
    await openHood(b);
    await settle(b, 300);
    await b.setInputFiles('#hood input[data-file="sync"]', path);
    await settle(b, 600);
    const bTitles = await titles(b);
    check('B keeps its own card and gains A\'s', bTitles.includes('Made on B') && bTitles.includes('Travel one') && bTitles.includes('Travel two'), bTitles.join(' | '));
    check('merge toast', (await toastText(b)).startsWith('Merged '), await toastText(b));
    const row = await b.evaluate(() => document.querySelector('[data-journal] tr')?.textContent || '');
    check('the journal records the sync', row.includes('Synced'), row);
    // And back the other way: both devices end with the same board.
    const [back] = await Promise.all([b.waitForEvent('download'), b.click('[data-action="sync-save"]')]);
    const backPath = `${out}/b-${back.suggestedFilename()}`;
    await back.saveAs(backPath);
    await a.setInputFiles('#hood input[data-file="sync"]', backPath);
    await settle(a, 600);
    const boardOf = (page) => page.evaluate(() => [...document.querySelectorAll('.column')].map((c) => [...c.querySelectorAll('.card__title')].map((t) => t.textContent).join(',')).join(' / '));
    check('both devices converge on the same board', (await boardOf(a)) === (await boardOf(b)), `${await boardOf(a)} || ${await boardOf(b)}`);
    await b.setInputFiles('#hood input[data-file="sync"]', backPath);
    await settle(b, 400);
    check('merging the same file twice changes nothing', (await toastText(b)).startsWith('Nothing new'), await toastText(b));
    await a.click('#hood [data-action="close"]');
    await b.click('#hood [data-action="close"]');
  });

  /* ---------- Live link ---------- */
  await step('live link', async () => {
    await openHood(a);
    await a.click('[data-action="link"]');
    await settle(a, 200);
    check('the link dialog opens', await a.locator('#dialog').isVisible());
    await a.click('#dialog button[value="host"]');
    await a.waitForSelector('#dialog .qr svg', { timeout: 8000 });
    check('a QR code is shown', (await a.locator('#dialog .qr svg path').count()) === 1);
    await a.screenshot({ path: `${out}/link-dialog.png` });
    const offer = await a.locator('#dialog textarea[readonly]').inputValue();
    check('the code is a link to Docket', offer.includes('#link=DK1'), `${offer.length} characters`);
    // B opens the link the way a phone camera would.
    await b.goto(offer);
    await b.waitForSelector('#dialog .qr svg', { timeout: 10000 });
    check('opening the link on B shows a reply', true);
    const reply = await b.locator('#dialog textarea[readonly]').inputValue();
    check('the address no longer holds the code', !b.url().includes('#link='));
    await a.fill('#link-reply', reply);
    await a.click('#dialog button[value="connect"]');
    await a.waitForFunction(() => document.querySelector('#dialog .dialog__body')?.textContent.startsWith('Linked to'), null, { timeout: 20000 });
    await b.waitForFunction(() => document.querySelector('#dialog .dialog__body')?.textContent.startsWith('Linked to'), null, { timeout: 20000 });
    check('both devices say they are linked', true);
    await a.click('#dialog button[value="ok"]');
    await b.click('#dialog button[value="ok"]');
    await addCard(a, 'Live from A');
    await b.waitForFunction(() => [...document.querySelectorAll('.card__title')].some((t) => t.textContent === 'Live from A'), null, { timeout: 8000 });
    check('a card added on A appears on B', true);
    await moveRight(b, 'Live from A');
    await a.waitForFunction(() => [...document.querySelectorAll('.column')][1].textContent.includes('Live from A'), null, { timeout: 8000 });
    check('a move on B appears on A', true);
    const fact = await a.locator('[data-fact="link"]').textContent();
    check('Under the hood shows the link', fact.startsWith('Linked to device'), fact);
  });
  await ctxB.close();

  /* ---------- Different boards ---------- */
  await step('unrelated history', async () => {
    const { context, page: c } = await newDevice('C');
    const foreign = { format: 'docket-sync', version: 1, device: 'ZZZZ', ops: [{ id: 'genesis:other', clock: 0, device: '', action: { type: 'board/replace', reason: 'genesis', at: 0, board: { title: 'Other board', columns: [{ id: 'x', title: 'Only', cardIds: ['y'] }], cards: { y: { id: 'y', title: 'Foreign card', notes: '', createdAt: 0, updatedAt: 0 } } } } }] };
    fs.writeFileSync(`${out}/foreign-sync.json`, JSON.stringify(foreign));
    await openHood(c);
    await c.setInputFiles('#hood input[data-file="sync"]', `${out}/foreign-sync.json`);
    await c.waitForSelector('#dialog[open]');
    check('a board with another history asks first', (await c.locator('#dialog-title').textContent()) === 'Different boards');
    await c.click('#dialog button[value="ok"]');
    await settle(c, 500);
    check('replacing takes the other board', (await titles(c)).join() === 'Foreign card');
    await c.click('.toast__action');
    await settle(c, 500);
    check('Undo brings the earlier board back', (await c.locator('.card').count()) === 6);
    await context.close();
  });

  /* ---------- Share link ---------- */
  await step('share link', async () => {
    await openHood(a);
    await a.click('#hood [data-action="share"]').catch(async () => { await openHood(a); await a.click('#hood [data-action="share"]'); });
    await settle(a, 300);
    const link = await a.evaluate(() => navigator.clipboard.readText());
    check('the share link holds the board', /#board=z[A-Za-z0-9_-]+$/.test(link), `${link.length} characters`);
    const { context, page: d } = await newDevice('D');
    await d.goto(link);
    await d.waitForSelector('#dialog[open]');
    check('opening it asks before replacing', (await d.locator('#dialog-title').textContent()) === 'Open a shared board');
    await d.click('#dialog button[value="ok"]');
    await settle(d, 400);
    check('the shared board opens', (await titles(d)).includes('Live from A'));
    check('the address is cleared', !d.url().includes('#board='));
    await context.close();
  });

  /* ---------- Protected export ---------- */
  await step('protected export', async () => {
    await a.check('[data-option="encrypt"]');
    await a.click('#hood [data-action="export"]');
    await a.waitForSelector('#dialog[open]');
    await a.fill('#pass-1', 'correct horse');
    await a.fill('#pass-2', 'correct horse battery');
    await a.click('#dialog button[value="ok"]');
    check('mismatched passphrases are refused', (await a.locator('#pass-error').textContent()) === 'The two passphrases are different.');
    await a.fill('#pass-2', 'correct horse');
    const [download] = await Promise.all([a.waitForEvent('download'), a.click('#dialog button[value="ok"]')]);
    const path = `${out}/${download.suggestedFilename()}`;
    await download.saveAs(path);
    const text = fs.readFileSync(path, 'utf8');
    const file = JSON.parse(text);
    check('the file is encrypted', file.format === 'docket-encrypted' && file.cipher.name === 'AES-GCM' && !text.includes('Live from A'), download.suggestedFilename());
    await a.uncheck('[data-option="encrypt"]');
    const { context, page: e } = await newDevice('E');
    await openHood(e);
    await e.setInputFiles('#hood input[data-file="import"]', path);
    await e.waitForSelector('#dialog[open]');
    await e.fill('#pass-1', 'wrong passphrase');
    await e.click('#dialog button[value="ok"]');
    await settle(e, 1500);
    check('a wrong passphrase is refused', (await toastText(e)) === 'That passphrase does not open this file.', await toastText(e));
    await e.waitForSelector('#dialog[open]');
    await e.fill('#pass-1', 'correct horse');
    await e.click('#dialog button[value="ok"]');
    await settle(e, 1500);
    check('the right passphrase imports it', (await titles(e)).includes('Live from A'));
    await context.close();
    await a.click('#hood [data-action="close"]');
  });

  /* ---------- Saving to a file ---------- */
  await step('save to file', async () => {
    // The real picker needs a person; this one hands over a file in the origin's private file system.
    await a.evaluate(() => {
      globalThis.showSaveFilePicker = async () => (await navigator.storage.getDirectory()).getFileHandle('kept.json', { create: true });
    });
    await a.reload({ waitUntil: 'networkidle' });
    await a.evaluate(() => {
      globalThis.showSaveFilePicker = async () => (await navigator.storage.getDirectory()).getFileHandle('kept.json', { create: true });
    });
    await settle(a, 400);
    // The page decided support at load, before the stand-in existed; this checks the controls by reloading with it in place.
    await a.addInitScript(() => {
      globalThis.showSaveFilePicker = async () => (await navigator.storage.getDirectory()).getFileHandle('kept.json', { create: true });
    });
    await a.reload({ waitUntil: 'networkidle' });
    await settle(a, 500);
    await openHood(a);
    await settle(a, 300);
    check('the file option shows where supported', await a.locator('[data-action="file-pick"]').isVisible());
    await a.click('[data-action="file-pick"]');
    await settle(a, 800);
    await addCard(a, 'Saved to file');
    await settle(a, 900);
    const saved = await a.evaluate(async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('kept.json');
      return (await handle.getFile()).text();
    });
    check('the file follows the board', JSON.parse(saved).board.cards && saved.includes('Saved to file'));
    const fact = await a.locator('[data-fact="file"]').textContent();
    check('Under the hood says where it saves', fact.startsWith('Saving to kept.json after every change'), fact);
    await a.click('[data-action="file-stop"]');
    await a.click('#hood [data-action="close"]');
  });
  await ctxA.close();

  /* ---------- Assistant, on this device ---------- */
  await step('assistant on device', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(fakeModel);
    const f = await context.newPage();
    watch(f, 'F');
    await f.goto(url, { waitUntil: 'networkidle' });
    await f.waitForSelector('.card');
    await settle(f, 400);
    await f.click('#assistant-toggle');
    await settle(f, 300);
    const status = await f.locator('[data-ai="status"]').textContent();
    check('the assistant runs on this device', status.startsWith('Runs on this device'), status);
    await f.fill('#ai-draft', 'Book the venue, send invites by Friday, Sam writes the agenda.');
    await f.click('[data-ai="draft-form"] button[type="submit"]');
    await f.waitForSelector('.ai-card');
    check('three cards are drafted for review', (await f.locator('.ai-card').count()) === 3);
    check('the request asked for structured output', await f.evaluate(() => globalThis.__prompts.at(-1).constrained));
    await f.locator('.ai-card input').nth(2).uncheck();
    await f.screenshot({ path: `${out}/assistant-draft.png` });
    await f.click('[data-ai="draft-result"] .button--primary');
    await settle(f, 400);
    const t = await titles(f);
    check('ticked cards are added', t.includes('Book the venue') && t.includes('Send invites') && !t.includes('Write the agenda'));
    check('one Undo removes them all', (await toastText(f)) === 'Added 2 cards from the assistant.');
    await f.click('#undo');
    await settle(f, 400);
    check('Undo removed both', !(await titles(f)).includes('Book the venue') && !(await titles(f)).includes('Send invites'));
    await f.click('.chip >> nth=1');
    await f.waitForSelector('.ai-answer');
    check('a question gets an answer', (await f.locator('.ai-answer').textContent()).startsWith('Two cards'));
    const prompt = await f.evaluate(() => globalThis.__prompts.at(-1).text);
    check('the question carries the board', prompt.includes('Column "Doing"') && prompt.includes('Open Under the hood'));
    await f.click('#assistant [data-action="close"]');
    await cardBody(f, 'Drag this card to Doing').click();
    await settle(f, 200);
    await f.click('[data-editor="suggest"]');
    await f.waitForFunction(() => document.querySelector('#e-notes').value.includes('- [ ] Ask Sam to review'));
    check('Suggest steps adds a checklist to the notes', true);
    await f.click('form.editor button[type="submit"]');
    await settle(f, 300);
    const progress = await cardBody(f, 'Drag this card to Doing').locator('.card__progress').textContent();
    check('the card shows its checklist progress', progress === '0 of 3 steps done', progress);
    await context.close();
  });

  /* ---------- Assistant, with Claude ---------- */
  await step('assistant with Claude', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    // This browser may have a built-in model of its own; hide it so the
    // assistant has to fall back to Claude.
    await context.addInitScript(() => { delete globalThis.LanguageModel; });
    const g = await context.newPage();
    watch(g, 'G');
    let request = null;
    await context.route('https://api.anthropic.com/v1/messages', async (route) => {
      request = { headers: route.request().headers(), body: JSON.parse(route.request().postData()) };
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
        body: JSON.stringify({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Focus on **Open Under the hood** next.' }] }),
      });
    });
    await g.goto(url, { waitUntil: 'networkidle' });
    await g.waitForSelector('.card');
    await g.click('#assistant-toggle');
    await settle(g, 300);
    check('with no model and no key, the assistant explains', (await g.locator('[data-ai="status"]').textContent()).includes('add a Claude API key'));
    check('the tasks are hidden until it is set up', await g.locator('#ai-draft').isHidden());
    await g.fill('#ai-key', 'sk-ant-test-key');
    await g.click('[data-ai="key-form"] button[type="submit"]');
    await settle(g, 200);
    check('with a key it runs on Claude and says what is sent', (await g.locator('[data-ai="status"]').textContent()).includes('sent to Anthropic'));
    await g.fill('#ai-question', 'What next?');
    await g.press('#ai-question', 'Enter');
    await g.waitForSelector('.ai-answer');
    check('the answer is shown as plain text', (await g.locator('.ai-answer').textContent()) === 'Focus on Open Under the hood next.');
    check('the request uses the key and browser access header', request && request.headers['x-api-key'] === 'sk-ant-test-key' && request.headers['anthropic-dangerous-direct-browser-access'] === 'true');
    check('the request names the model', request && request.body.model === 'claude-opus-5-5', request && request.body.model);
    check('the key is never in the board export', !(await g.evaluate(() => JSON.stringify(localStorage).includes('board'))));
    // On Claude, the card editor says where its Suggest steps request goes.
    await g.click('#assistant [data-action="close"]');
    await g.locator('.card__body').first().click();
    await settle(g, 200);
    const suggest = await g.locator('[data-editor="suggest"]').textContent();
    const note = await g.locator('.editor__assist-note').textContent().catch(() => '');
    check('on Claude, Suggest steps says so before sending', suggest.includes('with Claude') && note.includes('Anthropic'), `${suggest} | ${note}`);
    await g.keyboard.press('Escape');
    await settle(g, 200);
    await g.click('#assistant-toggle');
    await settle(g, 200);
    await g.click('[data-action="forget-key"]');
    await settle(g, 100);
    check('Forget the key removes it', (await g.evaluate(() => localStorage.getItem('docket-ai-key'))) === null);
    await context.close();
  });

  await browser.close();
  console.log(results.join('\n'));
  const failed = results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  const relevant = problems.filter((p) => !p.includes('Failed to load resource'));
  console.log(relevant.length ? `Console problems:\n${relevant.join('\n')}` : 'No console problems');
  if (failed || relevant.length) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
