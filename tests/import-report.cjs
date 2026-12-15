'use strict';

// Only synthetic data. Mock QR detector output where a blank detection or mixed
// sheet would otherwise depend on a particular image decoder's behavior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name + '.png'));
const sample = fixture('single');
const image = (name, buffer = sample) => ({ name, mimeType: 'image/png', buffer });
const synthetic = Array.from(
  { length: 22 },
  (_, i) =>
    'otpauth://totp/Sample:test-' +
    (i + 1) +
    '?secret=JBSWY3DPEHPK3PX' +
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] +
    '&issuer=Sample',
);

(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1064, height: 754 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) errors.push('Unexpected network request');
    });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../dist/OTP-Converter.html')).href);

    const failures = page.locator('#failures');
    const rows = page.locator('#failureList > li');
    const total = async () => Number(await page.textContent('#count'));
    const load = async (files) => {
      await page.setInputFiles('#files', files);
      await page.waitForFunction(() => !document.querySelector('#choose').disabled);
    };
    const mockSheets = async (sheets) => {
      await page.evaluate((sheets) => {
        globalThis.scanSheet = async () => {
          if (!sheets.length) throw new Error('Unexpected detector call');
          return { texts: sheets.shift(), truncated: false };
        };
      }, sheets);
    };
    const noErrors = async () => {
      assert(await failures.isHidden());
      assert.equal(await rows.count(), 0);
      assert(!(await page.isVisible('#message.warn')));
      assert.doesNotMatch(await page.textContent('#message'), /skipped|paste at least one|failed/i);
    };
    const report = async (n) => {
      assert(await failures.isVisible());
      assert(await failures.evaluate((element) => element.open), 'Show failures without an extra click');
      assert.equal(await rows.count(), n);
      const text = await failures.textContent();
      assert.doesNotMatch(
        text,
        /JBSWY3DPEHPK|DO_NOT_ECHO|secret=|otpauth-migration:\/\/|Paste at least one/i,
      );
      return rows.allTextContents();
    };
    const checkRow = (messages, index, filename, reason) =>
      assert(
        messages.some(
          (row) =>
            row.includes(filename) &&
            new RegExp('(?:image|file)\\s*#?\\s*' + index + '\\b', 'i').test(row) &&
            reason.test(row),
        ),
        'Missing image index, filename or reason for ' + filename,
      );

    // Regression: a real set of 22 valid entries plus one empty detection per image.
    await mockSheets([
      ['', ...synthetic.slice(0, 8)],
      [...synthetic.slice(8, 16), '  '],
      ['\r\n\t', ...synthetic.slice(16)],
    ]);
    await load(['first.png', 'second.png', 'third.png'].map((name) => image(name)));
    assert.equal(await total(), 22);
    assert.match(await page.textContent('#message'), /\b22\b/);
    await noErrors();

    await page.screenshot({ path: path.resolve(__dirname, '../dist/report-22.png'), fullPage: true });
    await mockSheets([['', ' ', '\t\r\n']]);
    await load([image('empty.png')]);
    assert.equal(await total(), 22);
    await noErrors();
    await mockSheets([[synthetic[0], '', synthetic[21]]]);
    await load([image('duplicates.png')]);
    assert.equal(await total(), 22);
    await noErrors();
    await page.click('#reset');

    // Two distinct failures from the same image, a second image with one bad
    // key, and an unreadable file. Valid accounts in both images must survive.
    const first = 'set & one.png';
    const second = 'second.png';
    const corrupt = 'damaged.png';
    await mockSheets([
      ['', synthetic[0], 'otpauth-migration://offline?data=DO_NOT_ECHO%', synthetic[1] + '&digits=9'],
      [synthetic[2], '  ', 'otpauth://totp/test?secret=DO_NOT_ECHO!'],
    ]);
    await load([image(first), image(second), image(corrupt, Buffer.from('invalid image'))]);
    assert.equal(await total(), 2);
    const messages = await report(4);
    await page.screenshot({ path: path.resolve(__dirname, '../dist/report-mixed.png'), fullPage: true });
    await page.click('#failureTitle');
    assert(await page.locator('#failureList').isHidden());
    await page.click('#failureTitle');
    await page.click('#darkTheme');
    await page.setViewportSize({ width: 374, height: 700 });
    await page.screenshot({
      path: path.resolve(__dirname, '../dist/report-mobile.png'),
      fullPage: true,
    });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1064, height: 754 });
    checkRow(messages, 1, first, /invalid|incomplete|malformed|damaged|decode/i);
    checkRow(messages, 1, first, /not supported|unsupported|digits|configuration/i);
    checkRow(messages, 2, second, /invalid|incomplete|malformed|base32|secret/i);
    checkRow(messages, 3, corrupt, /read|decode|open|invalid|damaged|corrupt/i);
    await page.click('#reset');
    assert.equal(await total(), 0);
    await noErrors();

    // Reload to restore the real detector. Each bad image needs its own row.
    await page.reload();
    await load([image('broken.png', fixture('broken')), image('unrelated.png', fixture('unrelated'))]);
    assert.equal(await total(), 0);
    const actual = await report(2);
    await page.screenshot({ path: path.resolve(__dirname, '../dist/report-all.png'), fullPage: true });
    checkRow(actual, 1, 'broken.png', /invalid|incomplete|malformed|damaged|decode/i);
    checkRow(actual, 2, 'unrelated.png', /unsupported|not supported|setup|format|not an OTP/i);
    await load([image('valid.png')]);
    assert.equal(await total(), 1);
    await noErrors();
    assert.deepEqual(errors, []);
    console.log('PASS: 22 accounts, blank results, duplicates, per-image failures, redaction and reset');
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
