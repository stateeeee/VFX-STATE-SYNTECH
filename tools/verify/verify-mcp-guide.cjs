// Verifies the top-bar MCP button + the MCP setup guide. Needs `npm run dev` on :3000.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:3000';
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/569560335444/scratchpad/shots';
fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const shot = (p, n, o = {}) => p.screenshot({ path: path.join(SHOTS, n), ...o });
const color = (p, sel) => p.$eval(sel, (e) => getComputedStyle(e).color);

async function open(page, q = '') {
  await page.goto(BASE + '/' + q, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="top-mcp"]', { timeout: 30000 });
  await page.waitForTimeout(800);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await open(page);
  const mcp = page.locator('[data-testid="top-mcp"]');
  const fs_ = page.locator('[data-testid="hero-fullscreen"]');
  ok(await mcp.isVisible(), 'MCP button visible');
  ok((await mcp.innerText()).trim() === 'MCP', 'label is MCP');
  const bm = await mcp.boundingBox(), bf = await fs_.boundingBox();
  ok(bm.x >= bf.x + bf.width - 1 && Math.abs((bm.y + bm.height / 2) - (bf.y + bf.height / 2)) < 4, 'MCP sits right of fullscreen, same row');
  const cN1 = await color(page, '[data-testid="top-mcp"]'), cN2 = await color(page, '[data-testid="hero-fullscreen"]');
  ok(cN1 === cN2, `night colour matches (${cN1})`);
  await shot(page, 'home-night.png');
  await shot(page, 'topbar-night-zoom.png', { clip: { x: 0, y: 0, width: 520, height: 70 } });
  // day
  await page.locator('button[title="Toggle day / night"]').click();
  await page.waitForTimeout(500);
  const cD1 = await color(page, '[data-testid="top-mcp"]'), cD2 = await color(page, '[data-testid="hero-fullscreen"]');
  ok(cD1 === cD2 && cD1 !== cN1, `day colour matches (${cD1})`);
  await shot(page, 'home-day.png');
  await mcp.click();
  const dlg = page.locator('[role="dialog"][data-testid="mcp-guide"]');
  await dlg.waitFor();
  ok(await dlg.getAttribute('aria-modal') === 'true', 'dialog aria-modal');
  const bg = await dlg.evaluate((e) => getComputedStyle(e).backgroundColor);
  const fg = await dlg.evaluate((e) => getComputedStyle(e).color);
  ok(bg === 'rgb(0, 0, 0)' && fg === 'rgb(255, 255, 255)', `black/white in DAY mode (${bg} / ${fg})`);
  await shot(page, 'guide-day.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok(await dlg.count() === 0, 'Esc closes');
  ok(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')) === 'top-mcp', 'focus returns to MCP button');
  await page.locator('button[title="Toggle day / night"]').click();
  await page.waitForTimeout(300);

  // NOT LIVE
  await mcp.click();
  await dlg.waitFor();
  ok(await dlg.getAttribute('data-live') === '0', 'NOT-LIVE state');
  ok((await page.locator('[data-testid="mcp-link"]').innerText()).startsWith('Coming soon'), 'coming-soon text');
  ok(await page.evaluate(() => document.body.style.overflow) === 'hidden', 'body scroll locked');
  await shot(page, 'guide-night.png');
  ok(await page.locator('[data-testid="mcp-tab-0"], [role="tab"], [role="tablist"]').count() === 0, 'no tabs');
  const blocks = page.locator('[data-testid="mcp-ai"]');
  ok(await blocks.count() === 6, 'six AI blocks');
  let allVis = true;
  for (let i = 0; i < 6; i++) if (!(await blocks.nth(i).isVisible())) allVis = false;
  ok(allVis, 'all six AI blocks visible at once');
  const heads = await blocks.locator('h4').allInnerTexts();
  ok(/^claude/i.test(heads[0]) && /website, phone and desktop/i.test(heads[0]), `Claude block first (${heads[0]})`);
  ok(heads.filter((h) => /^claude/i.test(h)).length === 2, 'exactly two Claude entries (web/phone/desktop + Code)');
  ok(['ChatGPT', 'Gemini', 'Cursor', 'VS Code'].every((n) => heads.some((h) => h.toLowerCase().includes(n.toLowerCase()))), 'ChatGPT, Gemini, Cursor, VS Code present');
  const txt = await dlg.innerText();
  ok(!/trial|watermark|invite/i.test(txt), 'no trial / watermark / invite text');
  ok(/access code/i.test(txt), 'access code text');
  const copies = page.locator('[data-testid="mcp-guide"] [data-testid="mcp-copy"]');
  ok(await copies.count() >= 6, `copy buttons (${await copies.count()})`);
  ok(await copies.nth(0).isDisabled(), 'NOT-LIVE: big Copy disabled');
  ok(await blocks.locator('[data-testid="mcp-copy"]').first().isDisabled(), 'NOT-LIVE: URL-dependent copy disabled');
  ok(await dlg.innerText().then((t) => t.includes('YOUR-VFX-SYNTECH-LINK')), 'placeholder shown');
  // backdrop closes
  await page.mouse.click(5, 5);
  await page.waitForTimeout(200);
  ok(await dlg.count() === 0, 'backdrop click closes');
  await mcp.click(); await dlg.waitFor();
  await page.locator('[data-testid="mcp-close"]').click();
  ok(await dlg.count() === 0, 'X closes');

  // LIVE
  const URL_ = 'https://mcp.example.com/mcp';
  await open(page, '?mcpUrl=' + encodeURIComponent(URL_));
  await page.locator('[data-testid="top-mcp"]').click();
  await dlg.waitFor();
  ok(await dlg.getAttribute('data-live') === '1', 'LIVE state');
  await shot(page, 'guide-live.png');
  await page.locator('[data-testid="mcp-guide"] [data-testid="mcp-copy"]').first().click();
  await page.waitForFunction(() => document.querySelector('[data-testid="mcp-guide"] [data-testid="mcp-copy"]').textContent === 'Copied', null, { timeout: 1500 }).then(() => ok(true, 'flashes Copied'), () => ok(false, 'flashes Copied'));
  ok(await page.evaluate(() => navigator.clipboard.readText()) === URL_, 'clipboard has the URL');
  const blk = page.locator('[data-testid="mcp-ai"]');
  ok(await copies.evaluateAll((els) => els.every((e) => !e.disabled)), 'LIVE: every Copy enabled');
  await shot(page, 'guide-live-bottom.png');
  const readAfter = async (i) => { await blk.nth(i).locator('[data-testid="mcp-copy"]').first().click(); return page.evaluate(() => navigator.clipboard.readText()); };
  ok(await readAfter(2) === `gemini mcp add --transport http vfx-syntech ${URL_}`, 'Gemini command copied with URL');
  ok(await readAfter(3) === `claude mcp add --transport http vfx-syntech ${URL_}`, 'Claude Code command copied with URL');
  ok((await readAfter(4)).includes(`"url":"${URL_}"`), 'Cursor JSON copied with URL');
  ok((await readAfter(5)).includes(`"url":"${URL_}"`), 'VS Code command copied with URL');
  ok(!/trial|watermark/i.test(await dlg.innerText()), 'LIVE: no trial text');
  // an http URL is not live
  await open(page, '?mcpUrl=' + encodeURIComponent('http://insecure.example.com/mcp'));
  await page.locator('[data-testid="top-mcp"]').click(); await dlg.waitFor();
  ok(await dlg.getAttribute('data-live') === '0', 'http URL rejected');

  // widths
  for (const w of [1280, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await shot(page, `home-${w}.png`, { clip: { x: 0, y: 0, width: 600, height: 70 } });
  }

  // mobile
  const m = await browser.newContext({ ...devices['iPhone 13'], permissions: ['clipboard-read', 'clipboard-write'] });
  const mp = await m.newPage();
  await mp.goto(BASE + '/?mcpUrl=' + encodeURIComponent(URL_), { waitUntil: 'domcontentloaded' });
  await mp.waitForSelector('[data-testid="top-mcp"]', { timeout: 30000 });
  await mp.waitForTimeout(800);
  await mp.locator('[data-testid="top-mcp"]').click();
  await mp.locator('[data-testid="mcp-guide"]').waitFor();
  await shot(mp, 'guide-mobile.png');
  const box = await mp.locator('[data-testid="mcp-guide"]').boundingBox();
  ok(box.x >= 0 && box.x + box.width <= 391, 'mobile: dialog fits the width');
  ok(box.y >= 0 && box.y + box.height <= 845, 'mobile: dialog fits the height');
  ok(await mp.locator('[data-testid="mcp-guide"]').evaluate((e) => e.scrollHeight > e.clientHeight), 'mobile: dialog scrolls');
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'mobile: no horizontal overflow');
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
