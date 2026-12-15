/* Decodes standard OTP setup URIs and compatible transfer payloads.
 * No I/O, persistent state or console diagnostics. Treat all results as private.
 */
(() => {
  'use strict';
  const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const MALFORMED = 'The OTP data is incomplete or invalid. Try a new QR code from the original app.';
  const UNSUPPORTED =
    'This OTP type or configuration is not supported. Check the original app’s settings.';
  const ALGORITHMS = ['SHA1', 'SHA256', 'SHA512'];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  class InvalidQR extends Error {}
  function check(ok, message = MALFORMED) {
    if (!ok) throw new InvalidQR(message);
  }
  function label(str, limit = 1024) {
    check(typeof str === 'string' && str.length <= limit);
    return str.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  }
  function account(name, issuer) {
    name = label(name, 2049); // Two labels plus an optional separator
    issuer = label(issuer);
    const colon = issuer && name.startsWith(issuer + ':') ? issuer.length : name.indexOf(':');
    if (colon > 0 && colon < name.length - 1) {
      const prefix = name.slice(0, colon).trim();
      if (!issuer || prefix === issuer) {
        issuer = prefix;
        name = name.slice(colon + 1).trim();
      }
    }
    check(name.length <= 1024 && issuer.length <= 1024);
    return { name, issuer };
  }
  function base32(bytes) {
    check(bytes && bytes.length > 0 && bytes.length <= 1024);
    let result = '',
      bits = 0,
      buf = 0;
    for (const byte of bytes) {
      buf = (buf << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        result += BASE32[(buf >>> bits) & 31];
      }
    }
    if (bits) result += BASE32[(buf << (5 - bits)) & 31];
    return result;
  }
  function decode64(data) {
    // Keep literal "+" in Base64 (URLSearchParams treats it as whitespace).
    const s = data.replace(/-/g, '+').replace(/_/g, '/');
    check(/^[A-Za-z0-9+/]+={0,2}$/.test(s));
    const raw = atob(s);
    check(btoa(raw).replace(/=+$/, '') === s.replace(/=+$/, ''));
    return Uint8Array.from(raw, (x) => x.charCodeAt(0));
  }
  // Read the numeric (wire type 0) and length-delimited (2) fields in
  // MigrationPayload and OtpParameters. Counters are 64-bit integers.
  function fields(bytes, schema, repeated = 0) {
    let pos = 0;
    const out = Object.create(null);
    if (repeated) out[repeated] = [];
    function varint() {
      let n = 0n;
      for (let shift = 0n; shift <= 63n; shift += 7n) {
        check(pos < bytes.length);
        const b = bytes[pos++];
        check(shift !== 63n || b <= 1);
        n |= BigInt(b & 127) << shift;
        if (b < 128) return n;
      }
      throw new InvalidQR(MALFORMED);
    }
    while (pos < bytes.length) {
      const tag = Number(varint());
      check(tag >= 8 && tag <= 0xffffffff);
      const field = tag >>> 3,
        wire = tag & 7;
      let value;
      if (wire === 0) value = varint();
      else {
        check(wire === 2 || wire === 1 || wire === 5);
        const len = wire === 2 ? Number(varint()) : wire === 1 ? 8 : 4;
        check(len <= bytes.length - pos);
        value = bytes.subarray(pos, pos + len);
        pos += len;
      }
      if (!(field in schema)) continue;
      check(schema[field] === wire);
      if (field === repeated) {
        check(out[field].length < 128);
        out[field].push(value);
      } else {
        check(!(field in out));
        out[field] = value;
      }
    }
    return out;
  }
  function entry(bytes) {
    const f = fields(bytes, { 1: 2, 2: 2, 3: 2, 4: 0, 5: 0, 6: 0, 7: 0 });
    const algorithm = ['SHA1', 'SHA1', 'SHA256', 'SHA512', 'MD5'][Number(f[4] ?? 0n)];
    const digits = [6, 6, 8][Number(f[5] ?? 0n)];
    const type = f[6] === 2n ? 'TOTP' : f[6] === 1n ? 'HOTP' : '';
    check(type, 'Unsupported transfer type. Expected TOTP or HOTP.');
    check(algorithm, 'Unsupported signing algorithm.');
    check(digits, 'Unsupported code length. Expected 6 or 8 digits.');
    check(f[1]?.length, 'Missing setup key in the transfer record.');
    return {
      ...account(decoder.decode(f[2]), decoder.decode(f[3])),
      secret: base32(f[1]),
      algorithm,
      digits,
      type,
      period: 30,
      counter: String(f[7] ?? 0n),
    };
  }
  // Only a caller reporting individual failures may recover intact sibling records.
  function migration(data, onBadEntry) {
    check(data, 'Missing transfer data. Export this QR again.');
    let bytes;
    try {
      bytes = decode64(data);
    } catch {
      throw new InvalidQR('Invalid transfer encoding. Export this QR again.');
    }
    try {
      const f = fields(bytes, { 1: 2, 2: 0, 3: 0, 4: 0, 5: 0 }, 1);
      const id = f[5] ?? 0n;
      check(id <= 0xffffffffn || id >= 0xffffffff80000000n);
      const batchId = Number(BigInt.asIntN(32, id));
      const batchSize = Number(f[3] ?? 1n);
      const batchIndex = Number(f[4] ?? 0n);
      check(batchSize >= 1 && batchSize <= 4096 && batchIndex < batchSize);
      check(f[1].length, 'This export contains no accounts. Select at least one account and try again.');
      const entries = [];
      for (const [i, record] of f[1].entries()) {
        try {
          const item = entry(record);
          if (onBadEntry) check(item.algorithm !== 'MD5', 'MD5 is not supported.');
          entries.push(item);
        } catch (error) {
          if (!onBadEntry) throw error;
          onBadEntry(i + 1, error instanceof InvalidQR ? error.message : MALFORMED);
        }
      }
      return { batchId, batchSize, batchIndex, entries };
    } finally {
      bytes.fill(0);
    }
  }
  function normalizeKey(value) {
    check(typeof value === 'string' && /^[A-Za-z2-7 ]+={0,6}$/.test(value));
    const secret = value.replace(/ /g, '').toUpperCase();
    check(secret.length > 0 && secret.length <= 1640);
    const key = secret.replace(/=+$/, '');
    const tail = (key.length * 5) % 8;
    check(key.length && tail <= 4 && (BASE32.indexOf(key.slice(-1)) & ((1 << tail) - 1)) === 0);
    check(secret === key || secret.length % 8 === 0);
    return key;
  }
  function normalizeCounter(value) {
    check(typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn);
    return String(BigInt(value));
  }
  function standard(type, name, params) {
    check(params.secret?.trim(), 'Missing setup key. Use the original setup QR.');
    let key;
    try {
      key = normalizeKey(params.secret);
    } catch {
      throw new InvalidQR('Invalid Base32 setup key. Check the original QR.');
    }
    const algorithm = (params.algorithm ?? 'SHA1').toUpperCase().replace(/^SHA-/, 'SHA');
    const digits = params.digits ?? '6',
      period = params.period ?? '30';
    // Keep MD5 visible as unsupported without blocking other accounts in a batch.
    check(
      ALGORITHMS.includes(algorithm) || algorithm === 'MD5',
      'Unsupported algorithm. Use SHA-1, SHA-256, or SHA-512.',
    );
    check(/^[68]$/.test(digits), 'Unsupported code length. Expected 6 or 8 digits.');
    check(/^[1-9]\d{0,4}$/.test(period), 'Invalid time period. Expected 1 to 99999 seconds.');
    let counter = '0';
    if (type === 'HOTP') {
      try {
        counter = normalizeCounter(params.counter);
      } catch {
        throw new InvalidQR('Missing or invalid HOTP counter.');
      }
    }
    return {
      batchId: 0,
      batchSize: 1,
      batchIndex: 0,
      entries: [
        {
          ...account(decodeURIComponent(name), params.issuer || ''),
          secret: key,
          type,
          algorithm,
          digits: Number(digits),
          period: Number(period),
          counter,
        },
      ],
    };
  }
  function parse(text, onBadEntry) {
    try {
      check(typeof text === 'string' && text.length <= 32768);
      text = text.trim();
      check(!/[\u0000-\u001f\u007f#]/.test(text));
      const m = /^(?:otpauth-migration:\/\/offline\/?|otpauth:\/\/(totp|hotp)\/([^?]*))\?(.+)$/i.exec(
        text,
      );
      check(m, 'Unsupported format. Use a standard OTP setup code or a compatible transfer QR.');
      const params = Object.create(null);
      for (const pair of m[3].split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        check(eq > 0);
        const k = decodeURIComponent(pair.slice(0, eq)).toLowerCase();
        check(!(k in params));
        params[k] = decodeURIComponent(pair.slice(eq + 1));
      }
      return m[1] ? standard(m[1].toUpperCase(), m[2], params) : migration(params.data, onBadEntry);
    } catch (e) {
      // Native URI/codec errors can include the input. Only return fixed text.
      throw e instanceof InvalidQR ? e : new InvalidQR(MALFORMED);
    }
  }
  // Accept only explicit OTP links. Never search through unrelated text or open a URL.
  function parseLines(text) {
    check(typeof text === 'string' && text.length <= 262144, 'Paste a smaller group of OTP URIs.');
    const lines = text.split(/\r\n?|\n/);
    const results = [];
    let count = 0;
    for (const [index, raw] of lines.entries()) {
      if (!raw.trim()) continue;
      check(results.length < 100, 'Import up to 100 OTP URIs at once.');
      try {
        const parsed = parse(raw);
        count += parsed.entries.length;
        check(count <= 500, 'Import up to 500 accounts per group.');
        results.push(parsed);
      } catch (e) {
        throw new InvalidQR((lines.length > 1 ? 'Line ' + (index + 1) + ' · ' : '') + e.message);
      }
    }
    check(results.length, 'Paste at least one OTP URI.');
    return results;
  }
  // jsQR may detect empty symbols in a screenshot. Never parse those as pasted data.
  function isBlank(text) {
    return typeof text !== 'string' || /^[\s\u0000\u200B-\u200D\u2060]*$/u.test(text);
  }
  function parseImage(text) {
    const groups = [],
      errors = [];
    if (isBlank(text)) return { groups, errors };
    const lines = text.split(/\r\n?|\n/);
    const nonempty = lines.filter((line) => !isBlank(line)).length;
    if (nonempty > 100) return { groups, errors: ['Too many OTP links in one QR. The limit is 100.'] };
    for (const [index, raw] of lines.entries()) {
      if (isBlank(raw)) continue;
      const prefix = nonempty > 1 ? 'Line ' + (index + 1) + ' · ' : '';
      try {
        const group = parse(raw, (position, reason) => {
          errors.push(prefix + 'Account ' + position + ' · ' + reason);
        });
        if (group.entries.some((item) => item.algorithm === 'MD5')) {
          errors.push(prefix + 'MD5 is not supported.');
        } else if (group.entries.length) groups.push(group);
      } catch (error) {
        errors.push(prefix + (error instanceof InvalidQR ? error.message : MALFORMED));
      }
    }
    return { groups, errors };
  }
  // Key URI format: https://github.com/google/google-authenticator/wiki/Key-Uri-Format
  // Only the issuer/account separator can be a colon. Escape the two parts
  // separately, including punctuation left unescaped by encodeURIComponent.
  function encodeLabel(text) {
    return encodeURIComponent(text.replace(/:/g, '-')).replace(
      /[!'()*]/g,
      (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase(),
    );
  }
  function toURI(item) {
    try {
      const { type, algorithm, digits, period } = item;
      check(
        (type === 'TOTP' || type === 'HOTP') &&
          ALGORITHMS.includes(algorithm) &&
          (digits === 6 || digits === 8),
        UNSUPPORTED,
      );
      const labels = account(item.name ?? '', item.issuer ?? '');
      const issuer = encodeLabel(labels.issuer);
      const path = (issuer ? issuer + ':' : '') + encodeLabel(labels.name || 'Account');
      let query = 'secret=' + normalizeKey(item.secret);
      if (issuer) query += '&issuer=' + issuer;
      query += '&algorithm=' + algorithm + '&digits=' + digits;
      if (type === 'HOTP') {
        query += '&counter=' + normalizeCounter(item.counter);
      } else {
        check(Number.isInteger(period) && period >= 1 && period <= 99999, UNSUPPORTED);
        query += '&period=' + period;
      }
      return 'otpauth://' + type.toLowerCase() + '/' + path + '?' + query;
    } catch (e) {
      throw e instanceof InvalidQR ? e : new InvalidQR(MALFORMED);
    }
  }
  globalThis.Migration = Object.freeze({ parse, parseLines, parseImage, isBlank, toURI });
})();
