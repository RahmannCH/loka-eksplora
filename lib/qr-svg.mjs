// Pure-ESM ISO/IEC 18004 QR Code encoder (Byte mode, versions 1..10, ECC L/M)
// Zero external dependencies; outputs deterministic, CSP-safe SVG (no style="", no inline JS).

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(dataBytes, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(dataBytes.length + ecCount);
  res.set(dataBytes, 0);
  for (let i = 0; i < dataBytes.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(dataBytes.length);
}

// Version specs for versions 1..10
// blocks: array of [count, totalCodewordsPerBlock, dataCodewordsPerBlock]
const VERSION_SPECS = {
  M: [
    null,
    { total: 26, data: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
    { total: 44, data: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
    { total: 70, data: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
    { total: 100, data: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
    { total: 134, data: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
    { total: 172, data: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
    { total: 196, data: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
    { total: 242, data: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
    { total: 292, data: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
    { total: 346, data: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
  ],
  L: [
    null,
    { total: 26, data: 19, ecPerBlock: 7, blocks: [[1, 19]], align: [] },
    { total: 44, data: 34, ecPerBlock: 10, blocks: [[1, 34]], align: [6, 18] },
    { total: 70, data: 55, ecPerBlock: 15, blocks: [[1, 55]], align: [6, 22] },
    { total: 100, data: 80, ecPerBlock: 20, blocks: [[1, 80]], align: [6, 26] },
    { total: 134, data: 108, ecPerBlock: 26, blocks: [[1, 108]], align: [6, 30] },
    { total: 172, data: 136, ecPerBlock: 18, blocks: [[2, 68]], align: [6, 34] },
    { total: 196, data: 156, ecPerBlock: 20, blocks: [[2, 78]], align: [6, 22, 38] },
    { total: 242, data: 194, ecPerBlock: 24, blocks: [[2, 97]], align: [6, 24, 42] },
    { total: 292, data: 232, ecPerBlock: 30, blocks: [[2, 116]], align: [6, 26, 46] },
    { total: 346, data: 274, ecPerBlock: 18, blocks: [[2, 68], [2, 69]], align: [6, 28, 50] }
  ]
};

const ECC_FORMAT_BITS = { L: 0b01, M: 0b00 };

function selectVersion(byteLength, eccLevel) {
  const table = VERSION_SPECS[eccLevel] || VERSION_SPECS.M;
  for (let v = 1; v <= 10; v++) {
    const spec = table[v];
    const countBits = v <= 9 ? 8 : 16;
    const totalBitsNeeded = 4 + countBits + byteLength * 8;
    if (totalBitsNeeded <= spec.data * 8) {
      return { version: v, spec };
    }
  }
  const maxBytes = Math.floor((table[10].data * 8 - 20) / 8);
  throw new Error(`Payload QR terlalu panjang (${byteLength} byte, maksimal ${maxBytes} byte untuk ECC ${eccLevel}).`);
}

function encodeDataCodewords(bytes, version, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  // Character count
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  // Data bytes
  for (const b of bytes) {
    pushBits(b, 8);
  }
  // Terminator (up to 4 zero bits)
  const capBits = spec.data * 8;
  const termLen = Math.min(4, capBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byteVal = 0;
    for (let j = 0; j < 8; j++) byteVal = (byteVal << 1) | bits[i + j];
    codewords.push(byteVal);
  }

  let padIdx = 0;
  while (codewords.length < spec.data) {
    codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }
  return new Uint8Array(codewords);
}

function interleaveBlocks(dataBytes, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  let maxDataLen = 0;

  for (const [count, dataLen] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const slice = dataBytes.slice(offset, offset + dataLen);
      offset += dataLen;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
      if (dataLen > maxDataLen) maxDataLen = dataLen;
    }
  }

  const out = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      if (i < ec.length) out.push(ec[i]);
    }
  }
  return out;
}

function createMatrix(size) {
  return {
    size,
    modules: Array.from({ length: size }, () => new Uint8Array(size)),
    isFunc: Array.from({ length: size }, () => new Uint8Array(size))
  };
}

function setFuncModule(m, r, c, dark) {
  if (r < 0 || c < 0 || r >= m.size || c >= m.size) return;
  m.modules[r][c] = dark ? 1 : 0;
  m.isFunc[r][c] = 1;
}

function drawFinderPattern(m, topR, topC) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = topR + dr;
      const c = topC + dc;
      if (r < 0 || c < 0 || r >= m.size || c >= m.size) continue;
      const inBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
      const isDark =
        !inBorder &&
        (dr === 0 ||
          dr === 6 ||
          dc === 0 ||
          dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      setFuncModule(m, r, c, isDark);
    }
  }
}

function drawAlignmentPattern(m, centerR, centerC) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFuncModule(m, centerR + dr, centerC + dc, dist !== 1);
    }
  }
}

function drawFunctionPatterns(m, version, alignCoords) {
  const n = m.size;
  drawFinderPattern(m, 0, 0);
  drawFinderPattern(m, 0, n - 7);
  drawFinderPattern(m, n - 7, 0);

  // Timing strips
  for (let i = 8; i < n - 8; i++) {
    const dark = i % 2 === 0;
    setFuncModule(m, 6, i, dark);
    setFuncModule(m, i, 6, dark);
  }

  // Alignment patterns (skipping corners occupied by finders)
  for (let i = 0; i < alignCoords.length; i++) {
    for (let j = 0; j < alignCoords.length; j++) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === alignCoords.length - 1;
      const isBotLeft = i === alignCoords.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBotLeft) continue;
      drawAlignmentPattern(m, alignCoords[i], alignCoords[j]);
    }
  }

  // Dark module
  setFuncModule(m, 4 * version + 9, 8, true);

  // Reserve format info cells (values filled after mask selection)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFuncModule(m, 8, i, false);
      setFuncModule(m, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFuncModule(m, 8, n - 8 + i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFuncModule(m, n - 7 + i, 8, false);
  }

  // Version info for versions >= 7
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const verBits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((verBits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFuncModule(m, a, b, dark);
      setFuncModule(m, b, a, dark);
    }
  }
}

function placeCodewords(m, codewords) {
  const n = m.size;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (m.isFunc[r][c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byteVal = codewords[bitIndex >>> 3];
          dark = ((byteVal >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        m.modules[r][c] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(m, mask) {
  const n = m.size;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!m.isFunc[r][c] && maskCondition(mask, r, c)) {
        m.modules[r][c] ^= 1;
      }
    }
  }
}

function drawFormatInfo(m, eccLevel, mask) {
  const n = m.size;
  const data = ((ECC_FORMAT_BITS[eccLevel] ?? 0) << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i < 15; i++) {
    const dark = ((bits >>> i) & 1) === 1;
    // Vertical strip top-left & bottom-left
    if (i < 6) m.modules[i][8] = dark ? 1 : 0;
    else if (i < 8) m.modules[i + 1][8] = dark ? 1 : 0;
    else m.modules[n - 15 + i][8] = dark ? 1 : 0;

    // Horizontal strip top-right & top-left
    if (i < 8) m.modules[8][n - 1 - i] = dark ? 1 : 0;
    else if (i < 9) m.modules[8][15 - i] = dark ? 1 : 0;
    else m.modules[8][14 - i] = dark ? 1 : 0;
  }
}

function computePenalty(m) {
  const n = m.size;
  const mod = m.modules;
  let penalty = 0;

  // N1: 5+ consecutive same-color modules in row or col
  for (let r = 0; r < n; r++) {
    let runColor = mod[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (mod[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = mod[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = mod[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (mod[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = mod[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const sum = mod[r][c] + mod[r][c + 1] + mod[r + 1][c] + mod[r + 1][c + 1];
      if (sum === 0 || sum === 4) penalty += 3;
    }
  }

  // N3: finder-like 1:1:3:1:1 patterns
  const matchPattern = (arr) => {
    for (let i = 0; i <= arr.length - 11; i++) {
      const a =
        arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 &&
        arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 &&
        arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0;
      const b =
        arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 &&
        arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 &&
        arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1;
      if (a || b) penalty += 40;
    }
  };
  for (let r = 0; r < n; r++) matchPattern(mod[r]);
  const colArr = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) colArr[r] = mod[r][c];
    matchPattern(colArr);
  }

  // N4: dark/total ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) darkCount += mod[r][c];
  }
  const pct = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function encodeQrMatrix(text, options = {}) {
  if (typeof text !== 'string' || !text.length) {
    throw new Error('Teks QR tidak boleh kosong.');
  }
  const eccLevel = options.ecc === 'L' ? 'L' : 'M';
  const bytes = new TextEncoder().encode(text);
  const { version, spec } = selectVersion(bytes.length, eccLevel);
  const size = 17 + 4 * version;

  const dataCodewords = encodeDataCodewords(bytes, version, spec);
  const stream = interleaveBlocks(dataCodewords, spec);

  const matrix = createMatrix(size);
  drawFunctionPatterns(matrix, version, spec.align);
  placeCodewords(matrix, stream);

  let bestMask = 0;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(matrix, mask);
    drawFormatInfo(matrix, eccLevel, mask);
    const p = computePenalty(matrix);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
    }
    applyMask(matrix, mask);
  }

  applyMask(matrix, bestMask);
  drawFormatInfo(matrix, eccLevel, bestMask);

  return {
    version,
    size,
    ecc: eccLevel,
    mask: bestMask,
    modules: matrix.modules
  };
}

function sanitizeSvgColor(value, fallback) {
  if (typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

export function generateQrSvg(text, options = {}) {
  const { size, modules } = encodeQrMatrix(text, options);
  const quietZone = Number.isInteger(options.quietZone) && options.quietZone >= 0 && options.quietZone <= 8
    ? options.quietZone
    : 4;
  const viewSize = size + quietZone * 2;
  const pixelSize = Number.isInteger(options.size) && options.size >= 64 && options.size <= 1024
    ? options.size
    : 220;
  const fg = sanitizeSvgColor(options.fg, '#021446');
  const bg = sanitizeSvgColor(options.bg, '#FFFFFF');
  const label = typeof options.label === 'string' && options.label.trim()
    ? options.label.trim().replace(/[<>&"']/g, '')
    : 'Kode QR Absensi Kabinet Loka Eksplora';

  const parts = [];
  for (let r = 0; r < size; r++) {
    let runStart = -1;
    for (let c = 0; c <= size; c++) {
      const dark = c < size && modules[r][c] === 1;
      if (dark && runStart === -1) {
        runStart = c;
      } else if (!dark && runStart !== -1) {
        const w = c - runStart;
        parts.push(`M${runStart + quietZone},${r + quietZone}h${w}v1h-${w}z`);
        runStart = -1;
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${pixelSize}" height="${pixelSize}" role="img" aria-label="${label}" shape-rendering="crispEdges">`,
    `<rect width="${viewSize}" height="${viewSize}" fill="${bg}"/>`,
    `<path d="${parts.join('')}" fill="${fg}"/>`,
    '</svg>'
  ].join('');
}

export function generateQrDataUri(text, options = {}) {
  const svg = generateQrSvg(text, options);
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}
