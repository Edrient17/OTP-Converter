'use strict';

// Supplemental offline integration test. Uses only OTP Converter's public sample.
const { chromium } = require('playwright-core');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const file = path.resolve(__dirname, '../dist/OTP-Converter.html');

(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1064, height: 754 },
      offline: true,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected network request');
    });
    const theme = async (name) => {
      const other = name === 'dark' ? 'light' : 'dark';
      await page.waitForSelector('#' + name + 'Theme[aria-pressed="true"]');
      assert.equal(await page.getAttribute('#' + other + 'Theme', 'aria-pressed'), 'false');
      await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        );
      });
      const bg = await page.locator('.result').evaluate((el) => getComputedStyle(el).backgroundColor);
      const [r, g, b] = bg.match(/\d+/g).map(Number);
      assert.equal(
        0.2126 * r + 0.7152 * g + 0.0722 * b < 128,
        name === 'dark',
        'Unexpected card background: ' + bg,
      );
    };
    const screenshot = async (name) => {
      await page.mouse.move(1, 1);
      await page.screenshot({
        path: path.join(__dirname, '../dist/theme-' + name + '.png'),
        animations: 'disabled',
        fullPage: true,
      });
    };
    await page.goto(pathToFileURL(file).href);
    await theme('dark');
    assert.equal((await page.textContent('.brand')).trim(), 'OTP Converter');
    assert.match(await page.title(), /^OTP Converter/);
    await screenshot('dark-empty');
    await page.emulateMedia({ colorScheme: 'light' });
    await theme('light');
    await page.click('#demo');
    await page.waitForSelector('#list .account');
    await screenshot('light');
    await page.click('#darkTheme');
    await theme('dark');
    await screenshot('dark');
    assert.equal(await page.textContent('#count'), '1');
    assert.match(await page.textContent('#list .name'), /demo@example\.org/);
    await page.click('#formats [data-mode="qr"]');
    await page.click('#lightTheme');
    await theme('light');
    await page.locator('#darkTheme').press('Enter');
    await theme('dark');
    assert.equal(await page.getAttribute('#formats [data-mode="qr"]', 'aria-pressed'), 'true');
    assert.equal(await page.textContent('#count'), '1');
    await page.click('#list .actions .primary');
    await page.waitForSelector('#codeBox[open]');
    await screenshot('dark-qr');
    // Decode the actual rendered canvas screenshot (including all dark-mode CSS).
    const png = await page.locator('#outQR').screenshot({ animations: 'disabled' });
    const readable = await page.evaluate(async (encoded) => {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const image = g.getImageData(0, 0, c.width, c.height);
      const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
      return (
        result?.data?.startsWith('otpauth://totp/Demo:demo%40example.org?') &&
        new URL(result.data).searchParams.get('secret') === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
      );
    }, png.toString('base64'));
    assert.equal(readable, true, 'Rendered sample QR must scan without inversion');
    await page.click('#done');
    await page.click('#help');
    await screenshot('dark-guide');
    await page.keyboard.press('Escape');
    await page.click('#formats [data-mode="key"]');
    await page.setViewportSize({ width: 370, height: 680 });
    await screenshot('dark-mobile');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const button of ['#lightTheme', '#darkTheme']) {
      const rect = await page.locator(button).boundingBox();
      assert(rect && rect.x >= 0 && rect.x + rect.width <= 370, button + ' must be onscreen on mobile');
    }
    await page.reload();
    await theme('dark'); // System still prefers light.
    assert.equal(await page.textContent('#count'), '0', 'No account persisted');
    assert(
      await page.evaluate(
        () => !/demo@example|GEZDGNBV|otpauth:|otpauth-migration:/i.test(JSON.stringify(localStorage)),
      ),
    );
    await page.click('#lightTheme');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await theme('light'); // Explicit opt-in survives a system change.
    assert.deepEqual(errors, []);
    console.log(
      'PASS: system scheme, manual theme persistence, sample + format preservation, offline dark QR, mobile controls',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
