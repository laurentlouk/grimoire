// ════════════════════════════════════════════════════════════════════════════
//  sigma · PNG: read, crop and write a screenshot
// ════════════════════════════════════════════════════════════════════════════
//
//  Enough PNG for a board: decode the 8-bit RGB or RGBA screenshots a device produces, cut a
//  rectangle out, encode it again. No dependency: zlib is Node's own.

import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Width and height from a PNG's IHDR chunk. */
export const readPngSize = (png: Buffer): { width: number; height: number } => {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG: the signature is missing')
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

export type Raster = { width: number; height: number; rgba: Uint8Array }

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG (what simulators and emulators produce) into RGBA pixels. */
export const decodePng = (png: Buffer): Raster => {
  const { width, height } = readPngSize(png)
  const bitDepth = png[24]
  const colorType = png[25]
  const interlace = png[28]
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
    throw new Error(`Unsupported PNG (bit depth ${bitDepth}, colour type ${colorType}, interlace ${interlace}): need 8-bit RGB or RGBA, not interlaced`)
  }
  const channels = colorType === 6 ? 4 : 3

  const idat: Buffer[] = []
  for (let offset = 8; offset < png.length; ) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + length))
    offset += 12 + length
  }
  const inflated = inflateSync(Buffer.concat(idat))

  const stride = width * channels
  const rgba = new Uint8Array(width * height * 4)
  const previous = new Uint8Array(stride)
  const current = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const filter = inflated[rowStart] as number
    for (let i = 0; i < stride; i++) {
      const raw = inflated[rowStart + 1 + i] as number
      const left = i >= channels ? (current[i - channels] as number) : 0
      const up = previous[i] as number
      const upLeft = i >= channels ? (previous[i - channels] as number) : 0
      let predictor: number
      switch (filter) {
        case 0:
          predictor = 0
          break
        case 1:
          predictor = left
          break
        case 2:
          predictor = up
          break
        case 3:
          predictor = (left + up) >> 1
          break
        case 4:
          predictor = paeth(left, up, upLeft)
          break
        default:
          throw new Error(`PNG row ${y} has unknown filter type ${filter}`)
      }
      current[i] = (raw + predictor) & 0xff
    }
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4
      rgba[out] = current[x * channels] as number
      rgba[out + 1] = current[x * channels + 1] as number
      rgba[out + 2] = current[x * channels + 2] as number
      rgba[out + 3] = channels === 4 ? (current[x * channels + 3] as number) : 255
    }
    previous.set(current)
  }
  return { width, height, rgba }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

const crc32 = (bytes: Buffer): number => {
  let c = 0xffffffff
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const pngChunk = (type: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

/** Encodes RGBA pixels as an 8-bit RGBA, non-interlaced PNG. */
export const encodePng = (raster: Raster): Buffer => {
  const { width, height, rgba } = raster
  const stride = width * 4
  const filtered = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    // Filter type 2 (up): UI screenshots repeat their rows, so this deflates well.
    const out = y * (stride + 1)
    filtered[out] = 2
    for (let i = 0; i < stride; i++) {
      const above = y === 0 ? 0 : (rgba[(y - 1) * stride + i] as number)
      filtered[out + 1 + i] = ((rgba[y * stride + i] as number) - above) & 0xff
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(filtered)), pngChunk('IEND', Buffer.alloc(0))])
}

/** The pixels of `raster` inside the rectangle; it must lie within the image. */
export const cropRaster = (raster: Raster, rect: { x: number; y: number; width: number; height: number }): Raster => {
  const { x, y, width, height } = rect
  if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > raster.width || y + height > raster.height) {
    throw new Error(`Crop ${width}x${height} at ${x},${y} lies outside the ${raster.width}x${raster.height} image`)
  }
  const rgba = new Uint8Array(width * height * 4)
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * raster.width + x) * 4
    rgba.set(raster.rgba.subarray(from, from + width * 4), row * width * 4)
  }
  return { width, height, rgba }
}
