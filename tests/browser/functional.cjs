// Functional checks for Docket in Chromium: adding, editing, moving and deleting
// cards, undo and redo, search, two tabs in sync, the panel, export and import,
// working offline, blocked storage and a sandboxed frame. Run through run.js,
// or: node functional.cjs <url> <outdir>
const { chromium } = require('playwright');
const fs = require('fs');
const [,, url, out] = process.argv;
// The cache is named after VERSION in sw.js, which changes with every release.
const cacheName = `docket-${fs.readFileSync(require('path').join(__dirname, '../../sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1]}`;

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

const counts = (page) => page.evaluate(() => [...document.querySelectorAll('.column')].map((c) => `${c.querySelector('.column__name').textContent}:${c.querySelector('.flap--count').dataset.value}`).join(' '));
const titlesIn = (page, columnName) => page.evaluate((name) => {
  const col = [...document.querySelectorAll('.column')].find((c) => c.querySelector('.column__name').textContent === name);
  return col ? [...col.querySelectorAll('.card:not([hidden]) .card__title')].map((t) => t.textContent) : null;
}, columnName);
const cardBody = (page, title) => page.locator('.card__body', { has: page.locator('.card__title', { hasText: title }) }).first();
const said = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
const settle = (page, ms = 250) => page.waitForTimeout(ms);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, acceptDownloads: true });
  const a = await context.newPage();
  watch(a, 'A');
  await a.goto(url, { waitUntil: 'networkidle' });
  await a.waitForSelector('.card');
  await settle(a, 600);

  await step('first load', async () => {
    check('first load: 3 columns, 6 sample cards', (await a.locator('.card').count()) === 6 && (await a.locator('.column').count()) === 3);
    check('first load: counts', (await counts(a)) === 'To do:03 Doing:01 Done:02', await counts(a));
    await a.waitForFunction(() => !document.querySelector('#status-offline').hidden, null, { timeout: 5000 });
    check('service worker controls the page, Offline ready shown', await a.evaluate(() => Boolean(navigator.serviceWorker.controller)), await said(a, '#status-offline-text'));
    check('tabs count shows 1', (await a.evaluate(() => document.querySelector('#status-tabs-flap').dataset.value)) === '1');
    check('undo disabled at start', await a.locator('#undo').isDisabled());
  });

  await step('add a card', async () => {
    await a.click('#new-card');
    const focusedId = await a.evaluate(() => document.activeElement.id);
    check('New card focuses the first column composer', focusedId.startsWith('c-'), focusedId);
    await a.keyboard.type('Write the README');
    await a.screenshot({ path: `${out}/composer.png` });
    await a.keyboard.press('Enter');
    await settle(a);
    check('card added to To do', (await titlesIn(a, 'To do')).includes('Write the README'), (await titlesIn(a, 'To do')).join(' | '));
    check('To do count flips to 04', (await counts(a)).startsWith('To do:04'), await counts(a));
    check('composer stays open and focused for the next card', (await a.evaluate(() => document.activeElement.id)).startsWith('c-'));
    check('polite announcement', (await said(a, '#polite')).includes('Added to To do'), await said(a, '#polite'));
    check('undo enabled', !(await a.locator('#undo').isDisabled()));
    await a.keyboard.press('Escape');
    await settle(a, 100);
    check('Escape closes the composer and returns focus to Add a card', await a.evaluate(() => document.activeElement.classList.contains('add-card')));
  });

  await step('edit a card', async () => {
    await cardBody(a, 'Write the README').click();
    await settle(a, 150);
    check('click opens the editor with the title focused', (await a.evaluate(() => document.activeElement.id)) === 'e-title');
    await a.screenshot({ path: `${out}/editor-open.png` });
    await a.keyboard.press('End');
    await a.keyboard.type(' first');
    await a.fill('#e-notes', 'Short and clear.\nWhat it does, how to run it.');
    await a.focus('#e-title');
    await a.keyboard.press('Enter');
    await settle(a);
    check('editor closed', (await a.locator('form.editor').count()) === 0);
    check('title saved', (await titlesIn(a, 'To do')).includes('Write the README first'));
    const notes = await a.evaluate(() => [...document.querySelectorAll('.card')].find((li) => li.textContent.includes('README first')).querySelector('.card__notes').textContent);
    check('notes excerpt shown', notes.startsWith('Short and clear.'), notes);
    check('focus back on the card', await a.evaluate(() => document.activeElement.classList.contains('card__body') && document.activeElement.textContent.includes('README first')));
    // Blank title is refused.
    await cardBody(a, 'Write the README first').click();
    await a.fill('#e-title', '   ');
    await a.keyboard.press('Enter');
    check('blank title shows an error and keeps the editor open', (await a.locator('#e-title-error').isVisible()) && (await a.locator('form.editor').count()) === 1);
    await a.keyboard.press('Escape');
    await settle(a);
    check('Escape with a blank title keeps the old title', (await titlesIn(a, 'To do')).includes('Write the README first'));
  });

  await step('keyboard move', async () => {
    await cardBody(a, 'Drag this card to Doing').focus();
    await a.keyboard.press('Space');
    await settle(a, 120);
    check('Space lifts the card', await a.evaluate(() => Boolean(document.querySelector('.card.is-lifted'))));
    check('lift announced', (await said(a, '#announcer')).startsWith('Picked up Drag this card to Doing. To do, position 1 of 4'), await said(a, '#announcer'));
    await a.keyboard.press('ArrowRight');
    await settle(a, 120);
    await a.screenshot({ path: `${out}/lifted.png` });
    check('ArrowRight moves it into Doing', (await titlesIn(a, 'Doing')).includes('Drag this card to Doing'), (await titlesIn(a, 'Doing')).join(' | '));
    check('move announced', (await said(a, '#announcer')).startsWith('Doing, position'), await said(a, '#announcer'));
    await a.keyboard.press('ArrowDown');
    await settle(a, 120);
    await a.keyboard.press('Space');
    await settle(a);
    check('Space drops it', !(await a.evaluate(() => Boolean(document.querySelector('.card.is-lifted')))));
    check('drop announced', (await said(a, '#announcer')).startsWith('Dropped Drag this card to Doing in Doing, position 2 of 2'), await said(a, '#announcer'));
    check('dropping does not open the editor', (await a.locator('form.editor').count()) === 0);
    check('counts after the move', (await counts(a)) === 'To do:03 Doing:02 Done:02', await counts(a));
    check('focus stays on the moved card', await a.evaluate(() => document.activeElement.textContent.includes('Drag this card to Doing')));
    // Escape cancels.
    await a.keyboard.press('Space');
    await a.keyboard.press('ArrowLeft');
    await a.keyboard.press('Escape');
    await settle(a);
    check('Escape puts a lifted card back', (await titlesIn(a, 'Doing')).includes('Drag this card to Doing') && (await counts(a)) === 'To do:03 Doing:02 Done:02', await counts(a));
  });

  await step('undo and redo', async () => {
    await a.keyboard.press('Control+z');
    await settle(a, 400);
    check('Ctrl+Z undoes the move', (await titlesIn(a, 'To do')).includes('Drag this card to Doing'), await counts(a));
    check('undo announced', (await said(a, '#polite')).startsWith('Undone: Moved'), await said(a, '#polite'));
    await a.keyboard.press('Control+Shift+z');
    await settle(a, 400);
    check('Ctrl+Shift+Z redoes it', (await titlesIn(a, 'Doing')).includes('Drag this card to Doing'), await counts(a));
    await a.click('#undo');
    await settle(a, 400);
    await a.click('#redo');
    await settle(a, 400);
    check('toolbar undo and redo', (await titlesIn(a, 'Doing')).includes('Drag this card to Doing'), await counts(a));
  });

  await step('pointer drag', async () => {
    const card = cardBody(a, 'Open Docket in a second tab');
    const from = await card.boundingBox();
    const done = await a.locator('.column').nth(2).boundingBox();
    await a.mouse.move(from.x + 40, from.y + 20);
    await a.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await a.mouse.move(from.x + 40 + ((done.x + 60 - from.x - 40) * i) / 12, from.y + 20 + ((done.y + 90 - from.y - 20) * i) / 12);
      await a.waitForTimeout(16);
    }
    await a.screenshot({ path: `${out}/dragging.png` });
    check('ghost follows the pointer', await a.evaluate(() => Boolean(document.querySelector('.card--ghost'))));
    check('placeholder in Done while dragging', (await titlesIn(a, 'Done')).includes('Open Docket in a second tab'));
    await a.mouse.up();
    await settle(a, 400);
    check('pointer drop lands in Done', (await titlesIn(a, 'Done')).includes('Open Docket in a second tab'), (await titlesIn(a, 'Done')).join(' | '));
    check('ghost removed', !(await a.evaluate(() => Boolean(document.querySelector('.card--ghost')))));
    check('drop does not open the editor', (await a.locator('form.editor').count()) === 0);
    check('counts after the drag', (await counts(a)) === 'To do:02 Doing:02 Done:03', await counts(a));
    check('drag announced', (await said(a, '#announcer')).startsWith('Moved Open Docket in a second tab to Done'), await said(a, '#announcer'));
  });

  await step('search', async () => {
    await a.keyboard.press('Escape');
    await a.locator('body').click({ position: { x: 600, y: 700 } });
    await a.keyboard.press('/');
    check('/ focuses search', (await a.evaluate(() => document.activeElement.id)) === 'search');
    await a.keyboard.type('offline');
    await settle(a, 700);
    const visible = await a.locator('.card:not([hidden])').count();
    check('search filters cards', visible > 0 && visible < 7, `${visible} visible`);
    check('search result announced', /match/.test(await said(a, '#polite')), await said(a, '#polite'));
    check('the search line says what it found', !(await a.locator('#search-result').isHidden()) && /match “offline”/.test(await said(a, '#search-result-text')), await said(a, '#search-result-text'));
    check('column counts follow the matches during a search', await a.evaluate(() => [...document.querySelectorAll('.column')]
      .every((c) => Number(c.querySelector('.flap--count').dataset.value) === c.querySelectorAll('.card:not([hidden])').length)), await counts(a));
    await a.keyboard.type('zzzz');
    await settle(a, 100);
    // Nothing matches anywhere: the line under the band says so once, instead of every column.
    check('no-match is said once, under the band', /^No cards match/.test(await said(a, '#search-result-text'))
      && await a.evaluate(() => [...document.querySelectorAll('.column__empty')].every((p) => getComputedStyle(p).display === 'none')));
    await a.keyboard.press('Escape');
    await settle(a, 100);
    check('Escape clears search', (await a.locator('.card:not([hidden])').count()) === 7);
    check('the search line goes with it', await a.locator('#search-result').isHidden());

    // A title nearing its 200-character limit says how much room is left.
    await a.locator('.column').first().locator('.add-card').click();
    await a.keyboard.type('x'.repeat(185));
    const left = a.locator('.composer:not([hidden]) .field-count');
    check('a long title shows the characters left', (await left.isVisible()) && (await left.textContent()) === '15 characters left', await left.textContent());
    await a.keyboard.press('Control+A');
    await a.keyboard.press('Backspace');
    await a.keyboard.press('Escape');
    await settle(a, 150);

    // A card added while a search hides it must not seem to vanish.
    await a.fill('#search', 'offline');
    await settle(a, 200);
    await a.locator('.column').first().locator('.add-card').click();
    await a.keyboard.type('Hidden by the search');
    await a.keyboard.press('Enter');
    await settle(a, 300);
    const hiddenToast = await a.locator('.toast').last().textContent();
    check('a card the search hides says so', /Your search hides it/.test(hiddenToast), hiddenToast);
    await a.locator('.toast__action', { hasText: 'Clear search' }).last().click();
    await settle(a, 200);
    check('Clear search shows every card again', (await a.locator('.card:not([hidden])').count()) === 8 && (await a.locator('#search-result').isHidden()));
    await a.locator('body').click({ position: { x: 600, y: 700 } });
    await a.keyboard.press('Control+z');
    await settle(a, 300);
    check('undo takes the test card away again', (await a.locator('.card').count()) === 7, String(await a.locator('.card').count()));
    // The band's status opens Under the hood at the matching section.
    await a.click('#status-saved .status__button');
    await settle(a, 300);
    check('the Saved status opens its section', (await a.locator('#hood').isVisible()) && (await a.evaluate(() => document.activeElement.id)) === 'hood-saved');
    await a.keyboard.press('Escape');
    await settle(a, 200);
  });

  await step('column menu', async () => {
    await a.locator('.column').first().locator('.column__menu-button').click();
    check('menu opens with focus on its first item', await a.evaluate(() => document.activeElement.classList.contains('menu__item')));
    check('Move left disabled for the first column', await a.locator('.column').first().locator('[data-command="left"]').isDisabled());
    await a.screenshot({ path: `${out}/menu-open.png` });
    await a.keyboard.press('ArrowDown');
    check('arrow keys move through the menu, skipping disabled items', (await a.evaluate(() => document.activeElement.textContent)) === 'Move right', await a.evaluate(() => document.activeElement.textContent));
    await a.keyboard.press('Enter');
    await settle(a, 400);
    check('Move right reorders columns', (await counts(a)).startsWith('Doing'), await counts(a));
    check('focus returns to the moved column menu button', await a.evaluate(() => document.activeElement.classList.contains('column__menu-button')));
    await a.keyboard.press('Control+z');
    await settle(a, 400);
    check('undo puts the column back', (await counts(a)).startsWith('To do'), await counts(a));
    // Rename
    await a.locator('.column').first().locator('.column__menu-button').click();
    await a.locator('.column').first().locator('[data-command="rename"]').click();
    check('rename input focused', await a.evaluate(() => document.activeElement.classList.contains('rename')));
    await a.keyboard.type('Backlog');
    await a.keyboard.press('Enter');
    await settle(a);
    check('column renamed', (await counts(a)).startsWith('Backlog'), await counts(a));
    // Add after
    await a.locator('.column').nth(2).locator('.column__menu-button').click();
    await a.locator('.column').nth(2).locator('[data-command="add-after"]').click();
    await settle(a);
    check('new column starts in rename', await a.evaluate(() => document.activeElement.classList.contains('rename') && document.activeElement.value === 'New column'));
    await a.keyboard.type('Review');
    await a.keyboard.press('Enter');
    await settle(a);
    check('new column named Review', (await counts(a)).endsWith('Review:00'), await counts(a));
    check('empty column shows No cards yet', await a.evaluate(() => { const p = [...document.querySelectorAll('.column')].at(-1).querySelector('.column__empty'); return getComputedStyle(p).display !== 'none' && p.textContent === 'No cards yet'; }));
    await a.locator('.column').nth(3).locator('.column__menu-button').click();
    await a.locator('.column').nth(3).locator('[data-command="delete"]').click();
    await settle(a, 400);
    check('column deleted', (await a.locator('.column').count()) === 3);
    const toastText = await a.locator('.toast__text').textContent();
    await a.screenshot({ path: `${out}/toast.png` });
    check('delete toast offers undo', toastText.startsWith('Deleted column “Review”'), toastText);
    await a.locator('.toast__action').click();
    await settle(a, 400);
    check('toast Undo restores the column', (await counts(a)).endsWith('Review:00'), await counts(a));
  });

  await step('board rename', async () => {
    await a.click('#board-title');
    await a.keyboard.press('Control+a');
    await a.keyboard.type('Launch plan');
    await a.keyboard.press('Enter');
    await settle(a);
    check('board renamed', (await a.locator('#board-title').textContent()) === 'Launch plan');
    check('document title follows', (await a.title()) === 'Launch plan · Docket', await a.title());
    check('focus back on the title button', (await a.evaluate(() => document.activeElement.id)) === 'board-title');
  });

  await step('delete a card from the keyboard', async () => {
    await cardBody(a, 'Go offline and reload').focus();
    await a.keyboard.press('Delete');
    await settle(a, 400);
    check('card deleted', !(await titlesIn(a, 'Backlog')).includes('Go offline and reload'));
    check('focus moves to a neighbour', await a.evaluate(() => document.activeElement.classList.contains('card__body')));
    await a.locator('.toast__action').click();
    await settle(a, 400);
    check('toast Undo restores the card', (await titlesIn(a, 'Backlog')).includes('Go offline and reload'));
  });

  await step('stale toast undo', async () => {
    await cardBody(a, 'Go offline and reload').focus();
    await a.keyboard.press('Delete');
    await settle(a, 300);
    await a.click('#board-title');
    await a.keyboard.press('End');
    await a.keyboard.type(' 2');
    await a.keyboard.press('Enter');
    await settle(a, 300);
    // The rename has no toast, so the delete toast is still up.
    const before = await a.locator('.card').count();
    await a.locator('.toast__action').click();
    await settle(a, 300);
    check('a stale toast Undo does not undo the later change', (await a.locator('#board-title').textContent()) === 'Launch plan 2' && (await a.locator('.card').count()) === before);
    check('it explains instead', ((await a.locator('.toast__text').textContent()) || '').startsWith('Other changes came after'));
    await a.click('#undo');
    await settle(a, 300);
    await a.click('#undo');
    await settle(a, 300);
    check('toolbar undo steps back through both', (await a.locator('#board-title').textContent()) === 'Launch plan' && (await titlesIn(a, 'Backlog')).includes('Go offline and reload'));
  });

  let tabB;
  await step('two tabs', async () => {
    const b = await context.newPage();
    tabB = b;
    watch(b, 'B');
    await b.goto(url, { waitUntil: 'networkidle' });
    await b.waitForSelector('.card');
    await settle(b, 800);
    check('tab B sees tab A board', (await b.locator('#board-title').textContent()) === 'Launch plan');
    await a.waitForFunction(() => document.querySelector('#status-tabs-flap').dataset.value === '2', null, { timeout: 6000 });
    check('tab A counts 2 tabs', true);
    check('tab B counts 2 tabs', (await b.evaluate(() => document.querySelector('#status-tabs-flap').dataset.value)) === '2');
    // A change in A shows up in B.
    await a.click('#new-card');
    await a.keyboard.type('From tab A');
    await a.keyboard.press('Enter');
    await a.keyboard.press('Escape');
    await b.waitForFunction(() => [...document.querySelectorAll('.card__title')].some((t) => t.textContent === 'From tab A'), null, { timeout: 3000 });
    check('tab B shows a card added in tab A', true);
    check('the new card lands with the remote tint in tab B', await b.evaluate(() => [...document.querySelectorAll('.card--arrived .card__title')].some((t) => t.textContent === 'From tab A')));
    check('tab B count flipped', (await counts(b)).startsWith('Backlog:03'), await counts(b));
    // A change in B shows up in A, and A's journal marks it as remote.
    await b.bringToFront();
    await cardBody(b, 'From tab A').focus();
    await b.keyboard.press('Space');
    await b.keyboard.press('ArrowRight');
    await b.keyboard.press('Space');
    await a.waitForFunction(() => [...document.querySelectorAll('.column')][1].textContent.includes('From tab A'), null, { timeout: 3000 });
    check('tab A follows a move made in tab B', true);
    await a.bringToFront();
    await a.click('#hood-toggle');
    await settle(a, 500);
    const first = await a.evaluate(() => { const r = document.querySelector('[data-journal] tr'); return r ? { remote: r.classList.contains('journal__remote'), text: r.textContent } : null; });
    check('journal row from tab B is marked as another tab', first && first.remote, first && first.text);
    const remoteFact = await a.locator('[data-fact="remote"]').textContent();
    check('Last change from another tab is filled', !remoteFact.startsWith('None yet'), remoteFact);
    // Closing B brings the count back to 1.
    await b.close();
    await a.waitForFunction(() => document.querySelector('#status-tabs-flap').dataset.value === '1', null, { timeout: 7000 });
    check('closing tab B brings the count back to 1', true);
  });

  await step('under the hood', async () => {
    const facts = await a.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-fact]')].map((el) => [el.dataset.fact, el.textContent])));
    fs.writeFileSync(`${out}/hood-facts.json`, JSON.stringify(facts, null, 2));
    check('Where', facts.where === 'IndexedDB, in this browser only', facts.where);
    check('Board', /cards in 4 columns, revision \d+/.test(facts.board), facts.board);
    check('Worker', facts.worker === 'Active. This page loads with no connection.', facts.worker);
    check('Cache', facts.cache.startsWith('30 files, ') && facts.cache.endsWith(` in cache “${cacheName}”`), facts.cache);
    check('Usage', /used by this site/.test(facts.usage), facts.usage);
    check('Journal size', /changes kept on this device/.test(facts['journal-size']), facts['journal-size']);
    // Crockford's alphabet: no I, L, O or U, so ids read back without mix-ups.
    check('device id avoids look-alike letters', /^Device [0-9A-HJKMNP-TV-Z]{8}$/.test(facts.device), facts.device);
    await a.screenshot({ path: `${out}/hood-open.png` });
    await a.keyboard.press('Escape');
    await settle(a, 100);
    check('Escape closes the panel and focus returns to the toggle', (await a.locator('#hood').isHidden()) && (await a.evaluate(() => document.activeElement.id)) === 'hood-toggle');
    await a.locator('body').click({ position: { x: 600, y: 700 } });
    await a.keyboard.press('Shift+?');
    await settle(a, 200);
    check('? opens the keyboard list', (await a.locator('#hood').isVisible()) && (await a.evaluate(() => document.activeElement.id)) === 'hood-keys');
  });

  let exported;
  await step('export', async () => {
    const [download] = await Promise.all([a.waitForEvent('download'), a.click('[data-action="export"]')]);
    const path = `${out}/${download.suggestedFilename()}`;
    await download.saveAs(path);
    exported = JSON.parse(fs.readFileSync(path, 'utf8'));
    check('export file name', /^docket-launch-plan-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()), download.suggestedFilename());
    check('export format', exported.format === 'docket' && exported.version === 1 && exported.board.title === 'Launch plan' && exported.board.columns.length === 4);
  });

  await step('import', async () => {
    const data = JSON.parse(JSON.stringify(exported));
    data.board.title = 'Imported board';
    const keep = data.board.columns[0].cardIds[0];
    data.board.columns.forEach((c, i) => { c.cardIds = i === 0 ? [keep] : []; });
    data.board.cards = { [keep]: data.board.cards[keep] };
    const file = `${out}/import.json`;
    fs.writeFileSync(file, JSON.stringify(data));
    await a.setInputFiles('#hood input[data-file="import"]', file);
    await settle(a, 500);
    check('import replaces the board', (await a.locator('#board-title').textContent()) === 'Imported board' && (await a.locator('.card').count()) === 1);
    const t = await a.locator('.toast__text').textContent();
    check('import toast', t === 'Imported “Imported board” with 1 card. History can take you back further.', t);
    await a.locator('.toast__action').click();
    await settle(a, 500);
    check('toast Undo restores the board before the import', (await a.locator('#board-title').textContent()) === 'Launch plan' && (await a.locator('.card').count()) === 8, String(await a.locator('.card').count()));
    fs.writeFileSync(`${out}/bad.json`, '{"format":"docket","version":1,"board":{"title":5}');
    await a.setInputFiles('#hood input[data-file="import"]', `${out}/bad.json`);
    await settle(a, 300);
    const bad = await a.locator('.toast__text').textContent();
    check('a broken file is refused with a reason', bad.startsWith('Could not import bad.json: it is not a JSON file'), bad);
  });

  await step('reset', async () => {
    await a.click('[data-action="reset"]');
    await settle(a, 500);
    check('reset brings back the samples', (await a.locator('#board-title').textContent()) === 'My board' && (await a.locator('.card').count()) === 6);
    await a.locator('.toast__action').click();
    await settle(a, 500);
    check('toast Undo after reset', (await a.locator('#board-title').textContent()) === 'Launch plan');
    const columnsBefore = await a.locator('.column').count();
    await a.click('[data-action="empty"]');
    await settle(a, 500);
    check('Remove every card keeps the columns', (await a.locator('.card').count()) === 0 && (await a.locator('.column').count()) === columnsBefore);
    await a.locator('.toast__action').click();
    await settle(a, 500);
    check('toast Undo brings the cards back', (await a.locator('.card').count()) > 0);
    await a.click('#hood-toggle');
  });

  await step('offline reload', async () => {
    await context.setOffline(true);
    await a.reload({ waitUntil: 'load' });
    await a.waitForSelector('.card');
    await settle(a, 600);
    check('page loads offline from the cache', (await a.locator('#board-title').textContent()) === 'Launch plan', await a.locator('#board-title').textContent());
    check('Offline status shown', (await said(a, '#status-offline-text')) === 'Offline' && !(await a.locator('#status-offline').isHidden()));
    check('fonts load offline', await a.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.includes('Barlow') && f.status === 'loaded'); }));
    await a.click('#new-card');
    await a.keyboard.type('Saved with no connection');
    await a.keyboard.press('Enter');
    await a.keyboard.press('Escape');
    await settle(a, 300);
    await a.reload({ waitUntil: 'load' });
    await a.waitForSelector('.card');
    check('a change made offline survives a reload', (await titlesIn(a, 'Backlog')).includes('Saved with no connection'));
    await a.screenshot({ path: `${out}/offline.png` });
    await context.setOffline(false);
  });

  await step('blocked storage', async () => {
    // A browser that refuses IndexedDB, as some private modes do.
    const blocked = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    await blocked.addInitScript(() => {
      IDBFactory.prototype.open = function open() {
        throw new DOMException('The user denied permission to access the database.', 'SecurityError');
      };
    });
    const b = await blocked.newPage();
    watch(b, 'blocked');
    await b.goto(url, { waitUntil: 'load' });
    await b.waitForSelector('.card');
    await settle(b, 400);
    check('blocked storage: the sample board still opens', (await b.locator('.card').count()) === 6);
    check('blocked storage: the band says Not saved', (await said(b, '#status-saved-text')) === 'Not saved', await said(b, '#status-saved-text'));
    const warning = (await b.locator('.toast__text').count()) ? await b.locator('.toast__text').textContent() : '';
    check('blocked storage: a toast warns that changes will be lost', warning.startsWith('This browser blocked storage'), warning);
    await b.click('#new-card');
    await b.keyboard.type('Kept in memory');
    await b.keyboard.press('Enter');
    await b.keyboard.press('Escape');
    await settle(b, 300);
    check('blocked storage: cards can still be added in this tab', (await titlesIn(b, 'To do')).includes('Kept in memory'));
    await blocked.close();
  });

  await step('sandboxed frame', async () => {
    // Embedded with sandbox="allow-scripts": no service worker and no storage.
    const embed = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    // A frame like that has no origin, so its module scripts and fonts need the
    // Access-Control-Allow-Origin header, which GitHub Pages sends.
    // The host page comes from the same server, so the frame is a secure context
    // that has service workers but refuses them.
    const host = `${url}embed-test`;
    await embed.route(`${url}**`, async (route) => {
      if (route.request().url() === host) {
        await route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Embed</title><iframe sandbox="allow-scripts" src="${url}" style="width:1200px;height:760px;border:0"></iframe>` });
        return;
      }
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    });
    const s = await embed.newPage();
    watch(s, 'sandbox');
    await s.goto(host);
    const frame = await (await s.waitForSelector('iframe')).contentFrame();
    await frame.waitForSelector('.card');
    await settle(s, 400);
    check('sandboxed frame: the sample board opens', (await frame.locator('.card').count()) === 6);
    check('sandboxed frame: the band says Not saved', (await frame.locator('#status-saved-text').textContent()) === 'Not saved');
    await frame.click('#hood-toggle');
    await settle(s, 400);
    const worker = await frame.locator('[data-fact="worker"]').textContent();
    check('sandboxed frame: the panel says why it cannot work offline', worker.startsWith('Could not start:'), worker);
    await embed.close();
  });

  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length} passed, ${results.filter((r) => r.startsWith('FAIL')).length} failed`);
  console.log(problems.length ? `Console problems:\n${problems.join('\n')}` : 'No console problems');
  await browser.close();
  if (results.some((r) => r.startsWith('FAIL')) || problems.length) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
