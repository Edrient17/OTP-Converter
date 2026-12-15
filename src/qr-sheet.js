// Scan a user-selected image locally. Keep camera scans single-shot.
(() => {
  'use strict';
  const padding = 24;
  const maxSymbols = 20;

  // Stop before subdividing an empty region or a thin row of captions.
  function hasDetail({ data, width, height }) {
    let rows = 0;
    for (let y = padding; y < height - padding; y += 2) {
      let changes = 0;
      for (let x = padding; x < width - padding - 1; x++) {
        const offset = 4 * (y * width + x) + 1;
        if (Math.abs(data[offset] - data[offset + 4]) > 28 && ++changes >= 8) {
          if (++rows >= 12) return true;
          break;
        }
      }
    }
    return false;
  }

  // A QR block contains many alternating runs. Look for a quiet strip between
  // blocks, preferring a central split and tolerating labels or thin borders.
  function gutter(image, vertical) {
    const { data, width, height } = image;
    const length = (vertical ? width : height) - 2 * padding;
    const across = (vertical ? height : width) - 2 * padding;
    const stride = vertical ? width * 4 : 4;
    const start = Math.max(48, Math.floor(length * 0.22));
    let best = null,
      quiet = 0;
    for (let i = start; i <= length - start; i++) {
      let j = (padding * (width + 1) + i * (vertical ? 1 : width)) * 4;
      let changes = 0;
      for (let k = 1; k < across; k++, j += stride) {
        if (Math.abs(data[j + 1] - data[j + stride + 1]) > 50 && ++changes > 4) break;
      }
      quiet = changes <= 4 ? quiet + 1 : 0;
      if (quiet < 5) continue;
      const middle = i + 1 - quiet / 2;
      const score = Math.min(quiet, length / 10) - Math.abs(middle - length / 2) / 5;
      if (!best || score > best.score) best = { fraction: middle / length, score };
    }
    return best;
  }

  globalThis.scanSheet = async (img, cancelled = () => false) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    const found = [];
    let nonempty = 0;
    let budget = 26000000,
      calls = 0,
      truncated = false;
    const queue = [{ x: 0, y: 0, w: img.width, h: img.height, depth: 0 }];
    try {
      while (queue.length && !cancelled()) {
        const { x, y, w, h, depth, highResolution } = queue.shift();
        if (Math.min(w, h) < 40) continue;
        const max = highResolution ? 2100 : depth === 0 ? 1280 : 960;
        const scale = Math.min(max / Math.max(w, h), Math.min(w, h) < 280 ? 2 : 1);
        const width = Math.ceil((w * scale) / 8) * 8,
          height = Math.ceil((h * scale) / 8) * 8;
        canvas.width = width + 2 * padding;
        canvas.height = height + 2 * padding;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, x, y, w, h, padding, padding, width, height);
        // Mask already decoded codes before looking for the next symbol.
        for (const box of found) {
          ctx.fillRect(
            padding + ((box.left - x) * width) / w - 2,
            padding + ((box.top - y) * height) / h - 2,
            ((box.right - box.left) * width) / w + 4,
            ((box.bottom - box.top) * height) / h + 4,
          );
        }
        while (!cancelled()) {
          if (++calls > 56 || (budget -= canvas.width * canvas.height) < 0 || nonempty >= maxSymbols) {
            truncated = true;
            queue.length = 0;
            break;
          }
          if (calls > 1) await new Promise((resolve) => setTimeout(resolve, 0));
          if (cancelled()) break;
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          try {
            let code;
            try {
              code = jsQR(pixels.data, pixels.width, pixels.height, {
                inversionAttempts: 'attemptBoth',
              });
            } catch {
              // A partial or malformed code should not block a neighboring one.
            }
            if (code) {
              const loc = code.location;
              const corners = [
                loc.topLeftCorner,
                loc.topRightCorner,
                loc.bottomLeftCorner,
                loc.bottomRightCorner,
              ];
              const xs = corners.map((c) => c.x - padding),
                ys = corners.map((c) => c.y - padding);
              const left = Math.max(0, Math.min(...xs)),
                right = Math.min(width, Math.max(...xs));
              const top = Math.max(0, Math.min(...ys)),
                bottom = Math.min(height, Math.max(...ys));
              if (!(right > left && bottom > top)) break;
              // Mask empty detections too, so the scanner can find adjacent symbols.
              // They must not exhaust the symbol quota or hide a real code on a later pass.
              const blank = Migration.isBlank(code.data);
              if (!blank) nonempty++;
              found.push({
                text: code.data,
                left: x + (left * w) / width,
                top: y + (top * h) / height,
                right: x + (right * w) / width,
                bottom: y + (bottom * h) / height,
              });
              if (
                !blank &&
                Math.max(left, top, width - right, height - bottom) <
                  Math.min(right - left, bottom - top) * 0.6
              )
                break;
              ctx.fillRect(left + padding - 2, top + padding - 2, right - left + 4, bottom - top + 4);
              continue;
            }
            if (!depth && !nonempty && !highResolution && Math.max(w, h) > 1280) {
              queue.unshift({ x, y, w, h, depth, highResolution: true });
              break;
            }
            if (depth >= 5 || !hasDetail(pixels)) break;
            let vertical = width >= height;
            let gap = gutter(pixels, vertical);
            if (!gap) {
              gap = gutter(pixels, !vertical);
              if (gap) vertical = !vertical;
            }
            if (!gap && depth > 0) break;
            const cut = gap?.fraction ?? 0.5;
            const pad = 0.035;
            if (vertical) {
              queue.push(
                { x, y, w: w * (cut + pad), h, depth: depth + 1 },
                { x: x + w * (cut - pad), y, w: w * (1 - cut + pad), h, depth: depth + 1 },
              );
            } else {
              queue.push(
                { x, y, w, h: h * (cut + pad), depth: depth + 1 },
                { x, y: y + h * (cut - pad), w, h: h * (1 - cut + pad), depth: depth + 1 },
              );
            }
            break;
          } finally {
            pixels.data.fill(0);
          }
        }
      }
    } finally {
      canvas.width = canvas.height = 1;
    }
    if (cancelled()) return { texts: [], truncated: false };
    found.sort((a, b) => a.top - b.top || a.left - b.left);
    return { texts: [...new Set(found.map((item) => item.text))], truncated };
  };
})();
