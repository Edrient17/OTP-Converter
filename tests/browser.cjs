const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
const path = require('path'),
  fs = require('fs'),
  { pathToFileURL } = require('url');
process.chdir(__dirname);
const sampleSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const { createHash } = require('node:crypto');
function secretFor(i) {
  const bytes = createHash('sha256')
    .update('test-only:' + i)
    .digest()
    .subarray(0, 20);
  const bits = [...bytes].map((v) => v.toString(2).padStart(8, '0')).join('');
  return bits
    .match(/.{5}/g)
    .map((v) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(v, 2)])
    .join('');
}
const img = fs.readFileSync('fixtures/single.png').toString('base64');
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1064, height: 754 }, offline: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 200));
    });
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected network request');
    });
    page.setDefaultTimeout(6000);
    await page.addInitScript((encoded) => {
      window.sampleKey = '';
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (s) => {
            window.sampleKey = s;
          },
        },
      });
      Object.defineProperty(navigator, 'mediaDevices', {
        value: {
          async getUserMedia() {
            if (window.deny) throw new DOMException('denied', 'NotAllowedError');
            const image = new Image();
            image.src = 'data:image/png;base64,' + encoded;
            await image.decode();
            const c = document.createElement('canvas');
            c.width = 1280;
            c.height = 720;
            const g = c.getContext('2d');
            g.fillStyle = '#555';
            g.fillRect(0, 0, 1280, 720);
            const draw = () => {
              g.drawImage(image, 380, 100, 520, 520);
            };
            draw();
            setTimeout(draw, 90);
            setTimeout(draw, 170);
            window.media = c.captureStream(5);
            return window.media;
          },
          enumerateDevices: async () => [],
        },
      });
    }, img);
    await page.goto(pathToFileURL(path.resolve('../dist/OTP-Converter.html')).href);
    const ss = (name) => page.screenshot({ path: '../dist/' + name + '.png', fullPage: true });
    const click = (sel) => page.locator(sel).first().click();
    const count = async (n) => {
      const x = await page.locator('#count').innerText();
      console.log('Count', x, 'Message', await page.locator('#message').textContent());
      assert.equal(+x, n);
    };
    const load = async (...names) => {
      await page.setInputFiles(
        '#files',
        names.map((s) => 'fixtures/' + s + '.png'),
      );
      await page.waitForFunction(() => !document.querySelector('#choose').disabled);
    };
    await ss('empty');
    await click('#demo');
    await page.waitForFunction(() => !document.querySelector('#choose').disabled);
    await count(1);
    await ss('demo');
    await click('.actions .icon');
    assert.equal(await page.locator('.secret').textContent(), sampleSecret);
    await click('.actions .primary');
    await click('#yes');
    assert.equal(await page.evaluate(() => window.sampleKey), sampleSecret);
    const select = (mode) => click('#formats [data-mode="' + mode + '"]');
    async function qrAt(index) {
      await select('qr');
      await page.locator('.actions .primary').nth(index).click();
      await page.waitForSelector('#codeBox[open]');
      const encoded = await page.evaluate(() => {
        const c = document.querySelector('#outQR');
        const img = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        return jsQR(img.data, img.width, img.height)?.data;
      });
      if (!index) await ss('qr');
      await click('#done');
      assert.equal(await page.locator('#outQR').getAttribute('width'), '1');
      return encoded;
    }
    await select('uri');
    await click('.actions .primary');
    await click('#yes');
    const uri = await page.evaluate(() => window.sampleKey);
    assert.equal(
      uri,
      'otpauth://totp/Demo:demo%40example.org?secret=' +
        sampleSecret +
        '&issuer=Demo&algorithm=SHA1&digits=6&period=30',
    );
    assert.equal(await qrAt(0), uri);
    await load('multi');
    await count(10);
    await ss('multi');
    for (let i = 0; i < 10; i++) {
      await page.locator('.actions .icon').nth(i).click();
      assert.equal(await page.locator('.secret').nth(i).textContent(), secretFor(i));
    }
    for (const i of [0, 1, 2, 9]) {
      const url = new URL(await qrAt(i));
      assert.equal(url.searchParams.get('secret'), secretFor(i));
      assert.equal(url.searchParams.get('algorithm'), ['SHA1', 'SHA256', 'SHA512'][i % 3]);
      assert.equal(url.searchParams.get('digits'), i % 2 ? '8' : '6');
    }
    await click('#reset');
    await load('part2');
    await count(3);
    assert(await page.locator('#batches').isVisible());
    await load('part1', 'part1');
    await count(6);
    assert(await page.locator('#batches').isHidden());
    await click('#reset');
    await load('broken', 'unrelated');
    await count(0);
    await load('standard', 'single', 'negativeid');
    await count(1);
    await load('counter');
    await count(2);
    assert.equal(await page.locator('.actions').count(), 2);
    const hotp = await qrAt(1);
    assert.match(hotp, /^otpauth:\/\/hotp\//);
    assert.equal(new URL(hotp).searchParams.get('counter'), '42');
    await click('#reset');
    await click('#paste');
    await page.fill('#uriInput', 'https://example.org/');
    await click('#submitInput');
    assert(await page.isVisible('#inputError'));
    assert.equal(await page.inputValue('#uriInput'), '');
    await page.fill('#uriInput', hotp);
    await click('#submitInput');
    await count(1);
    assert.equal(await qrAt(0), hotp);
    await page.setViewportSize({ width: 370, height: 660 });
    await ss('mobile-account');
    await page.setViewportSize({ width: 1064, height: 754 });
    await click('#reset');
    await click('#camera');
    await page.waitForSelector('#list');
    await count(1);
    assert.equal(await page.evaluate(() => window.media.getTracks()[0].readyState), 'ended');
    await click('#reset');
    await page.evaluate(() => (window.deny = true));
    await click('#camera');
    await page.waitForSelector('#message.warn');
    await click('#reset');
    await click('#help');
    await ss('help');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 758, height: 610 });
    await ss('small');
    await page.setViewportSize({ width: 380, height: 680 });
    await ss('narrow');
    assert.deepEqual(errors, []);
    console.log(
      'PASS: offline UI, synthetic QR, batch, dedup, malformed, HOTP, mocked camera and clipboard',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
