'use strict';
const assert = require('node:assert/strict');
require('../src/migration.js');
const { parse, toURI } = Migration;
function v(n) {
  let x = BigInt.asUintN(64, BigInt(n));
  const bytes = [];
  while (x >= 128n) {
    bytes.push(128 + Number(x % 128n));
    x >>= 7n;
  }
  return [...bytes, Number(x)];
}
function f(id, value) {
  if (typeof value === 'number' || typeof value === 'bigint') return [id * 8, ...v(value)];
  const b = Buffer.from(value);
  return [id * 8 + 2, ...v(b.length), ...b];
}
const wrap = (b, encode = encodeURIComponent) =>
  'otpauth-migration://offline?data=' + encode(Buffer.from(b).toString('base64'));
const sample = [72, 101, 108, 108, 111, 33, 222, 173, 190, 239];
const record = [
  ...f(1, sample),
  ...f(2, '예시:테스트+123'),
  ...f(3, '예시'),
  ...f(4, 1),
  ...f(5, 1),
  ...f(6, 2),
];
const other = [
  ...f(1, 'foobar'),
  ...f(2, 'dev'),
  ...f(4, 2),
  ...f(5, 2),
  ...f(6, 1),
  ...f(7, 9007199254740993n),
];
const payload = [
  ...f(1, record),
  ...f(1, other),
  ...f(2, 1),
  ...f(3, 3),
  ...f(4, 1),
  ...f(5, -131),
  ...f(6, 100),
];
const expected = {
  batchId: -131,
  batchSize: 3,
  batchIndex: 1,
  entries: [
    {
      name: '테스트+123',
      issuer: '예시',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA1',
      digits: 6,
      type: 'TOTP',
      period: 30,
      counter: '0',
    },
    {
      name: 'dev',
      issuer: '',
      secret: 'MZXW6YTBOI',
      algorithm: 'SHA256',
      digits: 8,
      type: 'HOTP',
      period: 30,
      counter: '9007199254740993',
    },
  ],
};
for (const encode of [
  encodeURIComponent,
  (s) => s,
  (s) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
]) {
  assert.deepEqual(parse(wrap(payload, encode)), expected);
}
assert.deepEqual(
  parse('otpauth://totp/예시%3A테스트+123?secret=JBSWY3DPEHPK3PXP').entries[0],
  expected.entries[0],
);
assert.deepEqual(
  parse('otpauth://hotp/dev?secret=mzxw6ytboi======&algorithm=SHA256&counter=9007199254740993&digits=8')
    .entries[0],
  expected.entries[1],
);
for (const [input, answer] of [
  ['f', 'MY'],
  ['fo', 'MZXQ'],
  ['foo', 'MZXW6'],
  ['foob', 'MZXW6YQ'],
  ['fooba', 'MZXW6YTB'],
  ['foobar', 'MZXW6YTBOI'],
]) {
  assert.equal(parse(wrap(f(1, [...f(1, input), ...f(6, 2)]))).entries[0].secret, answer);
}
const std = 'otpauth://totp/Example?secret=';
for (const bad of [
  undefined,
  null,
  '',
  'not-a-url',
  'https://example.com/',
  'otpauth-migration://online?data=abc',
  'otpauth-migration://offline?data=@b',
  std + '%',
  std + 'M',
  std + 'MY&secret=MY',
  std + 'MY&digits=9',
  std + 'MY&period=0',
  wrap([10, 90, 1]),
  wrap([10, ...Array(15).fill(255)]),
  wrap(f(1, [])),
  wrap(f(1, f(1, sample))),
  wrap([...f(1, record), ...f(3, 1), ...f(4, 1)]),
  wrap([...f(1, record), ...f(3, 0)]),
  wrap(f(1, [...record, ...f(1, sample)])),
  wrap(f(1, [...f(1, sample), ...f(6, 7)])),
  wrap(f(1, [...f(1, sample), ...f(4, 9), ...f(6, 2)])),
]) {
  assert.throws(
    () => parse(bad),
    (e) => /^[A-Z]/.test(e.message) && !e.message.includes('JBSWY3DPEHPK3PXP'),
  );
}
const [totp, hotp] = expected.entries;
const unicodeURI =
  'otpauth://totp/%EC%98%88%EC%8B%9C:%ED%85%8C%EC%8A%A4%ED%8A%B8%2B123?secret=JBSWY3DPEHPK3PXP&issuer=%EC%98%88%EC%8B%9C&algorithm=SHA1&digits=6&period=30';
assert.equal(toURI(totp), unicodeURI);
assert.equal(
  toURI(hotp),
  'otpauth://hotp/dev?secret=MZXW6YTBOI&algorithm=SHA256&digits=8&counter=9007199254740993',
);
for (const item of [
  ...parse(wrap(payload)).entries,
  { ...totp, issuer: 'A & B', name: 'dev@example.org', algorithm: 'SHA512', period: 45, digits: 8 },
  { ...hotp, issuer: 'D & D', name: "s+123!()%*'?#=/", counter: '18446744073709551615' },
  { ...hotp, counter: '0' },
]) {
  const uri = toURI(item);
  assert.match(uri, /^[A-Za-z0-9.%:\/_~?&=-]+$/);
  assert.deepEqual(parse(uri).entries[0], item);
}
const special = toURI({ ...totp, issuer: 'A:B', name: 'A:B:Me:name!' });
assert.equal(
  special,
  'otpauth://totp/A-B:Me-name%21?secret=JBSWY3DPEHPK3PXP&issuer=A-B&algorithm=SHA1&digits=6&period=30',
);
assert.match(toURI({ ...totp, name: '', issuer: '' }), /^otpauth:\/\/totp\/Account\?/);
assert.equal(toURI({ ...totp, name: '예시:테스트+123' }), unicodeURI);
for (const bad of [
  'otpauth://hotp/name?secret=MY',
  'otpauth://hotp/name?secret=MY&counter=18446744073709551616',
  std + 'ß',
  std + '%20',
  std + '%20====',
  std + 'MY&period=100000',
  std + 'MY&issuer=%E0%A4%A',
  std + 'JBSWY3DPEHPK3PXP&secret=MY',
])
  assert.throws(
    () => parse(bad),
    (e) => /^[A-Z]/.test(e.message) && !e.message.includes('JBSWY3DPEHPK3PXP'),
  );
for (const bad of [
  { ...totp, secret: 'MY&issuer=hidden' },
  { ...totp, algorithm: 'MD5' },
  { ...totp, type: 'steam' },
  { ...totp, digits: 7 },
  { ...totp, period: 0 },
  { ...totp, period: 100000 },
  { ...totp, period: 1.5 },
  { ...hotp, counter: '-1' },
  { ...hotp, counter: 0 },
  { ...hotp, counter: '18446744073709551616' },
  { ...totp, name: '\ud800' },
  null,
])
  assert.throws(
    () => toURI(bad),
    (e) => /^[A-Z]/.test(e.message) && !e.message.includes('JBSWY3DPEHPK3PXP'),
  );
console.log(
  'PASS synthetic migrations, signed batch IDs, Unicode labels, RFC 4648, TOTP/HOTP URI round trips and malformed inputs',
);

{
  const a =
    'otpauth://totp/Test%3Aalpha?secret=JBSWY3DPEHPK3PXP&issuer=Test&digits=8&period=45&algorithm=SHA256';
  const b = 'otpauth://hotp/Test%3Abeta?secret=MZXW6YTBOI&issuer=Test&counter=42';
  const batch = Migration.parseLines('  ' + a + '\r\n\r\n' + b + '\n');
  assert.deepEqual(batch, [parse(a), parse(b)]);
  assert.throws(
    () => Migration.parseLines(a + '\nhttps://example.invalid/?token=private'),
    (e) => e.message.startsWith('Line 2') && !e.message.includes('private'),
  );
  assert.throws(() => Migration.parseLines('  '));
  assert.throws(() => Migration.parseLines((a + '\n').repeat(101)));
  console.log('PASS mixed URI batches and invalid line rejection');
}

{
  for (const blank of ['', ' \n\r\t', '\uFEFF\u200B', '\u0000', undefined, null]) {
    assert.deepEqual(Migration.parseImage(blank), { groups: [], errors: [] });
  }
  const brokenRecord = [...f(2, 'unreadable'), ...f(6, 2)];
  const partial = Migration.parseImage(wrap([...f(1, record), ...f(1, brokenRecord), ...f(1, other)]));
  assert.deepEqual(partial.groups[0].entries, expected.entries);
  assert.equal(partial.errors.length, 1);
  assert.match(partial.errors[0], /^Account 2 .*Missing setup key/);
  const example = 'otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP';
  const lines = Migration.parseImage(
    [
      example,
      '',
      example + '&algorithm=MD5',
      example + '&digits=5',
      'otpauth://totp/unknown?issuer=demo',
    ].join('\n'),
  );
  assert.equal(lines.groups.length, 1);
  assert.equal(lines.errors.length, 3);
  assert.match(lines.errors[0], /^Line 3 .*MD5/);
  assert.match(lines.errors[1], /^Line 4 .*code length/);
  assert.match(lines.errors[2], /^Line 5 .*Missing setup key/);
  assert(!lines.errors.join('').includes('JBSWY3DPEHPK3PXP'));
  console.log('PASS blank data, partial transfers, individual line and record errors');
}
