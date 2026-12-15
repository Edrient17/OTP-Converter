// Synthetic setup QRs only. The test never opens links or accesses the clipboard.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const data = ['alpha', 'beta', 'gamma', 'delta'].map(
  (label, i) =>
    'otpauth://' +
    (i === 1 ? 'hotp' : 'totp') +
    '/Sample:' +
    label +
    '?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Sample&algorithm=SHA1&digits=6&' +
    (i === 1 ? 'counter=42' : 'period=' + [30, 30, 60, 45][i]),
);
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1064, height: 754 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/i.test(r.url())) errors.push('Network request');
    });
    page.setDefaultTimeout(12000);
    await page.goto(pathToFileURL(path.resolve(__dirname, '../dist/OTP-Converter.html')).href);
    const click = (sel) => page.locator(sel).first().click();
    async function sheet(links, cols) {
      const png = await page.evaluate(
        ({ links, cols }) => {
          const c = document.createElement('canvas');
          const rows = Math.ceil(links.length / cols);
          c.width = cols * 360;
          c.height = rows * 392;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.fillStyle = '#111';
          ctx.font = '19px sans-serif';
          for (const [i, url] of links.entries()) {
            const q = qrcode(0, 'M');
            q.addData(url);
            q.make();
            const n = q.getModuleCount();
            const s = Math.floor(308 / n);
            const x0 = (i % cols) * 360 + (360 - n * s) / 2;
            const y0 = Math.floor(i / cols) * 392 + (360 - n * s) / 2;
            for (let y = 0; y < n; y++)
              for (let x = 0; x < n; x++) if (q.isDark(y, x)) ctx.fillRect(x0 + x * s, y0 + y * s, s, s);
            ctx.fillText('Sample ' + (i + 1), x0, y0 + n * s + 34);
          }
          return c.toDataURL().split(',')[1];
        },
        { links, cols },
      );
      await page.setInputFiles('#files', {
        name: 'sample-sheet.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      });
      await page.waitForFunction(() => !document.querySelector('#choose').disabled);
    }
    const count = async (n) =>
      assert.equal(Number(await page.textContent('#count')), n, await page.textContent('#message'));
    for (const [n, cols] of [
      [2, 1],
      [2, 2],
      [4, 2],
    ]) {
      await sheet(data.slice(0, n), cols);
      await count(n);
      console.log('PASS QR grid', cols, 'x', n / cols);
      await click('#reset');
    }
    await sheet([data[0], 'https://example.invalid/device'], 2);
    await count(1);
    assert(await page.isVisible('#failures[open]'));
    assert.equal(await page.locator('#failureList > li').count(), 1);
    await click('#reset');
    await click('#paste');
    await page.fill('#uriInput', data[0] + '\nhttps://example.invalid/pair');
    await click('#submitInput');
    await count(0);
    assert.match(await page.textContent('#inputError'), /Line 2/);
    await page.fill('#uriInput', data.concat(data[0]).join('\n'));
    await click('#submitInput');
    await count(4);
    await click('[data-mode="qr"]');
    await click('.actions .primary');
    assert(await page.isDisabled('#prevQR'));
    for (let i = 0; i < 4; i++) {
      if (i) await click('#nextQR');
      assert.equal(await page.textContent('#qrStep'), i + 1 + ' of 4');
      const decoded = await page.evaluate(() => {
        const c = document.querySelector('#outQR');
        const p = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        return jsQR(p.data, p.width, p.height)?.data;
      });
      assert.equal(decoded, data[i]);
    }
    assert(await page.isDisabled('#nextQR'));
    await click('#prevQR');
    assert.equal(await page.textContent('#qrStep'), '3 of 4');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.textContent('#qrStep'), '2 of 4');
    await page.screenshot({ path: path.resolve(__dirname, '../dist/transfer.png') });
    await click('#done');
    assert.equal(await page.getAttribute('#outQR', 'width'), '1');
    assert.deepEqual(errors, []);
    console.log(
      'PASS partial rejection, multiline import, deduplication, QR navigation and round trips',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
