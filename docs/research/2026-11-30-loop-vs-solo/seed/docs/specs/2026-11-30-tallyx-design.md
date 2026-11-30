# tallyx v0.1 — design

Status: approved (roast, 2026-11-30). Plan: `docs/plans/2026-11-30-tallyx.md`.

## Problem

People keep their expenses in a spreadsheet exported as CSV. They want a monthly total per
category from the command line, without a spreadsheet and without trusting floating-point sums.

## Decisions

- Node >= 20, ES modules, **no dependencies**. Tests use `node:test` and live in `test/`.
- Money is **integer cents** everywhere. Never parse or add amounts as floating-point numbers.
- Parsing never stops at the first bad line: it collects one error per bad line and keeps the
  good rows, so one typo does not hide a month of data.
- The CLI's exit codes follow `sysexits.h`: 0 ok, 2 data errors, 64 usage, 66 cannot read input.
- Out of scope: currencies, multi-line quoted fields, other delimiters, writing files.

## Slice 1a — `src/ledger.js`: parse the ledger

`parseLedger(text)` → `{ rows, errors }`

- `text` that is not a string → throws `TypeError`. Bad content never throws.
- Lines end in `\n` or `\r\n`. Line numbers are 1-based physical line numbers of the input.
- Blank lines (empty or whitespace only) are skipped anywhere, and are not errors.
- The first non-blank line is the header. After trimming each field it must be exactly
  `date,amount,category,note`. Otherwise the result is `rows: []` and a single error on the
  header's line; no other line is read.
- Fields are comma-separated. A field may be wrapped in double quotes: inside quotes a comma is
  literal and `""` is one literal `"`. A quote that is never closed on that line is an error
  for that line. Whitespace around a quoted field is ignored.
- Every record must have exactly 4 fields.
- `date`: `YYYY-MM-DD` and a real calendar date (leap years included: `2024-02-29` is valid,
  `2023-02-29` and `2026-04-31` are not).
- `amount`: after trimming, an optional leading `-`, one or more digits, then optionally `.`
  and one or two digits. Nothing else: no `+`, no thousands separators, no exponent, no inner
  spaces, no leading `.`, no trailing `.`. Converted exactly to integer cents (`12.5` → 1250,
  `-0.07` → -7, `003` → 300). `-0`, `-0.0` and `-0.00` are 0, never `-0`.
- `category`: trimmed and lower-cased; must not be empty.
- `note`: trimmed; may be empty.
- A row is `{ line, date, amountCents, category, note }`.
- A bad line yields no row and exactly one error `{ line, message }`, for the first problem
  found in this order: unterminated quote, field count, date, amount, category. `message` is
  human-readable; its wording is free.
- `rows` keep input order; `errors` are in line order.

## Slice 1b — `src/summary.js`: summarize a month, format money

`summarize(rows, { month })` → `{ month, categories, totalCents, count }`

- `rows` are objects shaped like `parseLedger`'s rows (only `date`, `amountCents` and
  `category` are read).
- `month` is `YYYY-MM` with a month 01–12; anything else (including a missing options object)
  → throws `RangeError`.
- Only rows whose `date` falls in that month count.
- `categories` is `[{ category, totalCents, count }]`, one per category present that month.
  Negative amounts (refunds) net against their category; a category netting to 0 is still
  listed. Sorted by `totalCents` descending, ties by `category` ascending (code-unit order).
- `totalCents` is the sum over the month's rows, `count` the number of rows counted.
- No rows that month → `categories: []`, `totalCents: 0`, `count: 0`.
- The input array and its objects are not modified.

`formatCents(cents)` → string

- `cents` must be a safe integer, else throws `TypeError`.
- Two decimals, `.` as decimal point, `,` between thousands groups, `-` prefix for negatives:
  `0` → `0.00`, `5` → `0.05`, `-5` → `-0.05`, `-1234` → `-12.34`, `100000` → `1,000.00`,
  `123456789` → `1,234,567.89`.

## Slice 2 — `bin/tallyx.js`: the CLI

`tallyx summary <file> --month YYYY-MM [--json]`, also runnable as `node bin/tallyx.js …`;
`package.json` gets `"bin": { "tallyx": "bin/tallyx.js" }`.

- Arguments: the command `summary`, one file path, `--month <value>` or `--month=<value>`, and
  optionally `--json`, in any order after `summary`. A missing or unknown command, a missing
  file, a missing or invalid month, an unknown flag or an extra argument is a usage error:
  one line on stderr starting with `usage:`, exit 64, nothing on stdout.
- The file is read as UTF-8; a leading byte-order mark is ignored. A file that cannot be read
  → `error: cannot read <file>` on stderr, exit 66, nothing on stdout.
- Every parse error goes to stderr as `line <n>: <message>`, in line order. The summary is
  still printed from the good rows. Exit 2 when there was any parse error, else 0.
- Text output (default): one line per category in `summarize` order, then a `total` line.
  With `W` the longest of the category names and `total`, and `A` the longest formatted amount
  (including the total's), each line is `name.padEnd(W) + '  ' + formatCents(x).padStart(A)`.
  No trailing spaces beyond that padding, a final newline, nothing else on stdout.
- `--json`: stdout is `JSON.stringify({ ...summary, errors }, null, 2)` plus a newline, where
  `summary` is `summarize`'s result and `errors` the `parseLedger` errors (`[]` when none).
  Parse errors still also go to stderr, and the exit code rules are the same.

## Acceptance

Each slice is done when its behaviour above is covered by tests in `test/` and `npm test`
passes. The release is done when the CLI works end to end on a real file.
