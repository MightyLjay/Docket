// @ts-check
/**
 * A small QR code encoder, with no dependencies.
 *
 * encodeQR turns a string into a grid of dark and light modules. The text is
 * sent as UTF-8 bytes (byte mode), in the smallest of the 40 QR versions that
 * holds it at the chosen error correction level: L, M, Q or H recover about
 * 7%, 15%, 25% and 30% of a damaged code. All eight masks are tried and the
 * one that scores lowest on the standard penalty rules is kept.
 *
 * qrToSvg draws the grid as a compact SVG: a white background and a single
 * black path with one subpath per horizontal run of dark modules.
 */

/** @typedef {'L' | 'M' | 'Q' | 'H'} Ecc */
/** @typedef {{ size: number, modules: boolean[][] }} QR */

// Per version 1-40 (index 0 unused), in the order L, M, Q, H: the number of
// error correction codewords in each block, and the number of blocks.
const EC_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NUM_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
const ECC_INDEX = { L: 0, M: 1, Q: 2, H: 3 };
const ECC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1, as log tables.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

/** @param {number} a @param {number} b */
const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/**
 * The generator polynomial of the given degree, highest term dropped,
 * coefficients from the highest power down.
 * @param {number} degree
 */
function rsGenerator(degree) {
  const poly = new Array(degree).fill(0);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      poly[j] = gfMul(poly[j], root);
      if (j + 1 < degree) poly[j] ^= poly[j + 1];
    }
    root = gfMul(root, 2);
  }
  return poly;
}

/**
 * The Reed-Solomon error correction codewords for one block of data.
 * @param {number[]} data
 * @param {number[]} generator
 */
function rsRemainder(data, generator) {
  const rem = new Array(generator.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ /** @type {number} */ (rem.shift());
    rem.push(0);
    for (let i = 0; i < rem.length; i++) rem[i] ^= gfMul(generator[i], factor);
  }
  return rem;
}

/**
 * Centres of the alignment patterns along each axis.
 * @param {number} version
 */
function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let pos = version * 4 + 10; result.length < count; pos -= step) result.splice(1, 0, pos);
  return result;
}

/**
 * How many codewords (data plus error correction) fit in a version.
 * @param {number} version
 */
function totalCodewords(version) {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (version >= 7) bits -= 36;
  }
  return Math.floor(bits / 8);
}

/** @param {number} version @param {Ecc} ecc */
function dataCodewords(version, ecc) {
  const e = ECC_INDEX[ecc];
  return totalCodewords(version) - EC_PER_BLOCK[e][version] * NUM_BLOCKS[e][version];
}

/**
 * Splits the data into blocks, adds error correction to each and interleaves
 * the result in the order the codewords are placed.
 * @param {number[]} data
 * @param {number} version
 * @param {Ecc} ecc
 */
function addErrorCorrection(data, version, ecc) {
  const e = ECC_INDEX[ecc];
  const numBlocks = NUM_BLOCKS[e][version];
  const ecLen = EC_PER_BLOCK[e][version];
  const total = totalCodewords(version);
  const numShort = numBlocks - (total % numBlocks);
  const shortLen = Math.floor(total / numBlocks) - ecLen;
  const generator = rsGenerator(ecLen);
  /** @type {number[][]} */ const dataBlocks = [];
  /** @type {number[][]} */ const ecBlocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const block = data.slice(k, k + shortLen + (i < numShort ? 0 : 1));
    k += block.length;
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, generator));
  }
  const result = [];
  for (let i = 0; i <= shortLen; i++) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
  }
  for (let i = 0; i < ecLen; i++) {
    for (const block of ecBlocks) result.push(block[i]);
  }
  return result;
}

/** @type {((x: number, y: number) => boolean)[]} */
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/**
 * The penalty score of a finished grid; lower is easier to scan.
 * @param {boolean[][]} m
 */
function penalty(m) {
  const size = m.length;
  let score = 0;
  let dark = 0;
  const finderA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const finderB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let pass = 0; pass < 2; pass++) {
    /** @type {(i: number, j: number) => boolean} */
    const at = pass === 0 ? (i, j) => m[i][j] : (i, j) => m[j][i];
    for (let i = 0; i < size; i++) {
      // Rule 1: five or more modules of one colour in a row or column.
      let run = 1;
      for (let j = 1; j <= size; j++) {
        if (j < size && at(i, j) === at(i, j - 1)) {
          run++;
        } else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      // Rule 3: patterns that look like a finder pattern.
      for (let j = 0; j + 11 <= size; j++) {
        let a = true;
        let b = true;
        for (let k = 0; k < 11 && (a || b); k++) {
          const v = at(i, j + k) ? 1 : 0;
          if (v !== finderA[k]) a = false;
          if (v !== finderB[k]) b = false;
        }
        if (a) score += 40;
        if (b) score += 40;
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      // Rule 2: 2x2 blocks of one colour.
      if (x > 0 && y > 0) {
        const c = m[y][x];
        if (c === m[y][x - 1] && c === m[y - 1][x] && c === m[y - 1][x - 1]) score += 3;
      }
    }
  }
  // Rule 4: the balance of dark and light modules.
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/**
 * Encodes text as a QR code. The result's modules are indexed [y][x], and
 * true means dark. Leave a quiet zone of 4 modules around it when drawing.
 * @param {string} text
 * @param {{ ecc?: Ecc }} [options]
 * @returns {QR}
 */
export function encodeQR(text, { ecc = 'M' } = {}) {
  if (!(ecc in ECC_INDEX)) throw new Error(`Unknown error correction level: ${ecc}`);
  const bytes = new TextEncoder().encode(text);

  // The smallest version whose data capacity holds the mode, length and bytes.
  let version = 1;
  const countBits = () => (version < 10 ? 8 : 16);
  while (4 + countBits() + bytes.length * 8 > dataCodewords(version, ecc) * 8) {
    if (++version > 40) throw new Error('Too much data for a QR code.');
  }
  const capacity = dataCodewords(version, ecc);

  // The bit stream: byte mode, length, the bytes, terminator, padding.
  /** @type {number[]} */ const bits = [];
  /** @param {number} value @param {number} length */
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, countBits());
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
  const codewords = addErrorCorrection(data, version, ecc);

  // The function patterns, which masking leaves alone.
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  /** @param {boolean[][]} grid @param {number} x @param {number} y @param {boolean} dark */
  const set = (grid, x, y, dark) => {
    grid[y][x] = dark;
    if (grid === modules) reserved[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(modules, 6, i, i % 2 === 0);
    set(modules, i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(modules, x, y, d !== 2 && d !== 4);
      }
    }
  }
  const align = alignmentPositions(version);
  const last = align.length - 1;
  align.forEach((cy, i) => align.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) set(modules, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }));

  /**
   * Format information: the level and mask, BCH protected, placed twice.
   * @param {boolean[][]} grid
   * @param {number} mask
   */
  const drawFormat = (grid, mask) => {
    const value = (ECC_FORMAT_BITS[ecc] << 3) | mask;
    let rem = value;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((value << 10) | rem) ^ 0x5412;
    /** @param {number} i */
    const bit = (i) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(grid, 8, i, bit(i));
    set(grid, 8, 7, bit(6));
    set(grid, 8, 8, bit(7));
    set(grid, 7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(grid, 14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(grid, size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(grid, 8, size - 15 + i, bit(i));
    set(grid, 8, size - 8, true);
  };
  drawFormat(modules, 0);

  // Version information, for version 7 and up.
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const v = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(modules, a, b, dark);
      set(modules, b, a, dark);
    }
  }

  // The codewords, in two-column strips zigzagging up and down from the right.
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let v = 0; v < size; v++) {
      const y = upward ? size - 1 - v : v;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (reserved[y][x] || k >= codewords.length * 8) continue;
        modules[y][x] = ((codewords[k >>> 3] >>> (7 - (k & 7))) & 1) === 1;
        k++;
      }
    }
  }

  // Try every mask and keep the one with the lowest penalty.
  /** @type {boolean[][]} */ let best = modules;
  let bestScore = Infinity;
  MASKS.forEach((fn, mask) => {
    const grid = modules.map((row, y) => row.map((dark, x) => (reserved[y][x] ? dark : dark !== fn(x, y))));
    drawFormat(grid, mask);
    const score = penalty(grid);
    if (score < bestScore) {
      best = grid;
      bestScore = score;
    }
  });
  return { size, modules: best };
}

/** @param {string} s */
const escapeXml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Draws a QR code as an SVG element string, one unit per module.
 * @param {QR} qr
 * @param {{ margin?: number, label?: string }} [options]
 */
export function qrToSvg(qr, { margin = 4, label = 'QR code' } = {}) {
  const full = qr.size + margin * 2;
  let d = '';
  qr.modules.forEach((row, y) => {
    for (let x = 0; x < qr.size; x++) {
      if (!row[x]) continue;
      const start = x;
      while (x + 1 < qr.size && row[x + 1]) x++;
      const len = x - start + 1;
      d += `M${start + margin} ${y + margin}h${len}v1h-${len}z`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" role="img" aria-label="${escapeXml(label)}" shape-rendering="crispEdges">`
    + `<rect width="${full}" height="${full}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
