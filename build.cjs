'use strict';

// Build a self-contained HTML file. Never load scripts, images or fonts remotely.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const here = (file) => path.join(__dirname, file);
const read = (file) =>
  fs
    .readFileSync(here(file), 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');

function fill(source, token, value) {
  if (!source.includes(token) || source.indexOf(token) !== source.lastIndexOf(token)) {
    throw new Error('Expected exactly one ' + token + ' placeholder');
  }
  return source.replace(token, () => value);
}

function notice(file) {
  // Ensure the file attribution stays in the distributed copy of the code.
  const text = read(file);
  if (text.includes('*/')) throw new Error('Unexpected comment terminator in ' + file);
  return '/* ' + file + '\n' + text + '\n*/\n';
}

const demo = fs.readFileSync(here('tests/fixtures/single.png')).toString('base64');
const scripts = [
  read('src/theme.js'),
  notice('vendor/jsQR-LICENSE.txt') + read('vendor/jsQR.js'),
  notice('vendor/qrcode-LICENSE.txt') + read('vendor/qrcode.js'),
  notice('LICENSE') + notice('THIRD_PARTY_NOTICES.md') + read('src/migration.js'),
  read('src/qr-sheet.js'),
  fill(read('src/app.js'), '%%DEMO%%', demo),
];
const styles = read('src/styles.css');
if (scripts.some((body) => /<\/script/i.test(body)) || /<\/style/i.test(styles)) {
  throw new Error('Unexpected end tag in inline source');
}

// The HTML parser normalizes newlines to LF, as does read() before hashing.
const hashes = scripts.map(
  (body) => "'sha256-" + crypto.createHash('sha256').update(body, 'utf8').digest('base64') + "'",
);
let html = fill(read('src/ui.html'), '%%HASHES%%', hashes.join(' '));
html = fill(html, '%%STYLE%%', styles);
html = fill(html, '%%THEME%%', '<script>' + scripts[0] + '</script>');
html = fill(
  html,
  '%%SCRIPTS%%',
  scripts
    .slice(1)
    .map((body) => '<script>' + body + '</script>')
    .join('\n'),
);
const target = here('dist/OTP-Converter.html');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, html, 'utf8');
console.log(target);
