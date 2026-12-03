/**
 * Zero-dependency, pure TypeScript multi-page TIFF decoder for Chrome / Electron / Android WebView.
 * Supports:
 *  - Little-endian (II) & Big-endian (MM) TIFF files, single & multi-page IFDs
 *  - Compression: Uncompressed (1), CCITT Modified Huffman RLE (2), CCITT Group 3 / T.4 (3),
 *    CCITT Group 4 / T.6 (4), LZW (5), Old JPEG (6), New JPEG (7), Deflate / ZIP (8 & 32946),
 *    PackBits (32773)
 *  - Photometric: WhiteIsZero (0), BlackIsZero (1), RGB (2), Palette (3), CMYK (5), YCbCr (6)
 *  - Strips & Tiles, PlanarConfiguration 1 & 2, Predictor 2 (horizontal differencing),
 *    FillOrder 1 & 2, Orientation 1..8, BitsPerSample 1/2/4/8/16
 */

export interface DecodedTiffPage {
  pageIndex: number;
  width: number;
  height: number;
  orientation: number;
  /** Standard RGBA buffer (length = width * height * 4) when decoded to raw pixels */
  rgba?: Uint8ClampedArray;
  /** Embedded JPEG blob (for JPEG-in-TIFF strips/interchange) to decode natively */
  jpegBlob?: Blob;
  /** Multiple JPEG strip blobs when a JPEG-in-TIFF page is split across strips */
  jpegStrips?: Array<{ blob: Blob; yOffset: number; height: number }>;
  error?: string;
}

interface TiffIfdEntry {
  tag: number;
  type: number;
  count: number;
  values: number[];
}

// ---------- Magic byte helpers ----------

export function isTiffBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a;
  return le || be;
}

// ---------- Bit-reversal lookup table for FillOrder = 2 ----------

const BIT_REVERSE = new Uint8Array(256);
for (let i = 0; i < 256; i += 1) {
  let v = i;
  let r = 0;
  for (let b = 0; b < 8; b += 1) {
    r = (r << 1) | (v & 1);
    v >>= 1;
  }
  BIT_REVERSE[i] = r;
}

function normalizeFillOrder(data: Uint8Array, fillOrder: number): Uint8Array {
  if (fillOrder !== 2) return data;
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) {
    out[i] = BIT_REVERSE[data[i]];
  }
  return out;
}

// ---------- ITU-T T.4 / T.6 Huffman Tables ----------

interface TrieNode {
  0?: TrieNode;
  1?: TrieNode;
  value?: number; // run length or mode token
  isMakeup?: boolean;
  isEol?: boolean;
}

const WHITE_TERM: Array<[number, string]> = [
  [0, '00110101'], [1, '000111'], [2, '0111'], [3, '1000'], [4, '1011'], [5, '1100'], [6, '1110'], [7, '1111'],
  [8, '10011'], [9, '10100'], [10, '00111'], [11, '01000'], [12, '001000'], [13, '000011'], [14, '110100'], [15, '110101'],
  [16, '101010'], [17, '101011'], [18, '0100111'], [19, '0001100'], [20, '0001000'], [21, '0010111'], [22, '0000011'], [23, '0000100'],
  [24, '0101000'], [25, '0101011'], [26, '0010011'], [27, '0100100'], [28, '0011000'], [29, '00000010'], [30, '00000011'], [31, '00011010'],
  [32, '00011011'], [33, '00010010'], [34, '00010011'], [35, '00010100'], [36, '00010101'], [37, '00010110'], [38, '00010111'], [39, '00101000'],
  [40, '00101001'], [41, '00101010'], [42, '00101011'], [43, '00101100'], [44, '00101101'], [45, '00000100'], [46, '00000101'], [47, '00001010'],
  [48, '00001011'], [49, '01010010'], [50, '01010011'], [51, '01010100'], [52, '01010101'], [53, '00100100'], [54, '00100101'], [55, '01011000'],
  [56, '01011001'], [57, '01011010'], [58, '01011011'], [59, '01001010'], [60, '01001011'], [61, '00110010'], [62, '00110011'], [63, '00110100'],
];

const WHITE_MAKEUP: Array<[number, string]> = [
  [64, '11011'], [128, '10010'], [192, '010111'], [256, '0110111'], [320, '00110110'], [384, '00110111'],
  [448, '01100100'], [512, '01100101'], [576, '01101000'], [640, '01100111'], [704, '011001100'], [768, '011001101'],
  [832, '011010010'], [896, '011010011'], [960, '011010100'], [1024, '011010101'], [1088, '011010110'], [1152, '011010111'],
  [1216, '011011000'], [1280, '011011001'], [1344, '011011010'], [1408, '011011011'], [1472, '010011000'], [1536, '010011001'],
  [1600, '010011010'], [1664, '011000'], [1728, '010011011'],
];

const BLACK_TERM: Array<[number, string]> = [
  [0, '0000110111'], [1, '010'], [2, '11'], [3, '10'], [4, '011'], [5, '0011'], [6, '0010'], [7, '00011'],
  [8, '000101'], [9, '000100'], [10, '0000100'], [11, '0000101'], [12, '0000111'], [13, '00000100'], [14, '00000111'], [15, '000011000'],
  [16, '0000010111'], [17, '0000011000'], [18, '0000001000'], [19, '00001100111'], [20, '00001101000'], [21, '00001101100'], [22, '00000110111'], [23, '00000101000'],
  [24, '00000010111'], [25, '00000011000'], [26, '000011001010'], [27, '000011001011'], [28, '000011001100'], [29, '000011001101'], [30, '000001101000'], [31, '000001101001'],
  [32, '000001101010'], [33, '000001101011'], [34, '000011010010'], [35, '000011010011'], [36, '000011010100'], [37, '000011010101'], [38, '000011010110'], [39, '000011010111'],
  [40, '000001101100'], [41, '000001101101'], [42, '000011011010'], [43, '000011011011'], [44, '000001010100'], [45, '000001010101'], [46, '000001010110'], [47, '000001010111'],
  [48, '000001100100'], [49, '000001100101'], [50, '000001010010'], [51, '000001010011'], [52, '000000100100'], [53, '000000110111'], [54, '000000111000'], [55, '000000100111'],
  [56, '000000101000'], [57, '000001011000'], [58, '000001011001'], [59, '000000101011'], [60, '000000101100'], [61, '000001011010'], [62, '000001100110'], [63, '000001100111'],
];

const BLACK_MAKEUP: Array<[number, string]> = [
  [64, '0000001111'], [128, '000011001000'], [192, '000011001001'], [256, '000001011011'], [320, '000000110011'], [384, '000000110100'],
  [448, '000000110101'], [512, '0000001101100'], [576, '0000001101101'], [640, '0000001001010'], [704, '0000001001011'], [768, '0000001001100'],
  [832, '0000001001101'], [896, '0000001110010'], [960, '0000001110011'], [1024, '0000001110100'], [1088, '0000001110101'], [1152, '0000001110110'],
  [1216, '0000001110111'], [1280, '0000001010010'], [1344, '0000001010011'], [1408, '0000001010100'], [1472, '0000001010101'], [1536, '0000001011010'],
  [1600, '0000001011011'], [1664, '0000001100100'], [1728, '0000001100101'],
];

const EXT_MAKEUP: Array<[number, string]> = [
  [1792, '00000001000'], [1856, '00000001100'], [1920, '00000001101'], [1984, '000000010010'],
  [2048, '000000010011'], [2112, '000000010100'], [2176, '000000010101'], [2240, '000000010110'],
  [2304, '000000010111'], [2368, '000000011100'], [2432, '000000011101'], [2496, '000000011110'],
  [2560, '000000011111'],
];

const MODE_PASS = 100;
const MODE_HORIZ = 101;
const MODE_V0 = 0;
const MODE_VR1 = 1;
const MODE_VR2 = 2;
const MODE_VR3 = 3;
const MODE_VL1 = -1;
const MODE_VL2 = -2;
const MODE_VL3 = -3;
const MODE_EOFB = 999;

function insertTrie(root: TrieNode, code: string, value: number, isMakeup = false, isEol = false) {
  let node = root;
  for (let i = 0; i < code.length; i += 1) {
    const bit = code[i] === '1' ? 1 : 0;
    if (!node[bit]) node[bit] = {};
    node = node[bit]!;
  }
  node.value = value;
  node.isMakeup = isMakeup;
  node.isEol = isEol;
}

let cachedWhiteTrie: TrieNode | null = null;
let cachedBlackTrie: TrieNode | null = null;
let cachedModeTrie: TrieNode | null = null;

function getWhiteTrie(): TrieNode {
  if (!cachedWhiteTrie) {
    const root: TrieNode = {};
    for (const [val, bits] of WHITE_TERM) insertTrie(root, bits, val, false);
    for (const [val, bits] of WHITE_MAKEUP) insertTrie(root, bits, val, true);
    for (const [val, bits] of EXT_MAKEUP) insertTrie(root, bits, val, true);
    insertTrie(root, '000000000001', -1, false, true);
    cachedWhiteTrie = root;
  }
  return cachedWhiteTrie;
}

function getBlackTrie(): TrieNode {
  if (!cachedBlackTrie) {
    const root: TrieNode = {};
    for (const [val, bits] of BLACK_TERM) insertTrie(root, bits, val, false);
    for (const [val, bits] of BLACK_MAKEUP) insertTrie(root, bits, val, true);
    for (const [val, bits] of EXT_MAKEUP) insertTrie(root, bits, val, true);
    insertTrie(root, '000000000001', -1, false, true);
    cachedBlackTrie = root;
  }
  return cachedBlackTrie;
}

function getModeTrie(): TrieNode {
  if (!cachedModeTrie) {
    const root: TrieNode = {};
    insertTrie(root, '0001', MODE_PASS);
    insertTrie(root, '001', MODE_HORIZ);
    insertTrie(root, '1', MODE_V0);
    insertTrie(root, '011', MODE_VR1);
    insertTrie(root, '010', MODE_VL1);
    insertTrie(root, '000011', MODE_VR2);
    insertTrie(root, '000010', MODE_VL2);
    insertTrie(root, '0000011', MODE_VR3);
    insertTrie(root, '0000010', MODE_VL3);
    insertTrie(root, '000000000001', MODE_EOFB, false, true);
    cachedModeTrie = root;
  }
  return cachedModeTrie;
}

class BitReader {
  private data: Uint8Array;
  public bitPos = 0;
  public totalBits: number;

  constructor(data: Uint8Array) {
    this.data = data;
    this.totalBits = data.length * 8;
  }

  readBit(): number {
    if (this.bitPos >= this.totalBits) return -1;
    const byteIdx = this.bitPos >> 3;
    const bitIdx = 7 - (this.bitPos & 7);
    this.bitPos += 1;
    return (this.data[byteIdx] >> bitIdx) & 1;
  }

  alignToByte(): void {
    const rem = this.bitPos & 7;
    if (rem !== 0) {
      this.bitPos += 8 - rem;
    }
  }

  /** Advance past optional fill zeros and consume an EOL (at least 11 zeros followed by a 1). */
  skipToAfterEol(): boolean {
    let zeros = 0;
    while (this.bitPos < this.totalBits) {
      const bit = this.readBit();
      if (bit === 0) {
        zeros += 1;
      } else if (bit === 1) {
        if (zeros >= 11) return true;
        zeros = 0;
      } else {
        return false;
      }
    }
    return false;
  }

  decodeCode(root: TrieNode): TrieNode | null {
    let node: TrieNode | undefined = root;
    while (node && this.bitPos < this.totalBits) {
      const bit = this.readBit();
      if (bit < 0) return null;
      node = node[bit as 0 | 1];
      if (!node) return null;
      if (node.value !== undefined) return node;
    }
    return null;
  }

  readRunLength(isBlack: boolean): { run: number; eol: boolean } | null {
    const trie = isBlack ? getBlackTrie() : getWhiteTrie();
    let total = 0;
    while (true) {
      const node = this.decodeCode(trie);
      if (!node) return null;
      if (node.isEol) return { run: total, eol: true };
      total += node.value ?? 0;
      if (!node.isMakeup) return { run: total, eol: false };
    }
  }
}

function packLineTo1Bit(line: Uint8Array, out: Uint8Array, outRowOffset: number): void {
  const width = line.length;
  let byteIdx = outRowOffset;
  let curByte = 0;
  let bitCount = 0;
  for (let x = 0; x < width; x += 1) {
    curByte = (curByte << 1) | (line[x] & 1);
    bitCount += 1;
    if (bitCount === 8) {
      out[byteIdx] = curByte;
      byteIdx += 1;
      curByte = 0;
      bitCount = 0;
    }
  }
  if (bitCount > 0) {
    out[byteIdx] = curByte << (8 - bitCount);
  }
}

/** Find next changing element on reference line strictly to the right of `fromX` with opposite color to `a0Color`. */
function findB1(refLine: Uint8Array, width: number, a0: number, a0Color: number): number {
  const start = a0 < 0 ? 0 : a0;
  let x = start;
  if (a0 >= 0 && x < width && refLine[x] !== a0Color) {
    // Must first leave the current opposite-color run on refLine if a0 sits inside one
    while (x < width && refLine[x] !== a0Color) x += 1;
  }
  // Now skip pixels matching a0Color until we hit opposite color
  while (x < width && refLine[x] === a0Color) x += 1;
  return x;
}

/** Find next changing element on reference line strictly to the right of `b1`. */
function findB2(refLine: Uint8Array, width: number, b1: number): number {
  if (b1 >= width) return width;
  const colorAtB1 = refLine[b1];
  let x = b1 + 1;
  while (x < width && refLine[x] === colorAtB1) x += 1;
  return x;
}

function decodeCcitt1DLine(reader: BitReader, width: number, line: Uint8Array): boolean {
  line.fill(0);
  let x = 0;
  let isBlack = false;
  while (x < width) {
    const res = reader.readRunLength(isBlack);
    if (!res) return false;
    if (res.eol) break;
    const end = Math.min(width, x + res.run);
    if (isBlack) {
      line.fill(1, x, end);
    }
    x = end;
    isBlack = !isBlack;
  }
  return true;
}

function decodeCcitt2DLine(
  reader: BitReader,
  width: number,
  refLine: Uint8Array,
  curLine: Uint8Array
): boolean {
  curLine.fill(0);
  const modeTrie = getModeTrie();
  let a0 = -1;
  let color = 0; // 0 = white, 1 = black

  while (a0 < width) {
    const modeNode = reader.decodeCode(modeTrie);
    if (!modeNode || modeNode.value === undefined) {
      return a0 >= 0; // tolerate trailing padding at end of strip
    }
    if (modeNode.value === MODE_EOFB) {
      return false;
    }

    const mode = modeNode.value;
    if (mode === MODE_PASS) {
      const b1 = findB1(refLine, width, a0, color);
      const b2 = findB2(refLine, width, b1);
      const start = Math.max(0, a0);
      if (color === 1 && b2 > start) {
        curLine.fill(1, start, Math.min(width, b2));
      }
      a0 = b2;
    } else if (mode === MODE_HORIZ) {
      const run1 = reader.readRunLength(color === 1);
      if (!run1) return false;
      const run2 = reader.readRunLength(color === 0);
      if (!run2) return false;
      const start1 = Math.max(0, a0);
      const a1 = Math.min(width, start1 + run1.run);
      const a2 = Math.min(width, a1 + run2.run);
      if (color === 1) {
        curLine.fill(1, start1, a1);
      } else {
        curLine.fill(1, a1, a2);
      }
      a0 = a2;
    } else {
      // Vertical mode: delta in [-3..3]
      const b1 = findB1(refLine, width, a0, color);
      const a1 = Math.max(0, Math.min(width, b1 + mode));
      const start = Math.max(0, a0);
      if (color === 1 && a1 > start) {
        curLine.fill(1, start, a1);
      }
      a0 = a1;
      color = 1 - color;
    }

    if (a0 >= width) break;
  }

  return true;
}

function decodeCcittModifiedHuffman(
  compressed: Uint8Array,
  width: number,
  rows: number,
  fillOrder: number
): Uint8Array {
  const reader = new BitReader(normalizeFillOrder(compressed, fillOrder));
  const rowBytes = (width + 7) >> 3;
  const out = new Uint8Array(rowBytes * rows);
  const line = new Uint8Array(width);
  for (let r = 0; r < rows; r += 1) {
    decodeCcitt1DLine(reader, width, line);
    packLineTo1Bit(line, out, r * rowBytes);
    reader.alignToByte();
  }
  return out;
}

function decodeCcittGroup3(
  compressed: Uint8Array,
  width: number,
  rows: number,
  fillOrder: number,
  t4Options: number
): Uint8Array {
  const reader = new BitReader(normalizeFillOrder(compressed, fillOrder));
  const is2D = (t4Options & 1) !== 0;
  const rowBytes = (width + 7) >> 3;
  const out = new Uint8Array(rowBytes * rows);
  let refLine = new Uint8Array(width);
  let curLine = new Uint8Array(width);

  // Check if stream begins with leading EOL
  const savedPos = reader.bitPos;
  let leadingZeros = 0;
  while (leadingZeros < 16 && reader.bitPos < reader.totalBits) {
    const b = reader.readBit();
    if (b === 0) {
      leadingZeros += 1;
    } else {
      break;
    }
  }
  const hasLeadingEol = leadingZeros >= 11;
  reader.bitPos = savedPos;

  for (let r = 0; r < rows; r += 1) {
    if (hasLeadingEol || r > 0) {
      if (!reader.skipToAfterEol()) {
        if (r === 0) {
          reader.bitPos = 0;
        } else {
          break;
        }
      }
    }
    let rowIs1D = true;
    if (is2D) {
      const tagBit = reader.readBit();
      if (tagBit < 0) break;
      rowIs1D = tagBit === 1;
    }
    if (rowIs1D) {
      decodeCcitt1DLine(reader, width, curLine);
    } else {
      decodeCcitt2DLine(reader, width, refLine, curLine);
    }
    packLineTo1Bit(curLine, out, r * rowBytes);
    const tmp = refLine;
    refLine = curLine;
    curLine = tmp;
  }
  return out;
}

function decodeCcittGroup4(
  compressed: Uint8Array,
  width: number,
  rows: number,
  fillOrder: number
): Uint8Array {
  const reader = new BitReader(normalizeFillOrder(compressed, fillOrder));
  const rowBytes = (width + 7) >> 3;
  const out = new Uint8Array(rowBytes * rows);
  let refLine = new Uint8Array(width); // all white (0) before first line
  let curLine = new Uint8Array(width);

  for (let r = 0; r < rows; r += 1) {
    const ok = decodeCcitt2DLine(reader, width, refLine, curLine);
    if (!ok && r > 0) break;
    packLineTo1Bit(curLine, out, r * rowBytes);
    const tmp = refLine;
    refLine = curLine;
    curLine = tmp;
  }
  return out;
}

// ---------- PackBits (Compression 32773) ----------

function decodePackBits(compressed: Uint8Array, expectedSize: number): Uint8Array {
  const out = new Uint8Array(Math.max(expectedSize, compressed.length * 2));
  let inPos = 0;
  let outPos = 0;

  while (inPos < compressed.length && outPos < expectedSize) {
    let n = compressed[inPos++];
    if (n > 127) n -= 256; // signed int8
    if (n >= 0) {
      const count = n + 1;
      for (let i = 0; i < count && inPos < compressed.length && outPos < out.length; i += 1) {
        out[outPos++] = compressed[inPos++];
      }
    } else if (n !== -128) {
      const count = 1 - n;
      const val = inPos < compressed.length ? compressed[inPos++] : 0;
      for (let i = 0; i < count && outPos < out.length; i += 1) {
        out[outPos++] = val;
      }
    }
  }
  return out.subarray(0, outPos);
}

// ---------- TIFF LZW (Compression 5, MSB-first) ----------

function decodeLzw(compressed: Uint8Array, expectedSize: number): Uint8Array {
  const CLEAR = 256;
  const EOI = 257;
  const out = new Uint8Array(Math.max(expectedSize, 1024));
  let outPos = 0;

  const ensureCapacity = (extra: number) => {
    if (outPos + extra <= out.length) return;
    // Grow only if output exceeds estimate
  };
  let buffer = out;
  const writeBytes = (seq: Uint8Array) => {
    if (outPos + seq.length > buffer.length) {
      const next = new Uint8Array(Math.max(buffer.length * 2, outPos + seq.length + 1024));
      next.set(buffer);
      buffer = next;
    }
    buffer.set(seq, outPos);
    outPos += seq.length;
  };
  void ensureCapacity;

  // Bit reader (MSB-first for TIFF LZW)
  let bitPos = 0;
  const totalBits = compressed.length * 8;
  const readCode = (width: number): number => {
    if (bitPos + width > totalBits) return EOI;
    let code = 0;
    for (let i = 0; i < width; i += 1) {
      const b = (compressed[bitPos >> 3] >> (7 - (bitPos & 7))) & 1;
      code = (code << 1) | b;
      bitPos += 1;
    }
    return code;
  };

  let table: Uint8Array[] = [];
  let codeWidth = 9;
  const resetTable = () => {
    table = new Array(258);
    for (let i = 0; i < 256; i += 1) {
      table[i] = new Uint8Array([i]);
    }
    codeWidth = 9;
  };
  resetTable();

  let oldCode = -1;
  while (true) {
    const code = readCode(codeWidth);
    if (code === EOI) break;
    if (code === CLEAR) {
      resetTable();
      const nextCode = readCode(codeWidth);
      if (nextCode === EOI) break;
      if (nextCode < table.length && table[nextCode]) {
        writeBytes(table[nextCode]);
        oldCode = nextCode;
      } else {
        oldCode = -1;
      }
      continue;
    }

    let entry: Uint8Array;
    if (code < table.length && table[code]) {
      entry = table[code];
      writeBytes(entry);
      if (oldCode >= 0 && table[oldCode]) {
        const prev = table[oldCode];
        const combined = new Uint8Array(prev.length + 1);
        combined.set(prev);
        combined[prev.length] = entry[0];
        if (table.length < 4096) table.push(combined);
      }
    } else if (code === table.length && oldCode >= 0 && table[oldCode]) {
      const prev = table[oldCode];
      entry = new Uint8Array(prev.length + 1);
      entry.set(prev);
      entry[prev.length] = prev[0];
      writeBytes(entry);
      if (table.length < 4096) table.push(entry);
    } else {
      break;
    }

    oldCode = code;
    // TIFF LZW uses early-change (switches bit width one entry earlier: 511, 1023, 2047)
    if (table.length === 511) codeWidth = 10;
    else if (table.length === 1023) codeWidth = 11;
    else if (table.length === 2047) codeWidth = 12;
  }

  return buffer.subarray(0, outPos);
}

// ---------- Deflate / ZIP (Compression 8 & 32946) ----------

async function decodeDeflate(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('مرورگر از فشرده‌سازی Deflate پشتیبانی نمی‌کند.');
  }
  const tryFormat = async (format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> => {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    void writer.write(copy).then(() => writer.close());
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  };

  try {
    return await tryFormat('deflate');
  } catch {
    return await tryFormat('deflate-raw');
  }
}

// ---------- IFD Parser ----------

function readIfdEntries(view: DataView, ifdOffset: number, littleEndian: boolean): {
  entries: Map<number, TiffIfdEntry>;
  nextIfdOffset: number;
} {
  const entries = new Map<number, TiffIfdEntry>();
  if (ifdOffset <= 0 || ifdOffset + 2 > view.byteLength) {
    return { entries, nextIfdOffset: 0 };
  }
  const count = view.getUint16(ifdOffset, littleEndian);
  let pos = ifdOffset + 2;

  const typeSizes: Record<number, number> = {
    1: 1, // BYTE
    2: 1, // ASCII
    3: 2, // SHORT
    4: 4, // LONG
    5: 8, // RATIONAL
    6: 1, // SBYTE
    7: 1, // UNDEFINED
    8: 2, // SSHORT
    9: 4, // SLONG
    10: 8, // SRATIONAL
    11: 4, // FLOAT
    12: 8, // DOUBLE
  };

  for (let i = 0; i < count; i += 1) {
    if (pos + 12 > view.byteLength) break;
    const tag = view.getUint16(pos, littleEndian);
    const type = view.getUint16(pos + 2, littleEndian);
    const numValues = view.getUint32(pos + 4, littleEndian);
    const elemSize = typeSizes[type] ?? 1;
    const totalBytes = numValues * elemSize;
    const valueOffset = totalBytes <= 4 ? pos + 8 : view.getUint32(pos + 8, littleEndian);

    const values: number[] = [];
    if (valueOffset + totalBytes <= view.byteLength && numValues <= 100000) {
      for (let k = 0; k < numValues; k += 1) {
        const off = valueOffset + k * elemSize;
        switch (type) {
          case 1:
          case 2:
          case 7:
            values.push(view.getUint8(off));
            break;
          case 3:
            values.push(view.getUint16(off, littleEndian));
            break;
          case 4:
            values.push(view.getUint32(off, littleEndian));
            break;
          case 5: {
            const num = view.getUint32(off, littleEndian);
            const den = view.getUint32(off + 4, littleEndian);
            values.push(den ? num / den : 0);
            break;
          }
          case 6:
            values.push(view.getInt8(off));
            break;
          case 8:
            values.push(view.getInt16(off, littleEndian));
            break;
          case 9:
            values.push(view.getInt32(off, littleEndian));
            break;
          case 10: {
            const num = view.getInt32(off, littleEndian);
            const den = view.getInt32(off + 4, littleEndian);
            values.push(den ? num / den : 0);
            break;
          }
          case 11:
            values.push(view.getFloat32(off, littleEndian));
            break;
          case 12:
            values.push(view.getFloat64(off, littleEndian));
            break;
          default:
            values.push(view.getUint8(off));
            break;
        }
      }
    }

    entries.set(tag, { tag, type, count: numValues, values });
    pos += 12;
  }

  const nextIfdOffset = pos + 4 <= view.byteLength ? view.getUint32(pos, littleEndian) : 0;
  return { entries, nextIfdOffset };
}

function getTagNumber(entries: Map<number, TiffIfdEntry>, tag: number, fallback: number): number {
  const entry = entries.get(tag);
  return entry && entry.values.length > 0 ? entry.values[0] : fallback;
}

function getTagNumbers(entries: Map<number, TiffIfdEntry>, tag: number): number[] {
  return entries.get(tag)?.values ?? [];
}

// ---------- Predictor = 2 (Horizontal Differencing) ----------

function applyHorizontalPredictor(
  raw: Uint8Array,
  width: number,
  rows: number,
  samplesPerPixel: number,
  bitsPerSample: number
): void {
  if (bitsPerSample === 8) {
    const rowStride = width * samplesPerPixel;
    for (let y = 0; y < rows; y += 1) {
      const base = y * rowStride;
      for (let x = samplesPerPixel; x < rowStride; x += 1) {
        if (base + x < raw.length) {
          raw[base + x] = (raw[base + x] + raw[base + x - samplesPerPixel]) & 0xff;
        }
      }
    }
  } else if (bitsPerSample === 16) {
    // 16-bit samples in native TIFF endianness are accumulated modulo 65536
    const rowSamples = width * samplesPerPixel;
    const rowBytes = rowSamples * 2;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    for (let y = 0; y < rows; y += 1) {
      const base = y * rowBytes;
      for (let s = samplesPerPixel; s < rowSamples; s += 1) {
        const curOff = base + s * 2;
        const prevOff = base + (s - samplesPerPixel) * 2;
        if (curOff + 2 <= raw.byteLength) {
          const sum = (view.getUint16(curOff, true) + view.getUint16(prevOff, true)) & 0xffff;
          view.setUint16(curOff, sum, true);
        }
      }
    }
  }
}

// ---------- Merge JPEGTables + JPEG strip (Compression 7) ----------

function mergeJpegTablesAndStrip(tables: Uint8Array | null, strip: Uint8Array): Uint8Array {
  if (!tables || tables.length < 4) return strip;
  // Strip starts with SOI (FF D8) and tables ends with EOI (FF D9)
  const tablesEnd =
    tables[tables.length - 2] === 0xff && tables[tables.length - 1] === 0xd9
      ? tables.length - 2
      : tables.length;
  const stripStart =
    strip.length >= 2 && strip[0] === 0xff && strip[1] === 0xd8 ? 2 : 0;
  const merged = new Uint8Array(tablesEnd + (strip.length - stripStart));
  merged.set(tables.subarray(0, tablesEnd), 0);
  merged.set(strip.subarray(stripStart), tablesEnd);
  return merged;
}

// ---------- Pixel to RGBA conversion ----------

function unpackSample(
  raw: Uint8Array,
  bitOffset: number,
  bps: number,
  littleEndian: boolean
): number {
  if (bps === 8) {
    return raw[bitOffset >> 3] ?? 0;
  }
  if (bps === 1) {
    const byte = raw[bitOffset >> 3] ?? 0;
    return (byte >> (7 - (bitOffset & 7))) & 1;
  }
  if (bps === 4) {
    const byte = raw[bitOffset >> 3] ?? 0;
    return (bitOffset & 7) === 0 ? (byte >> 4) & 0x0f : byte & 0x0f;
  }
  if (bps === 2) {
    const byte = raw[bitOffset >> 3] ?? 0;
    const shift = 6 - (bitOffset & 7);
    return (byte >> shift) & 0x03;
  }
  if (bps === 16) {
    const byteIdx = bitOffset >> 3;
    const lo = raw[byteIdx] ?? 0;
    const hi = raw[byteIdx + 1] ?? 0;
    const val16 = littleEndian ? lo | (hi << 8) : (lo << 8) | hi;
    return val16 >> 8;
  }
  return raw[bitOffset >> 3] ?? 0;
}

function writeBlockToRgba(params: {
  rgba: Uint8ClampedArray;
  imgWidth: number;
  imgHeight: number;
  destX: number;
  destY: number;
  blockWidth: number;
  blockHeight: number;
  raw: Uint8Array;
  photometric: number;
  samplesPerPixel: number;
  bitsPerSample: number[];
  colorMap: number[];
  littleEndian: boolean;
  planeIndex?: number; // set for PlanarConfiguration = 2
}): void {
  const {
    rgba,
    imgWidth,
    imgHeight,
    destX,
    destY,
    blockWidth,
    blockHeight,
    raw,
    photometric,
    samplesPerPixel,
    bitsPerSample,
    colorMap,
    littleEndian,
    planeIndex,
  } = params;

  const bps0 = bitsPerSample[0] || 8;
  const isPlanar = planeIndex !== undefined;
  const effSpp = isPlanar ? 1 : samplesPerPixel;
  const bitsPerRow = blockWidth * effSpp * bps0;
  const bytesPerRow = (bitsPerRow + 7) >> 3;

  const scaleTo255 = (val: number, bps: number): number => {
    if (bps === 8 || bps === 16) return val;
    if (bps === 1) return val ? 255 : 0;
    if (bps === 2) return val * 85;
    if (bps === 4) return val * 17;
    return val;
  };

  for (let by = 0; by < blockHeight; by += 1) {
    const y = destY + by;
    if (y >= imgHeight) break;
    const rowBitStart = by * bytesPerRow * 8;

    for (let bx = 0; bx < blockWidth; bx += 1) {
      const x = destX + bx;
      if (x >= imgWidth) break;
      const dst = (y * imgWidth + x) * 4;
      const pixelBitStart = rowBitStart + bx * effSpp * bps0;

      if (isPlanar) {
        const v = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0);
        if (planeIndex < 3) {
          rgba[dst + planeIndex] = v;
        } else if (planeIndex === 3) {
          rgba[dst + 3] = v;
        }
        if (planeIndex === 0 && samplesPerPixel < 4) {
          rgba[dst + 3] = 255;
        }
        continue;
      }

      if (photometric === 0 || photometric === 1) {
        // WhiteIsZero (0) or BlackIsZero (1)
        let gray = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0);
        if (photometric === 0) gray = 255 - gray;
        const alpha =
          samplesPerPixel >= 2
            ? scaleTo255(unpackSample(raw, pixelBitStart + bps0, bitsPerSample[1] || bps0, littleEndian), bitsPerSample[1] || bps0)
            : 255;
        rgba[dst] = gray;
        rgba[dst + 1] = gray;
        rgba[dst + 2] = gray;
        rgba[dst + 3] = alpha;
      } else if (photometric === 2) {
        // RGB (+ optional alpha)
        const r = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0);
        const g =
          samplesPerPixel >= 2
            ? scaleTo255(unpackSample(raw, pixelBitStart + bps0, bitsPerSample[1] || bps0, littleEndian), bitsPerSample[1] || bps0)
            : r;
        const b =
          samplesPerPixel >= 3
            ? scaleTo255(unpackSample(raw, pixelBitStart + bps0 * 2, bitsPerSample[2] || bps0, littleEndian), bitsPerSample[2] || bps0)
            : r;
        const a =
          samplesPerPixel >= 4
            ? scaleTo255(unpackSample(raw, pixelBitStart + bps0 * 3, bitsPerSample[3] || bps0, littleEndian), bitsPerSample[3] || bps0)
            : 255;
        rgba[dst] = r;
        rgba[dst + 1] = g;
        rgba[dst + 2] = b;
        rgba[dst + 3] = a;
      } else if (photometric === 3) {
        // Palette color (ColorMap has 3 * (1 << bps) entries of uint16)
        const idx = unpackSample(raw, pixelBitStart, bps0, littleEndian);
        const paletteLen = 1 << bps0;
        const r = colorMap.length >= paletteLen ? colorMap[idx] >> 8 : idx;
        const g = colorMap.length >= paletteLen * 2 ? colorMap[paletteLen + idx] >> 8 : idx;
        const b = colorMap.length >= paletteLen * 3 ? colorMap[paletteLen * 2 + idx] >> 8 : idx;
        rgba[dst] = r;
        rgba[dst + 1] = g;
        rgba[dst + 2] = b;
        rgba[dst + 3] = 255;
      } else if (photometric === 5 && samplesPerPixel >= 4) {
        // CMYK -> RGB
        const c = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0) / 255;
        const m = scaleTo255(unpackSample(raw, pixelBitStart + bps0, bps0, littleEndian), bps0) / 255;
        const yVal = scaleTo255(unpackSample(raw, pixelBitStart + bps0 * 2, bps0, littleEndian), bps0) / 255;
        const k = scaleTo255(unpackSample(raw, pixelBitStart + bps0 * 3, bps0, littleEndian), bps0) / 255;
        rgba[dst] = Math.round(255 * (1 - c) * (1 - k));
        rgba[dst + 1] = Math.round(255 * (1 - m) * (1 - k));
        rgba[dst + 2] = Math.round(255 * (1 - yVal) * (1 - k));
        rgba[dst + 3] = 255;
      } else if (photometric === 6 && samplesPerPixel >= 3) {
        // YCbCr -> RGB (non-subsampled fallback)
        const yV = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0);
        const cb = scaleTo255(unpackSample(raw, pixelBitStart + bps0, bps0, littleEndian), bps0) - 128;
        const cr = scaleTo255(unpackSample(raw, pixelBitStart + bps0 * 2, bps0, littleEndian), bps0) - 128;
        rgba[dst] = Math.max(0, Math.min(255, Math.round(yV + 1.402 * cr)));
        rgba[dst + 1] = Math.max(0, Math.min(255, Math.round(yV - 0.344136 * cb - 0.714136 * cr)));
        rgba[dst + 2] = Math.max(0, Math.min(255, Math.round(yV + 1.772 * cb)));
        rgba[dst + 3] = 255;
      } else {
        const gray = scaleTo255(unpackSample(raw, pixelBitStart, bps0, littleEndian), bps0);
        rgba[dst] = gray;
        rgba[dst + 1] = gray;
        rgba[dst + 2] = gray;
        rgba[dst + 3] = 255;
      }
    }
  }
}

// ---------- Decode a single strip or tile ----------

async function decompressBlock(params: {
  compressed: Uint8Array;
  compression: number;
  blockWidth: number;
  blockHeight: number;
  samplesPerPixel: number;
  bitsPerSample: number;
  fillOrder: number;
  t4Options: number;
  predictor: number;
}): Promise<Uint8Array> {
  const {
    compressed,
    compression,
    blockWidth,
    blockHeight,
    samplesPerPixel,
    bitsPerSample,
    fillOrder,
    t4Options,
    predictor,
  } = params;

  const rowBytes = ((blockWidth * samplesPerPixel * bitsPerSample) + 7) >> 3;
  const expectedSize = rowBytes * blockHeight;

  let raw: Uint8Array;
  switch (compression) {
    case 1:
      raw = normalizeFillOrder(compressed, fillOrder);
      break;
    case 2:
      raw = decodeCcittModifiedHuffman(compressed, blockWidth, blockHeight, fillOrder);
      break;
    case 3:
      raw = decodeCcittGroup3(compressed, blockWidth, blockHeight, fillOrder, t4Options);
      break;
    case 4:
      raw = decodeCcittGroup4(compressed, blockWidth, blockHeight, fillOrder);
      break;
    case 5:
      raw = decodeLzw(compressed, expectedSize);
      break;
    case 8:
    case 32946:
      raw = await decodeDeflate(compressed);
      break;
    case 32773:
      raw = decodePackBits(compressed, expectedSize);
      break;
    default:
      throw new Error(`فشرده‌سازی TIFF با کد ${compression} پشتیبانی نمی‌شود.`);
  }

  if (predictor === 2 && (bitsPerSample === 8 || bitsPerSample === 16)) {
    applyHorizontalPredictor(raw, blockWidth, blockHeight, samplesPerPixel, bitsPerSample);
  }
  return raw;
}

// ---------- Main Multi-Page TIFF Decoder ----------

export async function decodeTiffPages(buffer: ArrayBuffer): Promise<DecodedTiffPage[]> {
  const bytes = new Uint8Array(buffer);
  if (!isTiffBytes(bytes)) {
    throw new Error('ساختار فایل با استاندارد TIFF مطابقت ندارد.');
  }

  const littleEndian = bytes[0] === 0x49 && bytes[1] === 0x49;
  const view = new DataView(buffer);
  let ifdOffset = view.getUint32(4, littleEndian);

  const visitedOffsets = new Set<number>();
  const pages: DecodedTiffPage[] = [];
  let pageIndex = 0;

  while (ifdOffset > 0 && !visitedOffsets.has(ifdOffset) && pageIndex < 200) {
    visitedOffsets.add(ifdOffset);
    const { entries, nextIfdOffset } = readIfdEntries(view, ifdOffset, littleEndian);
    ifdOffset = nextIfdOffset;

    if (entries.size === 0) break;

    const width = getTagNumber(entries, 256, 0);
    const height = getTagNumber(entries, 257, 0);
    const orientation = getTagNumber(entries, 274, 1);

    if (width <= 0 || height <= 0) {
      pageIndex += 1;
      continue;
    }

    try {
      const compression = getTagNumber(entries, 259, 1);
      const photometric = getTagNumber(entries, 262, 0);
      const samplesPerPixel = getTagNumber(entries, 277, 1);
      const bpsArr = getTagNumbers(entries, 258);
      const bitsPerSample = bpsArr.length > 0 ? bpsArr : new Array(samplesPerPixel).fill(1);
      const planarConfig = getTagNumber(entries, 284, 1);
      const fillOrder = getTagNumber(entries, 266, 1);
      const t4Options = getTagNumber(entries, 292, 0);
      const predictor = getTagNumber(entries, 317, 1);
      const colorMap = getTagNumbers(entries, 320);

      // Handle JPEG-in-TIFF (Compression 6 = Old JPEG, 7 = New JPEG)
      if (compression === 6 || compression === 7) {
        const jpegInterchangeOffset = getTagNumber(entries, 513, 0);
        const jpegInterchangeLen = getTagNumber(entries, 514, 0);
        if (jpegInterchangeOffset > 0 && jpegInterchangeLen > 0) {
          const slice = bytes.subarray(
            jpegInterchangeOffset,
            Math.min(bytes.length, jpegInterchangeOffset + jpegInterchangeLen)
          );
          pages.push({
            pageIndex,
            width,
            height,
            orientation,
            jpegBlob: new Blob([new Uint8Array(slice)], { type: 'image/jpeg' }),
          });
          pageIndex += 1;
          continue;
        }

        const jpegTablesEntry = entries.get(347);
        const jpegTables =
          jpegTablesEntry && jpegTablesEntry.values.length > 0
            ? new Uint8Array(jpegTablesEntry.values)
            : null;
        const stripOffsets = getTagNumbers(entries, 273);
        const stripCounts = getTagNumbers(entries, 279);
        const rowsPerStrip = getTagNumber(entries, 278, height);

        if (stripOffsets.length === 1) {
          const off = stripOffsets[0];
          const len = stripCounts[0] ?? bytes.length - off;
          const merged = mergeJpegTablesAndStrip(
            jpegTables,
            bytes.subarray(off, Math.min(bytes.length, off + len))
          );
          pages.push({
            pageIndex,
            width,
            height,
            orientation,
            jpegBlob: new Blob([new Uint8Array(merged)], { type: 'image/jpeg' }),
          });
          pageIndex += 1;
          continue;
        }

        if (stripOffsets.length > 1) {
          const jpegStrips: Array<{ blob: Blob; yOffset: number; height: number }> = [];
          for (let s = 0; s < stripOffsets.length; s += 1) {
            const off = stripOffsets[s];
            const len = stripCounts[s] ?? 0;
            if (off <= 0 || len <= 0) continue;
            const merged = mergeJpegTablesAndStrip(
              jpegTables,
              bytes.subarray(off, Math.min(bytes.length, off + len))
            );
            const yOffset = s * rowsPerStrip;
            const stripH = Math.min(rowsPerStrip, height - yOffset);
            jpegStrips.push({
              blob: new Blob([new Uint8Array(merged)], { type: 'image/jpeg' }),
              yOffset,
              height: stripH,
            });
          }
          pages.push({ pageIndex, width, height, orientation, jpegStrips });
          pageIndex += 1;
          continue;
        }
      }

      const rgba = new Uint8ClampedArray(width * height * 4);
      // Fill alpha to 255 by default
      for (let p = 3; p < rgba.length; p += 4) rgba[p] = 255;

      const tileWidth = getTagNumber(entries, 322, 0);
      const tileLength = getTagNumber(entries, 323, 0);
      const tileOffsets = getTagNumbers(entries, 324);
      const tileByteCounts = getTagNumbers(entries, 325);

      if (tileWidth > 0 && tileLength > 0 && tileOffsets.length > 0) {
        // Tiled TIFF
        const tilesAcross = Math.ceil(width / tileWidth);
        const tilesDown = Math.ceil(height / tileLength);
        const tilesPerPlane = tilesAcross * tilesDown;

        for (let t = 0; t < tileOffsets.length; t += 1) {
          const off = tileOffsets[t];
          const len = tileByteCounts[t] ?? bytes.length - off;
          if (off < 0 || off >= bytes.length) continue;
          const compressed = bytes.subarray(off, Math.min(bytes.length, off + len));
          const planeIdx = planarConfig === 2 ? Math.floor(t / tilesPerPlane) : undefined;
          const localIdx = planarConfig === 2 ? t % tilesPerPlane : t;
          const tx = (localIdx % tilesAcross) * tileWidth;
          const ty = Math.floor(localIdx / tilesAcross) * tileLength;
          const raw = await decompressBlock({
            compressed,
            compression,
            blockWidth: tileWidth,
            blockHeight: tileLength,
            samplesPerPixel: planarConfig === 2 ? 1 : samplesPerPixel,
            bitsPerSample: bitsPerSample[planeIdx ?? 0] || 8,
            fillOrder,
            t4Options,
            predictor,
          });
          writeBlockToRgba({
            rgba,
            imgWidth: width,
            imgHeight: height,
            destX: tx,
            destY: ty,
            blockWidth: tileWidth,
            blockHeight: tileLength,
            raw,
            photometric,
            samplesPerPixel,
            bitsPerSample,
            colorMap,
            littleEndian,
            planeIndex: planeIdx,
          });
        }
      } else {
        // Striped TIFF (vast majority of TIFF files)
        const stripOffsets = getTagNumbers(entries, 273);
        const stripByteCounts = getTagNumbers(entries, 279);
        const rowsPerStrip = Math.min(height, getTagNumber(entries, 278, height) || height);
        const stripsPerPlane = Math.ceil(height / rowsPerStrip);

        for (let s = 0; s < stripOffsets.length; s += 1) {
          const off = stripOffsets[s];
          const len = stripByteCounts[s] ?? bytes.length - off;
          if (off < 0 || off >= bytes.length) continue;
          const compressed = bytes.subarray(off, Math.min(bytes.length, off + len));
          const planeIdx = planarConfig === 2 ? Math.floor(s / stripsPerPlane) : undefined;
          const localStripIdx = planarConfig === 2 ? s % stripsPerPlane : s;
          const yStart = localStripIdx * rowsPerStrip;
          if (yStart >= height) continue;
          const stripRows = Math.min(rowsPerStrip, height - yStart);

          const raw = await decompressBlock({
            compressed,
            compression,
            blockWidth: width,
            blockHeight: stripRows,
            samplesPerPixel: planarConfig === 2 ? 1 : samplesPerPixel,
            bitsPerSample: bitsPerSample[planeIdx ?? 0] || 8,
            fillOrder,
            t4Options,
            predictor,
          });

          writeBlockToRgba({
            rgba,
            imgWidth: width,
            imgHeight: height,
            destX: 0,
            destY: yStart,
            blockWidth: width,
            blockHeight: stripRows,
            raw,
            photometric,
            samplesPerPixel,
            bitsPerSample,
            colorMap,
            littleEndian,
            planeIndex: planeIdx,
          });
        }
      }

      pages.push({ pageIndex, width, height, orientation, rgba });
    } catch (err) {
      pages.push({
        pageIndex,
        width,
        height,
        orientation,
        error: err instanceof Error ? err.message : 'خطا در رمزگشایی این صفحه از فایل TIFF.',
      });
    }

    pageIndex += 1;
  }

  return pages;
}

// ---------- Render decoded TIFF page to PNG Blob URL (for browser <img>) ----------

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('نمایش تصویر داخلی JPEG ناموفق بود.'));
    };
    img.src = url;
  });
}

function applyOrientationTransform(
  srcCanvas: HTMLCanvasElement,
  orientation: number
): HTMLCanvasElement {
  if (orientation <= 1 || orientation > 8) return srcCanvas;
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const swap = orientation >= 5 && orientation <= 8;
  const dst = document.createElement('canvas');
  dst.width = swap ? h : w;
  dst.height = swap ? w : h;
  const ctx = dst.getContext('2d');
  if (!ctx) return srcCanvas;

  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, w, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, w, h);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, h);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, h, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, h, w);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, w);
      break;
  }
  ctx.drawImage(srcCanvas, 0, 0);
  return dst;
}

export interface RenderedTiffPage {
  pageIndex: number;
  width: number;
  height: number;
  blobUrl?: string;
  pngBlob?: Blob;
  error?: string;
}

export async function renderTiffPageToBlobUrl(page: DecodedTiffPage): Promise<RenderedTiffPage> {
  if (page.error) {
    return { pageIndex: page.pageIndex, width: page.width, height: page.height, error: page.error };
  }

  // Single JPEG blob inside TIFF
  if (page.jpegBlob && (page.orientation <= 1 || page.orientation > 8)) {
    return {
      pageIndex: page.pageIndex,
      width: page.width,
      height: page.height,
      blobUrl: URL.createObjectURL(page.jpegBlob),
      pngBlob: page.jpegBlob,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = page.width;
  canvas.height = page.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      pageIndex: page.pageIndex,
      width: page.width,
      height: page.height,
      error: 'امکان ایجاد بوم نمایش تصویر فراهم نشد.',
    };
  }

  if (page.jpegBlob) {
    const img = await loadImageFromBlob(page.jpegBlob);
    ctx.drawImage(img, 0, 0, page.width, page.height);
  } else if (page.jpegStrips && page.jpegStrips.length > 0) {
    for (const strip of page.jpegStrips) {
      const img = await loadImageFromBlob(strip.blob);
      ctx.drawImage(img, 0, strip.yOffset, page.width, strip.height);
    }
  } else if (page.rgba) {
    const imgData = new ImageData(new Uint8ClampedArray(page.rgba), page.width, page.height);
    ctx.putImageData(imgData, 0, 0);
  } else {
    return {
      pageIndex: page.pageIndex,
      width: page.width,
      height: page.height,
      error: 'داده تصویری قابل نمایش در این صفحه یافت نشد.',
    };
  }

  const finalCanvas = applyOrientationTransform(canvas, page.orientation);
  const pngBlob = await new Promise<Blob | null>((resolve) =>
    finalCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!pngBlob) {
    return {
      pageIndex: page.pageIndex,
      width: finalCanvas.width,
      height: finalCanvas.height,
      error: 'تبدیل صفحه TIFF به تصویر نمایشی ناموفق بود.',
    };
  }

  return {
    pageIndex: page.pageIndex,
    width: finalCanvas.width,
    height: finalCanvas.height,
    blobUrl: URL.createObjectURL(pngBlob),
    pngBlob,
  };
}
