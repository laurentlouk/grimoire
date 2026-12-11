// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the asset CDN's images a capture shows, read once for the system to copy
// ════════════════════════════════════════════════════════════════════════════
//
//  A canvas loads no image from another host, so each image a tree loads from the asset CDN is
//  copied into the system (writer.ts). The bucket snapshot is a listing (keys, sizes, etags), with
//  no bytes, so `sigma init` fetches each address once, in a fixed order:
//    • only an address on the asset CDN (asset-cdn.ts `isAssetCdnUri`, on a host the capture
//      config names); any other host is never fetched;
//    • with no redirect followed, so the bytes come from that host;
//    • at most `MAX_CDN_IMAGE_BYTES`, read as they come: a larger image is not copied;
//    • kept only when it is a PNG, JPEG, GIF or WebP, by its first bytes.
//  What is not copied comes back as why: the writer draws a picture slot there instead.

import { isAssetCdnUri } from '../asset-cdn.ts'
import { byCodePoint } from '../types.ts'
import { MAX_CDN_IMAGE_BYTES, type CdnImage } from './types.ts'

/** The fetch `sigma init` uses: Node's own, or a test's. */
export type CdnFetch = (url: string, init: { redirect: 'error'; signal: AbortSignal }) => Promise<Response>

const CDN_TIMEOUT_MS = 30000

/** An SVG document's start: an XML declaration, comments and a doctype may come before its `<svg>`. */
const SVG_START = /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE\s+svg[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i

/** `png`, `jpg`, `gif`, `webp` or `svg`, by the file's first bytes; null for anything else. */
export const cdnExtensionOf = (bytes: Buffer): string | null => {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('latin1'))) return 'gif'
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  if (SVG_START.test(bytes.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart())) return 'svg'
  return null
}

/** The body, read up to `max` bytes; null once it is larger. */
async function cdnBody(response: Response, max: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel()
    return null
  }
  if (response.body === null) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

/** One address: its bytes and extension, or why it is not copied. */
async function cdnRead(address: string, hosts: readonly string[], fetch: CdnFetch): Promise<CdnImage | string> {
  if (!hosts.some((host) => isAssetCdnUri(address, host))) return `not on the asset CDN (${hosts.length === 0 ? 'the capture config names none' : hosts.join(', ')}): never fetched`
  let response: Response
  try {
    response = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(CDN_TIMEOUT_MS) })
  } catch (error) {
    return `the fetch failed: ${error instanceof Error ? error.message : String(error)}`
  }
  if (!response.ok) {
    await response.body?.cancel()
    return `the CDN answered ${response.status}`
  }
  let bytes: Buffer | null
  try {
    bytes = await cdnBody(response, MAX_CDN_IMAGE_BYTES)
  } catch (error) {
    return `the fetch failed: ${error instanceof Error ? error.message : String(error)}`
  }
  if (bytes === null) return `larger than the ${MAX_CDN_IMAGE_BYTES} bytes an image may be`
  const ext = cdnExtensionOf(bytes)
  return ext === null ? 'not a PNG, JPEG, GIF, WebP or SVG' : { bytes, ext }
}

/** Each address, read once, one after the other in sorted order: its bytes, or why it is not copied. */
export async function readCdnImages(addresses: Iterable<string>, hosts: readonly string[], fetch: CdnFetch): Promise<Map<string, CdnImage | string>> {
  const read = new Map<string, CdnImage | string>()
  for (const address of [...new Set(addresses)].sort(byCodePoint)) read.set(address, await cdnRead(address, hosts, fetch))
  return read
}
