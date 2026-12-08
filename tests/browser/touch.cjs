// Touch checks on a phone-sized viewport, using real touch events: a swipe
// scrolls, a press and hold drags, a tap edits, and the column switcher works.
// Run through run.js, or: node touch.cjs <url> <outdir>
const { chromium } = require('playwright');
const [,, url, out] = process.argv;
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const columnOfTitle = (t) => page.evaluate((title) => {
    const li = [...document.querySelectorAll('.card')].find((el) => el.querySelector('.card__title').textContent === title);
    return li ? li.closest('.column').querySelector('.column__name').textContent : null;
  }, t);
  const scrollLeft = () => page.evaluate(() => document.querySelector('#board').scrollLeft);

  // 1. A quick horizontal swipe scrolls the board and does not drag.
  const card = await page.locator('.card__body').first().boundingBox();
  await touch('touchStart', card.x + 200, card.y + 30);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', card.x + 200 - i * 25, card.y + 30); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(700);
  check('a swipe scrolls the board', (await scrollLeft()) > 100, `scrollLeft=${await scrollLeft()}`);
  check('a swipe does not start a drag', !(await page.evaluate(() => Boolean(document.querySelector('.card--ghost')))));
  check('switcher follows the scroll', (await page.evaluate(() => document.querySelector('.switcher [aria-current="true"] .switcher__name').textContent)) === 'Doing');

  // 2. The switcher brings a column into view.
  await page.locator('.switcher__item', { hasText: 'To do' }).click();
  await page.waitForTimeout(800);
  check('switcher scrolls back to To do', (await scrollLeft()) < 5, `scrollLeft=${await scrollLeft()}`);

  // 3. Press and hold, then drag to the right edge: the board scrolls and the card lands in the next column.
  const first = page.locator('.card__body').first();
  const title = await first.locator('.card__title').textContent();
  const box = await first.boundingBox();
  await touch('touchStart', box.x + 60, box.y + 30);
  await page.waitForTimeout(450);
  check('holding starts a drag', await page.evaluate(() => Boolean(document.querySelector('.card--ghost'))));
  for (let i = 1; i <= 10; i++) { await touch('touchMove', box.x + 60 + i * 26, box.y + 40 + i * 4); await page.waitForTimeout(20); }
  // Hold at the right edge until the board has scrolled one column.
  for (let i = 0; i < 60 && (await scrollLeft()) < 300; i++) { await touch('touchMove', 368, box.y + 80); await page.waitForTimeout(30); }
  await touch('touchMove', 200, box.y + 80);
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${out}/touch-drag.png` });
  await touch('touchEnd');
  await page.waitForTimeout(600);
  const landed = await columnOfTitle(title);
  check('touch drag moves the card to another column', landed && landed !== 'To do', `landed in ${landed}`);
  check('no editor opened by the drag', (await page.locator('form.editor').count()) === 0);
  check('ghost removed', !(await page.evaluate(() => Boolean(document.querySelector('.card--ghost')))));

  // 4. A tap opens the editor.
  await page.locator('.switcher__item', { hasText: 'To do' }).click();
  await page.waitForTimeout(700);
  await page.locator('.card__body').first().tap();
  await page.waitForTimeout(400);
  check('a tap opens the editor', (await page.locator('form.editor').count()) === 1);
  await page.screenshot({ path: `${out}/touch-editor.png` });
  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length} passed, ${results.filter((r) => r.startsWith('FAIL')).length} failed`);
  console.log(problems.length ? `Console problems:\n${problems.join('\n')}` : 'No console problems');
  await browser.close();
  if (results.some((r) => r.startsWith('FAIL')) || problems.length) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
