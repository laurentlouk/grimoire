// ════════════════════════════════════════════════════════════════════════════
//  sigma · addresses on the project's asset CDN
// ════════════════════════════════════════════════════════════════════════════
//
//  The asset CDN is the one remote host a capture may load images from. Its host is the
//  project's (the bucket snapshot names it): an address belongs to it only when it is https on
//  exactly that host, no port, no user info, no look-alike. An image the app could not load
//  from it comes back over the channel as a message, read here as an AssetImageError.

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const assetUriPattern = (host: string): RegExp => new RegExp(`^https:\\/\\/${escapeRegExp(host)}(?=[/?#]|$)`, 'i')

/** An https address on exactly the asset CDN `host`. */
export const isAssetCdnUri = (uri: string, host: string): boolean => assetUriPattern(host).test(uri)

/** The object key in the bucket (`levels/lvl-1.png`), null off the asset CDN `host`. */
export const assetKeyOf = (uri: string, host: string): string | null => {
  const pattern = assetUriPattern(host)
  if (!pattern.test(uri)) return null
  const rest = uri.replace(pattern, '').split(/[?#]/)[0] ?? ''
  return rest.replace(/^\//, '')
}

const ASSET_IMAGE_FAILURE = /asset image did not load: (\S+) \((.*)\)$/

/** An image of the asset CDN did not load (the CDN answered with an error, or too slowly), as the app reports it. */
export class AssetImageError extends Error {
  readonly uri: string
  readonly reason: string
  constructor(uri: string, reason: string) {
    super(`asset image did not load: ${uri} (${reason})`)
    this.name = 'AssetImageError'
    this.uri = uri
    this.reason = reason
  }
}

/** The error behind a message the app sent over the channel, null for any other message. */
export const parseAssetImageError = (message: string): AssetImageError | null => {
  const match = ASSET_IMAGE_FAILURE.exec(message)
  return match ? new AssetImageError(match[1] as string, match[2] as string) : null
}
