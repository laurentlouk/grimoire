// ════════════════════════════════════════════════════════════════════════════
//  sigma · addresses on the project's asset CDN
// ════════════════════════════════════════════════════════════════════════════
//
//  The asset CDN is the one remote host a capture may load images from. Its host is the
//  project's (the bucket snapshot names it): an address belongs to it only when it is https on
//  exactly that host, no port, no user info, no look-alike.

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
