// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · personal data in a recording: found before it is written, redacted by rule
// ════════════════════════════════════════════════════════════════════════════
//
//  A recording can hold personal data (spec D7): the backend answered for a real account. Before
//  `sigma record` writes one, it applies the source's redaction rules to the answers, then scans
//  what is left, requests and answers, for:
//    • emails (an address in a reserved example domain, as a rule writes, is no one's);
//    • phone numbers (international, French, North American), in strings and in numbers: a whole
//      number of 10 to 15 digits that is not a Unix time in seconds or milliseconds (2001–2049), or
//      one of 6 digits or more under a phone's field name (phone, mobile, tel, msisdn, fax);
//    • tokens (JWT-shaped);
//    • keys (known key shapes, private key blocks, or a value under a secret's name);
//    • street addresses (a number then a street type, in English or French).
//  Every string and number of a JSON value is scanned, and every object key; a REST request's path
//  and query (names and values) too. A body kept as base64 is decoded and scanned as text when it is
//  UTF-8; one that is not cannot be scanned, which is a finding of its own (`binary`).
//  A finding names where it is and shows only the first two characters of what it matched; a key
//  that holds personal data is named `<key n>` (its place among its object's keys) in every path.
//  Every pattern runs in time linear in the text: a scan never hangs on a long value.
//
//  A rule replaces, in the answers only, either the value at a path (`$.data.user.email`,
//  `$.data.users[*].email`, `$.data.user.*`) or every match of a pattern in every string, a UTF-8
//  base64 body's decoded text included (encoded again). Requests are never redacted: a request's
//  key is how its answer is found again at replay.

import type { StoredAnswer, StoredResponse, StoredRestRequest } from './answers.ts'
import { storedRequestKey } from './answers.ts'

/** `binary`: a body that is not UTF-8, so not scanned. */
export type PiiKind = 'email' | 'phone' | 'address' | 'token' | 'key' | 'binary'

export type PiiFinding = {
  /** The answer's request key. */
  answer: string
  where: 'request' | 'response'
  /** `$.data.user.email` in a JSON value, `$text` for a text body, `$base64` for a base64 body, `$path` for a REST path, `$query.<name>` for a query parameter. */
  path: string
  kind: PiiKind
  /** The match's first two characters and its length, never the value (for `binary`, the body's size). */
  sample: string
}

export type RedactRule = { path: string; replace: string } | { pattern: string; replace: string }

const RESERVED_EMAIL_DOMAIN = /@(?:(?:[\w-]+\.)*example(?:\.(?:com|org|net))?|(?:[\w-]+\.)*(?:invalid|test|localhost))$/i

/** A signed token (a JWT). */
const TOKEN_PATTERNS = [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g]

/** A key by its known prefix (a payment provider's, a cloud's, a code host's, a chat app's), and a private key's armour. */
const KEY_PATTERNS = [/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bgh[pousr]_[A-Za-z0-9]{30,}/g, /\bxox[abpr]-[A-Za-z0-9-]{10,}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----/g]

/** The patterns of a secret: a token or a key, as the record's scan finds them. Global: reset `lastIndex`, or copy without `g`. */
export const SECRET_PATTERNS: readonly RegExp[] = [...TOKEN_PATTERNS, ...KEY_PATTERNS]

const PII_PATTERNS: { kind: PiiKind; patterns: RegExp[] }[] = [
  // The local part is bounded (64, as RFC 5321 bounds it), and so are the labels: unbounded, a long
  // run of letters with no `@` took time quadratic in its length.
  { kind: 'email', patterns: [/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,63}/g] },
  {
    kind: 'phone',
    patterns: [/(?<![\w+])(?:\+|00)[1-9]\d{0,2}(?:[\s.-]?\d){6,12}(?!\d)/g, /(?<![\d+])0[1-9](?:[\s.-]?\d{2}){4}(?!\d)/g, /(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g],
  },
  {
    kind: 'address',
    patterns: [
      /\b\d{1,5}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.?|boulevard|bd|chemin|all[ée]e|impasse|place|quai|cours)\b(?:\s+[\wÀ-ÿ'-]+){0,4}/gi,
      /\b\d{1,5}[A-Za-z]?\s+(?:[A-Z][\w'-]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct)\b/g,
    ],
  },
  { kind: 'token', patterns: TOKEN_PATTERNS },
  { kind: 'key', patterns: KEY_PATTERNS },
]

/** A field whose value is a secret whatever it looks like. */
const SECRET_FIELD = /^(?:password|passwd|secret|client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|token)$/i

const sampleOf = (match: string): string => `${match.slice(0, 2)}… (${match.length} characters)`

/** The findings in one string at `path`: at most one per kind, its first match. */
function findingsInString(text: string, field: string | null): { kind: PiiKind; sample: string }[] {
  const found: { kind: PiiKind; sample: string }[] = []
  for (const { kind, patterns } of PII_PATTERNS) {
    const match = patterns
      .flatMap((pattern) => [...text.matchAll(pattern)].map((hit) => hit[0]))
      .find((hit) => kind !== 'email' || !RESERVED_EMAIL_DOMAIN.test(hit))
    if (match !== undefined) found.push({ kind, sample: sampleOf(match) })
  }
  if (field !== null && SECRET_FIELD.test(field) && text !== '' && !found.some((finding) => finding.kind === 'key' || finding.kind === 'token')) found.push({ kind: 'key', sample: sampleOf(text) })
  return found
}

/** What is scanned: a string (an object key is one) or a number, where it is, and the field it sits under. */
type Leaf = { path: string; field: string | null; text: string; number?: number }

/** A field whose number is a phone number when it has 6 digits or more. */
const PHONE_FIELD = /phone|mobile|^tel(?:ephone)?$|msisdn|^fax$/i

/** Whether a number looks like a phone number: see the header. */
function phoneLikeNumber(value: number, field: string | null): boolean {
  if (!Number.isSafeInteger(value) || value <= 0) return false
  const digits = String(value).length
  if (field !== null && PHONE_FIELD.test(field) && digits >= 6) return true
  const unixTime = (value >= 1e9 && value < 2.5e9) || (value >= 1e12 && value < 2.5e12)
  return digits >= 10 && digits <= 15 && !unixTime
}

/** A key as a path segment: itself, or `<key n>` when it holds personal data. */
const keySegment = (key: string, index: number): string => (findingsInString(key, null).length > 0 ? `<key ${index}>` : key)

/** Every string and number leaf of a JSON value, and every object key, with its path and the field it sits under. */
function jsonLeaves(value: unknown, at: string, field: string | null): Leaf[] {
  if (typeof value === 'string') return [{ path: at, field, text: value }]
  if (typeof value === 'number') return [{ path: at, field, text: String(value), number: value }]
  if (Array.isArray(value)) return value.flatMap((item, index) => jsonLeaves(item, `${at}[${index}]`, field))
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, inner], index) => {
      const segment = `${at}.${keySegment(key, index)}`
      return [{ path: segment, field: null, text: key }, ...jsonLeaves(inner, segment, key)]
    })
  }
  return []
}

/** The findings of one leaf. */
const leafFindings = (leaf: Leaf): { kind: PiiKind; sample: string }[] =>
  leaf.number === undefined ? findingsInString(leaf.text, leaf.field) : phoneLikeNumber(leaf.number, leaf.field) ? [{ kind: 'phone', sample: sampleOf(leaf.text) }] : []

// Fatal: bytes that are not UTF-8 are not text. A byte order mark is kept, so text encoded again is the same bytes.
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** A base64 body's text, or null when its bytes are not UTF-8. */
function base64Text(base64: string): string | null {
  try {
    return UTF8.decode(Buffer.from(base64, 'base64'))
  } catch {
    return null
  }
}

/** A response's leaves, or the binary finding of a base64 body that is not UTF-8. */
function responseScan(response: StoredResponse | undefined): { leaves: Leaf[]; binary: number | null } {
  if (response === undefined) return { leaves: [], binary: null }
  if (response.json !== undefined) return { leaves: jsonLeaves(response.json, '$', null), binary: null }
  if (response.text !== undefined) return { leaves: [{ path: '$text', field: null, text: response.text }], binary: null }
  if (response.base64 !== undefined) {
    const text = base64Text(response.base64)
    return text === null ? { leaves: [], binary: Buffer.from(response.base64, 'base64').length } : { leaves: [{ path: '$base64', field: null, text }], binary: null }
  }
  return { leaves: [], binary: null }
}

/** A REST request's leaves: its path, then each query parameter's name and value. */
function restRequestLeaves(request: StoredRestRequest): Leaf[] {
  const query = [...new URLSearchParams(request.query ?? '')].flatMap(([name, value], index): Leaf[] => {
    const at = `$query.${keySegment(name, index)}`
    return [{ path: at, field: null, text: name }, { path: at, field: name, text: value }]
  })
  return [{ path: '$path', field: null, text: request.path }, ...query, ...jsonLeaves(request.body, '$body', null)]
}

/** Every finding of personal data in `answers`, in order: per answer, its request then its response. */
export function scanForPersonalData(answers: readonly StoredAnswer[]): PiiFinding[] {
  return answers.flatMap((entry) => {
    const answer = storedRequestKey(entry.request)
    const request = entry.request
    const requestLeaves = 'operation' in request ? jsonLeaves(request.variables, '$.variables', null) : restRequestLeaves(request)
    const findingsAt = (where: PiiFinding['where'], leaves: Leaf[]): PiiFinding[] =>
      leaves.flatMap((leaf) => leafFindings(leaf).map((finding) => ({ answer, where, path: leaf.path, kind: finding.kind, sample: finding.sample })))
    const response = responseScan(entry.response)
    const binary: PiiFinding[] = response.binary === null ? [] : [{ answer, where: 'response', path: '$base64', kind: 'binary', sample: `unscanned binary body (${response.binary} bytes)` }]
    return [...findingsAt('request', requestLeaves), ...findingsAt('response', response.leaves), ...binary]
  })
}

// ── redaction ──

/** `$.a.b[*].c` → ['a', 'b', '*', 'c'] (`[n]` → 'n'); null when it is not such a path. */
export function parseRedactPath(text: string): string[] | null {
  if (!text.startsWith('$')) return null
  const parts: string[] = []
  const step = /\.([A-Za-z_$][\w$-]*|\*)|\[(\d+|\*)\]/y
  step.lastIndex = 1
  while (step.lastIndex < text.length) {
    const at = step.lastIndex
    const match = step.exec(text)
    if (match === null || match.index !== at) return null
    parts.push(match[1] ?? match[2] ?? '')
  }
  return parts.length === 0 ? null : parts
}

/** `value` with what `parts` reaches replaced by `replace`. */
function replaceAtPath(value: unknown, parts: readonly string[], replace: string): unknown {
  if (parts.length === 0) return replace
  const [head = '', ...rest] = parts
  if (Array.isArray(value)) return value.map((item, index) => (head === '*' || head === String(index) ? replaceAtPath(item, rest, replace) : item))
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, head === '*' || head === key ? replaceAtPath(inner, rest, replace) : inner]))
  }
  return value
}

/** `value` with every match of `pattern` in its strings replaced. */
const replaceInStrings = (value: unknown, pattern: RegExp, replace: string): unknown =>
  typeof value === 'string'
    ? value.replace(pattern, replace)
    : Array.isArray(value)
      ? value.map((item) => replaceInStrings(item, pattern, replace))
      : typeof value === 'object' && value !== null
        ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, replaceInStrings(inner, pattern, replace)]))
        : value

/** `answers` with `rules` applied to their responses, in order; the input is left as it was. */
export function redactAnswers(answers: readonly StoredAnswer[], rules: readonly RedactRule[]): StoredAnswer[] {
  return answers.map((entry) => {
    if (entry.response === undefined) return entry
    let response: StoredResponse = { ...entry.response }
    for (const rule of rules) {
      if ('path' in rule) {
        const parts = parseRedactPath(rule.path)
        if (parts !== null && response.json !== undefined) response = { ...response, json: replaceAtPath(response.json, parts, rule.replace) }
      } else {
        const pattern = new RegExp(rule.pattern, 'g')
        if (response.json !== undefined) response = { ...response, json: replaceInStrings(response.json, pattern, rule.replace) }
        if (response.text !== undefined) response = { ...response, text: response.text.replace(pattern, rule.replace) }
        const decoded = response.base64 === undefined ? null : base64Text(response.base64)
        const replaced = decoded === null ? null : decoded.replace(pattern, rule.replace)
        if (replaced !== null && replaced !== decoded) response = { ...response, base64: Buffer.from(replaced, 'utf8').toString('base64') }
      }
    }
    return { ...entry, response }
  })
}
