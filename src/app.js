(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const host =
    location.hostname === 'otp.localhost' && location.protocol === 'https:' && window.chrome?.webview;
  const video = document.querySelector('video');
  const sampleData = '%%DEMO%%';
  let entries = [],
    batches = new Map(),
    demo = false,
    busy = false,
    generation = 0;
  let live = false,
    stream,
    serial = 0,
    frameTimer,
    stopTimer,
    cams = [];
  let mode = 'key',
    qrTimer;
  let shown, hideTimer, toastTimer, clipTimer, pending, inactivity;
  const node = (tag, cls, txt) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  function action(icon, cls, label, text) {
    const b = node('button', cls);
    b.title = label;
    b.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '#i-' + icon);
    svg.setAttribute('class', 'ic');
    svg.append(use);
    b.append(svg);
    if (text) b.append(text);
    return b;
  }
  function toast(text) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').hidden = !text;
    if (text) toastTimer = setTimeout(() => toast(''), 3600);
  }
  function message(text, warn = false) {
    $('message').hidden = !text;
    $('message').className = warn ? 'warn' : '';
    $('message').textContent = text;
  }
  function reportFailures(errors = []) {
    const panel = $('failures');
    const list = $('failureList');
    panel.hidden = errors.length === 0;
    panel.open = errors.length > 0;
    $('failureTitle').textContent = errors.length
      ? errors.length + (errors.length === 1 ? ' import error' : ' import errors')
      : '';
    list.replaceChildren();
    for (const { image, name, qr, reason } of errors) {
      const row = node('li', '');
      const label = node('strong', '', 'Image ' + image + (qr ? ' · QR ' + qr : ''));
      if (name) {
        const basename = node('bdi', '', name);
        label.append(' · ', basename);
      }
      row.append(label, node('span', '', reason));
      list.append(row);
    }
    list.scrollTop = 0;
  }
  function hide() {
    clearTimeout(hideTimer);
    if (!shown) return;
    shown.el.textContent = '';
    shown.el.hidden = true;
    shown.btn.setAttribute('aria-pressed', 'false');
    shown = null;
  }
  function reveal(el, btn, entry) {
    const same = shown?.el === el;
    hide();
    if (same) return;
    shown = { el, btn };
    btn.setAttribute('aria-pressed', 'true');
    el.textContent = mode === 'uri' ? Migration.toURI(entry) : entry.secret;
    el.hidden = false;
    el.scrollIntoView({ block: 'nearest' });
    hideTimer = setTimeout(hide, 20000);
  }
  let qrIndex = -1;
  function closeQR() {
    qrIndex = -1;
    $('qrNav').hidden = true;
    $('qrStep').textContent = '';
    clearTimeout(qrTimer);
    $('outQR').width = $('outQR').height = 1;
    $('who').textContent = $('qrNote').textContent = '';
    if ($('codeBox').open) $('codeBox').close();
  }
  function settings(item) {
    const timing = item.type === 'HOTP' ? 'Counter ' + item.counter : item.period + 's';
    return [item.type, item.algorithm.replace('SHA', 'SHA-'), item.digits + ' digits', timing].join(
      ' · ',
    );
  }
  function showQR(item) {
    hide();
    toast('');
    try {
      const uri = Migration.toURI(item);
      if (uri.length > 2331) throw new Error();
      const qr = qrcode(0, 'M');
      qr.addData(uri, 'Byte');
      qr.make();
      const n = qr.getModuleCount(),
        scale = 6;
      const c = $('outQR'),
        g = c.getContext('2d');
      c.width = c.height = (n + 8) * scale;
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = 'black';
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          if (qr.isDark(y, x)) g.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
        }
      $('who').textContent = [item.issuer, item.name].filter(Boolean).join(' · ') || 'Account';
      $('qrNote').textContent = settings(item);
      const available = entries.filter((entry) => entry.algorithm !== 'MD5');
      qrIndex = available.indexOf(item);
      $('qrNav').hidden = available.length < 2 || qrIndex < 0;
      $('prevQR').disabled = qrIndex <= 0;
      $('nextQR').disabled = qrIndex >= available.length - 1;
      $('qrStep').textContent = qrIndex + 1 + ' of ' + available.length;
      if (!$('codeBox').open) $('codeBox').showModal();
      clearTimeout(qrTimer);
      qrTimer = setTimeout(closeQR, 60000);
    } catch {
      closeQR();
      toast('Unable to fit this account into a QR code. Use the OTP URI or setup key.');
    }
  }
  function moveQR(delta) {
    if (!$('codeBox').open || qrIndex < 0) return;
    const to = entries.filter((entry) => entry.algorithm !== 'MD5')[qrIndex + delta];
    if (to) showQR(to);
  }
  $('prevQR').onclick = () => moveQR(-1);
  $('nextQR').onclick = () => moveQR(1);
  $('codeBox').onkeydown = (e) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      moveQR(e.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  $('codeBox').oncancel = closeQR;
  $('done').onclick = $('closeCode').onclick = closeQR;
  function closeInput() {
    $('uriInput').value = '';
    $('inputError').hidden = true;
    if ($('inputBox').open) $('inputBox').close();
  }
  $('inputBox').oncancel = $('cancelInput').onclick = closeInput;
  $('paste').onclick = () => {
    stop();
    hide();
    toast('');
    $('inputBox').showModal();
  };
  $('uriInput').onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      $('submitInput').click();
    }
  };
  $('submitInput').onclick = () => {
    let info;
    try {
      info = Migration.parseLines($('uriInput').value);
    } catch (e) {
      $('uriInput').value = '';
      $('inputError').textContent = e.message;
      $('inputError').hidden = false;
      $('uriInput').focus();
      return;
    }
    closeInput();
    if (demo) reset(true);
    reportFailures();
    const n = addAll(info);
    message(summary(n));
    draw();
    if (n) focusFirstNew(n);
    if (window.innerWidth <= 735) document.querySelector('.result').scrollIntoView({ block: 'nearest' });
  };
  function summary(n) {
    return n
      ? 'Added ' + n + ' account' + (n === 1 ? '' : 's') + '.'
      : 'Already imported. No duplicates added.';
  }
  function reset(silent = false) {
    closeQR();
    closeInput();
    mode = 'key';
    generation++;
    busy = false;
    stop();
    hide();
    if ($('ask').open) $('ask').close();
    pending = null;
    if (host) host.postMessage('clear');
    entries = [];
    reportFailures();
    batches.clear();
    demo = false;
    $('files').value = '';
    message('');
    draw();
    toast(silent ? '' : 'Account list cleared.');
  }
  function touch() {
    clearTimeout(inactivity);
    inactivity = setTimeout(() => {
      if (entries.length || busy || live || $('inputBox').open || !$('failures').hidden) {
        reset(true);
        message('Accounts cleared after 5 minutes of inactivity.');
      }
    }, 300000);
  }
  const tabs = [...$('formats').querySelectorAll('button')];
  for (const tab of tabs)
    tab.onclick = () => {
      const pos = $('list').scrollTop;
      mode = tab.dataset.mode;
      toast('');
      draw();
      $('list').scrollTop = pos;
    };
  function draw() {
    $('formats').hidden = !entries.length;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode));
    hide();
    $('count').textContent = entries.length;
    $('empty').hidden = !!entries.length;
    $('list').hidden = !entries.length;
    $('list').replaceChildren();
    $('batches').replaceChildren();
    for (const b of batches.values()) {
      if (b.seen.size === b.size) continue;
      const missing = [];
      for (let i = 0; i < b.size && missing.length < 6; i++) if (!b.seen.has(i)) missing.push(i + 1);
      $('batches').append(
        node(
          'div',
          '',
          'Read ' +
            b.seen.size +
            ' of ' +
            b.size +
            ' codes. Still missing ' +
            missing.join(', ') +
            (b.size - b.seen.size > 6 ? '…' : '.'),
        ),
      );
    }
    $('batches').hidden = !$('batches').childElementCount;
    entries.forEach((item, index) => {
      const title = item.issuer || item.name || 'Account ' + (index + 1);
      const wrap = node('div', 'account');
      const row = node('div', 'entry');
      const text = node('div', 'details');
      const h = node('b', '', title);
      h.dir = 'auto';
      text.append(h);
      if (item.name && item.issuer && item.name !== item.issuer)
        text.append(node('span', 'name', item.name));
      const custom =
        item.algorithm !== 'SHA1' || item.digits !== 6 || item.period !== 30 || item.type === 'HOTP';
      const ok = item.algorithm !== 'MD5';
      text.append(
        node(
          'span',
          'params' + (custom || !ok ? ' custom' : ''),
          ok ? settings(item) : 'MD5 is unsupported.',
        ),
      );
      row.append(node('div', 'avatar', Array.from(title)[0].toUpperCase()), text);
      wrap.append(row);
      if (ok) {
        const controls = node('div', 'actions');
        controls.dataset.mode = mode;
        if (mode === 'qr') {
          const show = action('qr', 'primary', 'Show setup QR code', 'Show QR');
          show.onclick = () => showQR(item);
          controls.append(show);
        } else {
          const isURI = mode === 'uri';
          const kind = isURI ? 'URI' : 'key';
          const peek = action('eye', 'icon', 'Show ' + kind + ' for 20 seconds or hide it');
          peek.setAttribute('aria-pressed', 'false');
          const copy = action(
            item.copied === mode ? 'check' : 'copy',
            'primary',
            'Copy ' + kind,
            'Copy ' + kind,
          );
          const secret = node('div', 'secret');
          secret.hidden = true;
          peek.onclick = () => reveal(secret, peek, item);
          copy.onclick = () => {
            hide();
            if (pending) return;
            pending = { item, copy, mode };
            if (host)
              host.postMessage(isURI ? 'copyuri:' + Migration.toURI(item) : 'copy:' + item.secret);
            else $('ask').showModal();
          };
          controls.append(peek, copy);
          wrap.append(secret);
        }
        row.append(controls);
      }
      $('list').append(wrap);
    });
    locks();
  }
  function copied() {
    if (!pending) return;
    const { item, copy } = pending;
    pending = null;
    item.copied = copy.parentElement.dataset.mode;
    copy.querySelector('use').setAttribute('href', '#i-check');
    toast(
      (item.copied === 'uri' ? 'OTP URI' : 'Setup key') + ' copied. Paste it into your authenticator.',
    );
    if (host) {
      clearInterval(clipTimer);
      const end = Date.now() + 30000;
      const tick = () =>
        ($('clipText').textContent =
          'Clipboard clears in ' + Math.max(0, Math.ceil((end - Date.now()) / 1000)) + 's');
      $('clearZone').hidden = false;
      tick();
      clipTimer = setInterval(tick, 500);
    }
  }
  function failed() {
    pending = null;
    toast('Copy failed. Try again or use the eye button to reveal the value.');
  }
  if (host) {
    document.body.classList.add('native');
    host.addEventListener('message', (e) => {
      if (e.data === 'copied') copied();
      if (e.data === 'failed') failed();
      if (e.data === 'cleared') {
        clearInterval(clipTimer);
        $('clearZone').hidden = true;
      }
    });
    $('clear').onclick = () => host.postMessage('clear');
  }
  $('safety').textContent =
    'Anyone with your key, QR code, or URI can generate your codes. ' +
    (host
      ? 'Copy buttons request exclusion from Windows clipboard history and sync. If unchanged, the clipboard is cleared after 30 seconds. Quit third-party clipboard managers before copying.'
      : 'Your browser cannot exclude copied secrets from clipboard history or clear them automatically. Disable clipboard sync and clear your clipboard after use.');
  $('no').onclick = () => $('ask').close();
  $('ask').oncancel = () => {
    pending = null;
  };
  $('no').addEventListener('click', () => {
    pending = null;
  });
  $('yes').onclick = async () => {
    const old = pending;
    $('ask').close();
    if (!old) return;
    try {
      await navigator.clipboard.writeText(
        old.mode === 'uri' ? Migration.toURI(old.item) : old.item.secret,
      );
      if (pending === old) copied();
    } catch {
      if (pending === old) failed();
    }
  };
  function addAll(groups) {
    return groups.reduce((total, group) => total + add(group), 0);
  }
  function add(parsed) {
    if (parsed.batchSize > 1) {
      const id = parsed.batchId + '-' + parsed.batchSize;
      if (!batches.has(id)) batches.set(id, { size: parsed.batchSize, seen: new Set() });
      batches.get(id).seen.add(parsed.batchIndex);
    }
    let n = 0;
    for (const item of parsed.entries) {
      if (
        entries.some((prev) =>
          ['secret', 'issuer', 'name', 'period', 'algorithm', 'digits', 'type', 'counter'].every(
            (k) => prev[k] === item[k],
          ),
        )
      )
        continue;
      entries.push(item);
      n++;
    }
    return n;
  }
  function locks() {
    $('paste').disabled = $('choose').disabled = $('demo').disabled = $('camera').disabled = busy;
    $('reset').disabled = !(entries.length || live || busy || !$('message').hidden);
  }
  const invalid = 'No readable QR code. Try a clear crop with a white margin around each code.';
  class Problem extends Error {}
  function parse(text) {
    try {
      return Migration.parseLines(text);
    } catch (err) {
      throw new Problem(err.message);
    }
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  function decode(source, w, h, max, square = false) {
    const sw = square ? Math.min(w, h) : w,
      sh = square ? Math.min(w, h) : h;
    const scale = Math.min(max / Math.max(sw, sh), Math.min(sw, sh) < 280 ? 2 : 1);
    const width = Math.ceil((sw * scale) / 8) * 8,
      height = Math.ceil((sh * scale) / 8) * 8;
    if (width < 48 || height < 48) return null;
    const padding = 24;
    canvas.width = width + 2 * padding;
    canvas.height = height + 2 * padding;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh, padding, padding, width, height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    try {
      return (
        jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })?.data ??
        null
      );
    } catch {
      return null;
    } finally {
      pixels.data.fill(0);
      canvas.width = 1;
      canvas.height = 1;
    }
  }
  async function imageQR(file, token) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
      throw new Problem('Choose a PNG, JPG, or WebP image.');
    if (file.size > 20 * 1024 * 1024) throw new Problem('Choose an image under 20 MB.');
    let img;
    try {
      img = await createImageBitmap(file);
    } catch {
      throw new Problem('Cannot open this image. The file may be damaged or mislabeled.');
    }
    try {
      if (token !== generation) return;
      if (img.width * img.height > 45000000)
        throw new Problem('Image too large. Crop to the QR code and try again.');
      const result = await scanSheet(img, () => token !== generation);
      if (token !== generation) return;
      const texts = result.texts.filter((text) => !Migration.isBlank(text));
      if (!result.texts.length) {
        // Distinguish unreadable images from a QR that decoded to an empty string.
        let detected = false;
        for (const [size, center] of [
          [2100, false],
          [780, true],
        ]) {
          const raw = decode(img, img.width, img.height, size, center);
          if (raw !== null) detected = true;
          if (!Migration.isBlank(raw)) {
            texts.push(raw);
            break;
          }
        }
        if (!detected) throw new Problem(invalid);
      }
      return { texts, truncated: result.truncated };
    } finally {
      img.close();
    }
  }
  async function read(files, example = false) {
    if (!files.length || busy) return;
    reportFailures();
    toast('');
    if (files.length > 60) {
      message('Choose up to 60 images at a time.', true);
      locks();
      return;
    }
    stop();
    if (demo) reset(true);
    touch();
    hide();
    demo = example;
    busy = true;
    locks();
    const token = ++generation;
    const failures = [];
    const limits = [];
    let num = 0,
      seen = 0;
    for (const [index, file] of files.entries()) {
      const image = index + 1;
      // Only safe labels and fixed parser messages go in the report, never raw QR data.
      const name = file.name || (example ? 'Sample' : '');
      const fail = (reason, qr = 0) => failures.push({ image, name, qr, reason });
      message('Reading image ' + image + ' / ' + files.length);
      try {
        const info = await imageQR(file, token);
        if (token !== generation) return;
        if (info.truncated) limits.push(image);
        for (const [i, text] of info.texts.entries()) {
          const { groups, errors } = Migration.parseImage(text);
          seen += groups.length;
          num += addAll(groups);
          for (const reason of errors) fail(reason, i + 1);
        }
      } catch (e) {
        if (token !== generation) return;
        fail(e instanceof Problem ? e.message : 'Could not process this image. Try a new image.');
      }
    }
    busy = false;
    const status =
      example && num
        ? 'Sample account. Import a real code to replace it.'
        : seen
          ? summary(num)
          : failures.length
            ? 'No accounts added.'
            : 'No account data found.';
    const hint = limits.length
      ? ' Scan limit reached on image ' + limits.join(', ') + '. Check for missing codes.'
      : '';
    message(status + hint, limits.length > 0);
    reportFailures(failures);
    draw();
    if (num) focusFirstNew(num);
    if (window.innerWidth <= 735) document.querySelector('.result').scrollIntoView({ block: 'nearest' });
  }
  $('choose').onclick = () => $('files').click();
  $('files').onchange = () => {
    const f = [...$('files').files];
    $('files').value = '';
    read(f);
  };
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!busy && !document.querySelector('dialog[open]')) $('drop').classList.add('over');
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) $('drop').classList.remove('over');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    $('drop').classList.remove('over');
    if (!document.querySelector('dialog[open]')) read([...e.dataTransfer.files]);
  });
  $('demo').onclick = () =>
    read(
      [new Blob([Uint8Array.from(atob(sampleData), (s) => s.charCodeAt(0))], { type: 'image/png' })],
      true,
    );
  function focusFirstNew(n) {
    const list = $('list');
    const first = list.children[entries.length - n];
    if (first) list.scrollTop += first.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }
  function stop() {
    serial++;
    live = false;
    clearTimeout(frameTimer);
    clearTimeout(stopTimer);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    stream = null;
    $('live').hidden = true;
    $('drop').hidden = $('camera').hidden = false;
    locks();
  }
  function cameraError(msg) {
    stop();
    message(msg, true);
    locks();
  }
  async function start(id) {
    if (busy) return;
    if (demo) reset(true);
    stop();
    hide();
    message('');
    reportFailures();
    const token = ++serial;
    live = true;
    locks();
    $('drop').hidden = $('camera').hidden = true;
    $('live').hidden = false;
    $('switch').hidden = true;
    $('camText').textContent = 'Opening camera…';
    stopTimer = setTimeout(
      () => cameraError('Camera stopped after 2 minutes. Start a new scan to continue.'),
      120000,
    );
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        return cameraError('Camera unavailable. Choose an image instead.');
      const cam = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }),
        },
      });
      if (token !== serial) {
        cam.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = cam;
      video.srcObject = cam;
      await video.play();
      if (token !== serial) return;
      $('camText').textContent = 'Fit the entire QR code inside the frame.';
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          if (token !== serial) return;
          cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
          $('switch').hidden = cams.length < 2;
        })
        .catch(() => {});
      const track = cam.getVideoTracks()[0];
      track.onended = () => {
        if (token === serial) cameraError('Camera disconnected. Reconnect it and try again.');
      };
      let i = 0;
      function next() {
        if (token !== serial) return;
        try {
          if (video.readyState >= 2) {
            const text = decode(
              video,
              video.videoWidth,
              video.videoHeight,
              ++i % 3 === 0 ? 1440 : 960,
              i % 2 === 1,
            );
            if (!Migration.isBlank(text)) {
              const parsed = parse(text);
              stop();
              const n = addAll(parsed);
              message(summary(n));
              draw();
              if (n) focusFirstNew(n);
              touch();
              if (window.innerWidth <= 735)
                document.querySelector('.result').scrollIntoView({ block: 'nearest' });
              return;
            }
          }
          frameTimer = setTimeout(next, 210);
        } catch (e) {
          cameraError(e instanceof Problem ? e.message : 'Could not read the camera image. Try again.');
        }
      }
      next();
    } catch (e) {
      if (token !== serial) return;
      cameraError(
        e.name === 'NotAllowedError'
          ? 'Allow camera access in your system and app settings, or choose an image.'
          : e.name === 'NotFoundError'
            ? 'No camera found. Connect a camera or choose an image.'
            : 'Camera unavailable. Close other camera apps or choose an image.',
      );
    }
  }
  $('camera').onclick = () => start();
  $('cancel').onclick = stop;
  $('switch').onclick = () => {
    const id = stream?.getVideoTracks()[0]?.getSettings().deviceId;
    if (cams.length > 1)
      start(cams[(cams.findIndex((d) => d.deviceId === id) + 1) % cams.length].deviceId);
  };
  $('reset').onclick = () => reset();
  $('help').onclick = () => {
    toast('');
    stop();
    hide();
    $('guide').showModal();
  };
  document.querySelectorAll('.close').forEach((btn) => (btn.onclick = () => $('guide').close()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (live) stop();
      hide();
    }
  });
  window.addEventListener('blur', () => {
    hide();
    closeQR();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hide();
      closeQR();
      if (live) stop();
    }
  });
  window.addEventListener('pagehide', () => reset(true));
  for (const ev of ['pointerdown', 'keydown', 'wheel'])
    document.addEventListener(ev, touch, { passive: true });
  draw();
})();
