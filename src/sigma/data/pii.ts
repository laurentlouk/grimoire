// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · personal data in a recording: found before it is written, redacted by rule
// ════════════════════════════════════════════════════════════════════════════
//
//  A recording can hold personal data (spec D7): the backend answered for a real account. Before
//  `sigma record` writes one, it applies the source's redaction rules to the answers, then scans
//  what is left, requests and answers, for:
//    • emails (an address in a reserved example domain, as a rule writes, is no one's);
//    • phone numbers (international, French, North American);
//    • tokens (JWT-shaped);
//    • keys (known key shapes, private key blocks, or a value under a secret's name);
//    • street addresses (a number then a street type, in English or French).
//  A finding names where it is and shows only the first two characters of what it matched.
//
//  A rule replaces, in the answers only, either the value at a path (`$.data.user.email`,
//  `$.data.users[*].email`, `$.data.user.*`) or every match of a pattern in every string. Requests
//  are never redacted: a request's key is how its answer is found again at replay.

import type { StoredAnswer, StoredResponse } from './answers.ts'
import { storedRequestKey } from './answers.ts'

export type PiiKind = 'email' | 'phone' | 'address' | 'token' | 'key'

export type PiiFinding = {
  /** The answer's request key. */
  answer: string
  where: 'request' | 'response'
  /** `$.data.user.email` in a JSON value, `$text` for a text body, `$query.<name>` for a query parameter. */
  path: string
  kind: PiiKind
  /** The match's first two characters and its length, never the value. */
  sample: string
}

export type RedactRule = { path: string; replace: string } | { pattern: string; replace: string }

const RESERVED_EMAIL_DOMAIN = /@(?:(?:[\w-]+\.)*example(?:\.(?:com|org|net))?|(?:[\w-]+\.)*(?:invalid|test|localhost))$/i

const PII_PATTERNS: { kind: PiiKind; patterns: RegExp[] }[] = [
  { kind: 'email', patterns: [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g] },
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
  { kind: 'token', patterns: [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g] },
  {
    kind: 'key',
    patterns: [/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bgh[pousr]_[A-Za-z0-9]{30,}/g, /\bxox[abpr]-[A-Za-z0-9-]{10,}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  },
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

/** Every string leaf of a JSON value, with its path and the field it sits under. */
function stringLeaves(value: unknown, at: string, field: string | null): { path: string; field: string | null; text: string }[] {
  if (typeof value === 'string') return [{ path: at, field, text: value }]
  if (Array.isArray(value)) return value.flatMap((item, index) => stringLeaves(item, `${at}[${index}]`, field))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, inner]) => stringLeaves(inner, `${at}.${key}`, key))
  return []
}

const responseLeaves = (response: StoredResponse | undefined): { path: string; field: string | null; text: string }[] =>
  response === undefined ? [] : response.json !== undefined ? stringLeaves(response.json, '$', null) : response.text !== undefined ? [{ path: '$text', field: null, text: response.text }] : []

/** Every finding of personal data in `answers`, in order: per answer, its request then its response. */
export function scanForPersonalData(answers: readonly StoredAnswer[]): PiiFinding[] {
  return answers.flatMap((entry) => {
    const answer = storedRequestKey(entry.request)
    const request = entry.request
    const requestLeaves =
      'operation' in request
        ? stringLeaves(request.variables, '$.variables', null)
        : [...[...new URLSearchParams(request.query ?? '')].map(([name, value]) => ({ path: `$query.${name}`, field: name, text: value })), ...stringLeaves(request.body, '$body', null)]
    const findingsAt = (where: PiiFinding['where'], leaves: { path: string; field: string | null; text: string }[]): PiiFinding[] =>
      leaves.flatMap((leaf) => findingsInString(leaf.text, leaf.field).map((finding) => ({ answer, where, path: leaf.path, kind: finding.kind, sample: finding.sample })))
    return [...findingsAt('request', requestLeaves), ...findingsAt('response', responseLeaves(entry.response))]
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
      }
    }
    return { ...entry, response }
  })
}
