// Pure TypeScript ISO-18004 QR Code Encoder (Byte Mode, ECC Level L, Versions 1–10)
// Produces genuinely scannable QR code matrices with zero external dependencies.

interface VersionSpec {
  version: number;
  size: number;
  ecPerBlock: number;
  blocksG1: number;
  dataPerBlockG1: number;
  blocksG2: number;
  dataPerBlockG2: number;
  align: number[];
}

// Official ISO-18004 Table 9 capacities for Error Correction Level L (Versions 1–10)
const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, ecPerBlock: 7, blocksG1: 1, dataPerBlockG1: 19, blocksG2: 0, dataPerBlockG2: 0, align: [] },
  { version: 2, size: 25, ecPerBlock: 10, blocksG1: 1, dataPerBlockG1: 34, blocksG2: 0, dataPerBlockG2: 0, align: [6, 18] },
  { version: 3, size: 29, ecPerBlock: 15, blocksG1: 1, dataPerBlockG1: 55, blocksG2: 0, dataPerBlockG2: 0, align: [6, 22] },
  { version: 4, size: 33, ecPerBlock: 20, blocksG1: 1, dataPerBlockG1: 80, blocksG2: 0, dataPerBlockG2: 0, align: [6, 26] },
  { version: 5, size: 37, ecPerBlock: 26, blocksG1: 1, dataPerBlockG1: 108, blocksG2: 0, dataPerBlockG2: 0, align: [6, 30] },
  { version: 6, size: 41, ecPerBlock: 18, blocksG1: 2, dataPerBlockG1: 68, blocksG2: 0, dataPerBlockG2: 0, align: [6, 34] },
  { version: 7, size: 45, ecPerBlock: 20, blocksG1: 2, dataPerBlockG1: 78, blocksG2: 0, dataPerBlockG2: 0, align: [6, 22, 38] },
  { version: 8, size: 49, ecPerBlock: 24, blocksG1: 2, dataPerBlockG1: 97, blocksG2: 0, dataPerBlockG2: 0, align: [6, 24, 42] },
  { version: 9, size: 53, ecPerBlock: 30, blocksG1: 2, dataPerBlockG1: 116, blocksG2: 0, dataPerBlockG2: 0, align: [6, 26, 46] },
  { version: 10, size: 57, ecPerBlock: 18, blocksG1: 2, dataPerBlockG1: 68, blocksG2: 2, dataPerBlockG2: 69, align: [6, 28, 50] },
];

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function utf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const out: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function pickVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS) {
    const totalDataBytes =
      spec.blocksG1 * spec.dataPerBlockG1 + spec.blocksG2 * spec.dataPerBlockG2;
    const countBits = spec.version <= 9 ? 8 : 16;
    const maxBytes = Math.floor((totalDataBytes * 8 - 4 - countBits) / 8);
    if (byteLen <= maxBytes) return spec;
  }
  return VERSION_SPECS[VERSION_SPECS.length - 1];
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataBytes =
    spec.blocksG1 * spec.dataPerBlockG1 + spec.blocksG2 * spec.dataPerBlockG2;
  const countBits = spec.version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((totalDataBytes * 8 - 4 - countBits) / 8);
  const clipped = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  pushBits(clipped.length, countBits);
  for (let i = 0; i < clipped.length; i += 1) pushBits(clipped[i], 8);

  // Terminator (up to 4 zeros)
  const totalBits = totalDataBytes * 8;
  const terminatorLen = Math.min(4, totalBits - bits.length);
  pushBits(0, terminatorLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    dataBytes[byteIdx++] = b;
  }

  // Pad codewords 0xEC, 0x11
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < totalDataBytes) {
    dataBytes[byteIdx++] = pads[padIdx % 2];
    padIdx += 1;
  }

  // Split into RS blocks
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.blocksG1; i += 1) {
    const blk = dataBytes.subarray(offset, offset + spec.dataPerBlockG1);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, spec.ecPerBlock));
    offset += spec.dataPerBlockG1;
  }
  for (let i = 0; i < spec.blocksG2; i += 1) {
    const blk = dataBytes.subarray(offset, offset + spec.dataPerBlockG2);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, spec.ecPerBlock));
    offset += spec.dataPerBlockG2;
  }

  // Interleave data codewords, then EC codewords
  const maxDataLen = Math.max(spec.dataPerBlockG1, spec.dataPerBlockG2);
  const out: number[] = [];
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const blk of dataBlocks) {
      if (col < blk.length) out.push(blk[col]);
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col += 1) {
    for (const ec of ecBlocks) {
      if (col < ec.length) out.push(ec[col]);
    }
  }
  return new Uint8Array(out);
}

function getFormatBits(mask: number): number {
  // Error Correction Level L = 01
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if ((d >>> (i + 10)) & 1) d ^= 0x537 << i;
  }
  return ((data << 10) | d) ^ 0x5412;
}

function getVersionBits(version: number): number {
  let d = version << 12;
  for (let i = 5; i >= 0; i -= 1) {
    if ((d >>> (i + 12)) & 1) d ^= 0x1f25 << i;
  }
  return (version << 12) | d;
}

function createBaseMatrix(spec: VersionSpec): {
  modules: boolean[][];
  isFunc: boolean[][];
} {
  const n = spec.size;
  const modules = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const isFunc = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = val;
    isFunc[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        if (!inOuter) {
          setFunc(r, c, false);
        } else {
          const isBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
          const isCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
          setFunc(r, c, isBorder || isCenter);
        }
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const a = spec.align;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < a.length; j += 1) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === a.length - 1) ||
        (i === a.length - 1 && j === 0)
      ) {
        continue;
      }
      const cr = a[i];
      const cc = a[j];
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFunc(cr + dy, cc + dx, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFunc(n - 8, 8, true);

  // Reserve format info areas
  for (let i = 0; i <= 8; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = n - 8; i < n; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // Version info (V7+)
  if (spec.version >= 7) {
    const vbits = getVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vbits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = n - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  return { modules, isFunc };
}

function drawFormatBits(modules: boolean[][], mask: number): void {
  const n = modules.length;
  const bits = getFormatBits(mask);

  // First copy (around top-left finder)
  for (let i = 0; i <= 5; i += 1) modules[8][i] = ((bits >>> (14 - i)) & 1) === 1;
  modules[8][7] = ((bits >>> 8) & 1) === 1;
  modules[8][8] = ((bits >>> 7) & 1) === 1;
  modules[7][8] = ((bits >>> 6) & 1) === 1;
  for (let i = 9; i < 15; i += 1) modules[14 - i][8] = ((bits >>> (14 - i)) & 1) === 1;

  // Second copy (bottom-left and top-right)
  for (let i = 0; i < 7; i += 1) modules[n - 1 - i][8] = ((bits >>> (14 - i)) & 1) === 1;
  for (let i = 7; i < 15; i += 1) modules[8][n - 15 + i] = ((bits >>> (14 - i)) & 1) === 1;
}

function maskBit(mask: number, r: number, c: number): boolean {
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

function penaltyScore(modules: boolean[][]): number {
  const n = modules.length;
  let score = 0;

  // Rule 1: horizontal and vertical runs >= 5
  const scoreLine = (getter: (i: number) => boolean) => {
    let runColor = getter(0);
    let runLen = 1;
    for (let i = 1; i < n; i += 1) {
      const val = getter(i);
      if (val === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  };
  for (let r = 0; r < n; r += 1) scoreLine((c) => modules[r][c]);
  for (let c = 0; c < n; c += 1) scoreLine((r) => modules[r][c]);

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (
        modules[r][c + 1] === v &&
        modules[r + 1][c] === v &&
        modules[r + 1][c + 1] === v
      ) {
        score += 3;
      }
    }
  }

  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules[r][c]) dark += 1;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  score += k * 10;

  return score;
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = utf8Bytes(text);
  const spec = pickVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);
  const n = spec.size;

  const { modules: base, isFunc } = createBaseMatrix(spec);

  // Place data bits in zig-zag columns from bottom-right
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert += 1) {
      const r = upward ? n - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          bit = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        base[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestMatrix: boolean[][] = base;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : maskBit(mask, r, c) ? !val : val))
    );
    drawFormatBits(candidate, mask);
    const p = penaltyScore(candidate);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }
  void bestMask;
  return bestMatrix;
}

export function qrMatrixToSvgPath(matrix: boolean[][], quietZone = 2): {
  viewBox: string;
  path: string;
} {
  const n = matrix.length;
  const size = n + quietZone * 2;
  const parts: string[] = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return { viewBox: `0 0 ${size} ${size}`, path: parts.join('') };
}
