// Checks for bugs found in review, so they stay fixed: undo while looking at
// the past, Enter in a dialog, one dialog replacing another, shortcuts behind
// a dialog, edits saved before time travel, messages clear of the time bar,
// the board's name in the past, and two linked devices whose boards began
// differently.
// Run through run.js, or: node regressions.cjs <url> <outdir>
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

async function openHood(page) {
  if (await page.locator('#hood').isVisible()) return;
  await page.click('#hood-toggle');
  await page.waitForSelector('#hood', { state: 'visible' });
}

(async () => {
  const browser = await chromium.launch();
  const newDevice = async (label, viewport = { width: 1280, height: 800 }) => {
    const context = await browser.newContext({ viewport, acceptDownloads: true });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    const page = await context.newPage();
    watch(page, label);
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('.card');
    await settle(page, 400);
    return { context, page };
  };

  const { context: ctxA, page: a } = await newDevice('A');

  await step('undo while looking at the past', async () => {
    await addCard(a, 'Alpha');
    await a.keyboard.press('h');
    await a.waitForSelector('#travel:not([hidden])');
    await a.keyboard.press('Control+z');
    await settle(a, 200);
    check('undo is refused with a message', (await toastText(a)).includes('looking at the past'), await toastText(a));
    await a.click('[data-travel="done"]');
    await settle(a, 200);
    check('the undo step is still there afterwards', await a.locator('#undo').isEnabled());
    await a.click('#undo');
    await settle(a, 300);
    check('and undo then works', !(await titles(a)).includes('Alpha'));
  });

  await step('editing then time travel', async () => {
    await addCard(a, 'Beta');
    await cardBody(a, 'Beta').click();
    await a.fill('.editor textarea[name="notes"]', 'Written before travel');
    await a.locator('.editor [data-editor="delete"]').focus();
    await a.keyboard.press('h');
    await a.waitForSelector('#travel:not([hidden])');
    await a.click('[data-travel="done"]');
    await settle(a, 300);
    const notes = await a.evaluate(() => [...document.querySelectorAll('.card')].find((c) => c.textContent.includes('Beta'))?.querySelector('.card__notes')?.textContent || '');
    check('the notes were saved before the time bar opened', notes.includes('Written before travel'), notes);
  });

  await step('messages and the board name while travelling', async () => {
    await a.click('#board-title');
    await a.keyboard.press('Control+a');
    await a.keyboard.type('Renamed now');
    await a.keyboard.press('Enter');
    await settle(a, 300);
    await a.keyboard.press('h');
    await a.waitForSelector('#travel:not([hidden])');
    await a.keyboard.press('Home');
    await settle(a, 300);
    check('the name is the one the board had then', (await a.locator('#board-title').textContent()) === 'My board', await a.locator('#board-title').textContent());
    await cardBody(a, 'Drag this card').click();
    await a.locator('#travel-range').focus();
    await a.keyboard.press('Control+z');
    await settle(a, 200);
    const [bar, toast] = await Promise.all([a.locator('#travel').boundingBox(), a.locator('.toast').last().boundingBox()]);
    check('a message sits above the time bar, not on it', bar && toast && toast.y + toast.height <= bar.y + 1, JSON.stringify({ bar: bar?.y, toastBottom: toast && toast.y + toast.height }));
    await a.click('[data-travel="done"]');
    await settle(a, 300);
    check('the current name is back', (await a.locator('#board-title').textContent()) === 'Renamed now');
  });

  await step('Enter in the passphrase dialog', async () => {
    await openHood(a);
    await a.check('[data-option="encrypt"]');
    await a.click('#hood [data-action="export"]');
    await a.waitForSelector('#pass-1');
    await a.fill('#pass-1', 'correct horse battery');
    await a.fill('#pass-2', 'correct horse battery');
    const [download] = await Promise.all([a.waitForEvent('download', { timeout: 8000 }), a.press('#pass-2', 'Enter')]);
    check('Enter saves the protected file', download.suggestedFilename().includes('protected'), download.suggestedFilename());
    await a.uncheck('[data-option="encrypt"]');
  });

  await step('shortcuts behind a dialog', async () => {
    const before = await titles(a);
    await a.click('#hood [data-action="link"]');
    await a.waitForSelector('#dialog[open]');
    await a.locator('#dialog [data-dialog-close]').focus();
    await a.keyboard.press('Control+z');
    await a.keyboard.press('h');
    await settle(a, 200);
    check('Ctrl+Z does nothing behind the dialog', JSON.stringify(await titles(a)) === JSON.stringify(before));
    check('H does not start time travel behind the dialog', await a.locator('#travel').isHidden());
    await a.keyboard.press('Escape');
    await settle(a, 200);
    check('the dialog closes', !(await a.locator('#dialog').evaluate((d) => d.open)));
  });

  await step('one dialog replacing another', async () => {
    const result = await a.evaluate(async () => {
      const { openDialog, confirmDialog } = await import('./js/dialog.js');
      const first = openDialog({ heading: 'First', content: ['one'], buttons: [{ label: 'OK', value: 'ok', primary: true }] });
      const second = confirmDialog({ heading: 'Second', text: 'two', yes: 'Yes' });
      const firstResult = await first;
      await new Promise((r) => setTimeout(r, 100));
      const stillOpen = document.getElementById('dialog').open && document.getElementById('dialog-title').textContent;
      document.querySelector('#dialog .button--primary').click();
      return { firstResult, stillOpen, second: await second };
    });
    check('the first dialog hears cancel', result.firstResult === 'cancel', JSON.stringify(result));
    check('the second stays open until answered', result.stillOpen === 'Second');
    check('and gets its own answer', result.second === true);
  });

  await step('a linked device with a different board', async () => {
    const { context, page: e } = await newDevice('E');
    const foreign = { format: 'docket-sync', version: 1, device: 'ZZZZ', ops: [{ id: 'genesis:other', clock: 0, device: '', action: { type: 'board/replace', reason: 'genesis', at: 0, board: { title: 'Other board', columns: [{ id: 'x', title: 'Only', cardIds: ['y'] }], cards: { y: { id: 'y', title: 'Foreign card', notes: '', createdAt: 0, updatedAt: 0 } } } } }] };
    fs.writeFileSync(`${out}/foreign-sync.json`, JSON.stringify(foreign));
    await openHood(e);
    await e.setInputFiles('#hood input[data-file="sync"]', `${out}/foreign-sync.json`);
    await e.waitForSelector('#dialog[open]');
    await e.click('#dialog button[value="ok"]');
    await settle(e, 400);
    check('E starts with a board of its own', (await titles(e)).join() === 'Foreign card');

    await openHood(a);
    await a.click('#hood [data-action="link"]');
    await a.click('#dialog button[value="host"]');
    await a.waitForSelector('#dialog .qr svg', { timeout: 8000 });
    const offer = await a.locator('#dialog textarea[readonly]').inputValue();
    await e.goto(offer);
    await e.waitForSelector('#dialog .qr svg', { timeout: 10000 });
    const reply = await e.locator('#dialog textarea[readonly]').inputValue();
    await a.fill('#link-reply', reply);
    await a.click('#dialog button[value="connect"]');
    await e.waitForFunction(() => document.getElementById('dialog-title')?.textContent === 'Different boards', null, { timeout: 20000 });
    check('E is asked about the different board', true);
    await a.waitForFunction(() => document.querySelector('#dialog .dialog__body')?.textContent.startsWith('Linked to'), null, { timeout: 20000 });
    await a.click('#dialog button[value="ok"]');
    await addCard(a, 'Sent while E decides');
    await settle(e, 800);
    check('nothing from A lands on E before it decides', !(await titles(e)).includes('Sent while E decides'));
    const buttons = await e.locator('#dialog .dialog__actions button').allTextContents();
    check('the question stays on screen as changes arrive', (await e.locator('#dialog-title').textContent()) === 'Different boards' && buttons.includes('Replace this board'), buttons.join(' | '));
    await e.click('#dialog button:has-text("Replace this board")');
    await e.waitForFunction(() => [...document.querySelectorAll('.card__title')].some((t) => t.textContent === 'Sent while E decides'), null, { timeout: 8000 });
    check('taking A\'s board takes what arrived meanwhile too', true);
    check('E\'s old card is gone', !(await titles(e)).includes('Foreign card'));
    check('A never took E\'s card', !(await titles(a)).includes('Foreign card'));
    await addCard(a, 'After E joined');
    await e.waitForFunction(() => [...document.querySelectorAll('.card__title')].some((t) => t.textContent === 'After E joined'), null, { timeout: 8000 });
    check('later changes keep flowing', true);
    const boardOf = (page) => page.evaluate(() => [...document.querySelectorAll('.column')].map((c) => [...c.querySelectorAll('.card__title')].map((t) => t.textContent).join(',')).join(' / '));
    check('both show the same board', (await boardOf(a)) === (await boardOf(e)), `${await boardOf(a)} || ${await boardOf(e)}`);
    check('E cannot undo into its old board', await e.locator('#undo').isDisabled());
    await context.close();
  });

  await step('undo after a merge brings back the other device\'s card', async () => {
    const { context: c1, page: p } = await newDevice('P');
    const { context: c2, page: q } = await newDevice('Q');
    // P makes changes first, so its delete has a higher clock than Q's add.
    await addCard(p, 'P one');
    await addCard(p, 'P two');
    await p.locator('.column').nth(1).locator('.column__menu-button').click();
    await p.locator('.column').nth(1).locator('[data-command="delete"]').click();
    await settle(p, 300);
    // Meanwhile Q adds a card to that column.
    await q.locator('.column').nth(1).locator('.add-card').click();
    await q.keyboard.type('Added on Q');
    await q.keyboard.press('Enter');
    await q.keyboard.press('Escape');
    await settle(q, 300);
    await openHood(q);
    const [download] = await Promise.all([q.waitForEvent('download'), q.click('[data-action="sync-save"]')]);
    const path = `${out}/q-sync.json`;
    await download.saveAs(path);
    await openHood(p);
    await p.setInputFiles('#hood input[data-file="sync"]', path);
    await settle(p, 500);
    await p.click('#hood [data-action="close"]');
    check('after the merge the column is gone, with Q\'s card', !(await titles(p)).includes('Added on Q'));
    await p.locator('.card__body').first().focus();
    await p.keyboard.press('Control+z');
    await settle(p, 500);
    const doing = await p.evaluate(() => [...document.querySelectorAll('.column')][1]?.textContent || '');
    check('undoing the delete brings back the column and Q\'s card', doing.includes('Open Under the hood') && doing.includes('Added on Q'), doing.slice(0, 120));
    await c1.close();
    await c2.close();
  });

  await step('a share link that would expand enormously', async () => {
    const { context, page: f } = await newDevice('F');
    const bomb = await f.evaluate(async () => {
      const { pack } = await import('./js/share.js');
      return pack(JSON.stringify({ format: 'docket', version: 1, board: { title: 'x', columns: [{ id: 'c', title: 'c', cardIds: ['a'] }], cards: { a: { id: 'a', title: 'a', notes: 'x'.repeat(20_000_000) } } } }));
    });
    const start = Date.now();
    await f.goto(`${url}#board=${bomb}`);
    await f.waitForFunction(() => document.querySelector('.toast__text')?.textContent.includes('damaged'), null, { timeout: 10000 });
    check('it is refused quickly, without opening', Date.now() - start < 5000, `${Date.now() - start} ms, link of ${bomb.length} characters`);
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
