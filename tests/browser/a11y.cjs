// axe-core audit of Docket in light and dark, at desktop and phone sizes, with
// the card editor, a column menu, each panel, the time bar, the link dialog
// and a toast open in turn.
// Run through run.js, or: node a11y.cjs <url>
const { chromium } = require('playwright');
const fs = require('fs');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const url = process.argv[2];
let audits = 0;
let failures = 0;
async function audit(page, label) {
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(' ')} :: ${n.failureSummary.split('\n').slice(1, 2).join(' ')}`) }));
  });
  audits++;
  failures += result.length;
  console.log(`== ${label}: ${result.length ? result.length + ' rule(s) failed' : 'no violations'}`);
  for (const v of result) console.log(`- [${v.impact}] ${v.id}: ${v.help}\n    ${v.nodes.join('\n    ')}`);
}
(async () => {
  const browser = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    for (const [w, h] of [[1280, 800], [375, 812]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700 });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      await audit(page, `${scheme} ${w} board`);
      await page.locator('.card__body').first().click();
      await page.waitForTimeout(300);
      await audit(page, `${scheme} ${w} editor open`);
      await page.keyboard.press('Escape');
      await page.locator('.column__menu-button').first().click();
      await audit(page, `${scheme} ${w} menu open`);
      await page.keyboard.press('Escape');
      await page.click('#hood-toggle');
      await page.waitForTimeout(600);
      await audit(page, `${scheme} ${w} panel open`);
      await page.click('#hood [data-action="link"]');
      await page.waitForSelector('#dialog[open]');
      await page.waitForTimeout(300);
      await audit(page, `${scheme} ${w} link dialog open`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      if (await page.locator('#hood').isVisible()) await page.click('#hood [data-action="close"]');
      await page.click('#history-toggle');
      await page.waitForSelector('#history .stat');
      await page.waitForTimeout(600);
      await audit(page, `${scheme} ${w} history open`);
      await page.click('#history [data-action="travel"]');
      await page.waitForSelector('#travel:not([hidden])');
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(300);
      await audit(page, `${scheme} ${w} time bar open`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.click('#assistant-toggle');
      await page.waitForTimeout(600);
      await audit(page, `${scheme} ${w} assistant open`);
      await page.click('#assistant [data-action="close"]');
      await page.locator('.card__body').first().focus();
      await page.keyboard.press('Delete');
      await page.waitForTimeout(300);
      await audit(page, `${scheme} ${w} toast shown`);
      await ctx.close();
    }
  }
  await browser.close();
  console.log(`\n${audits} states audited, ${failures} violation(s)`);
  if (failures) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
