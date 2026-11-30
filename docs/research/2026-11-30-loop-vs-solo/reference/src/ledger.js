const HEADER = ['date', 'amount', 'category', 'note']
function split(line) {
  const out = []; let i = 0
  while (true) {
    let j = i; while (j < line.length && (line[j] === ' ' || line[j] === '\t')) j++
    if (line[j] === '"') {
      let v = ''; j++
      while (true) {
        if (j >= line.length) return null
        if (line[j] === '"') { if (line[j + 1] === '"') { v += '"'; j += 2; continue } j++; break }
        v += line[j++]
      }
      while (j < line.length && (line[j] === ' ' || line[j] === '\t')) j++
      out.push({ v, q: true })
      if (j >= line.length) return out
      if (line[j] !== ',') return out.concat([{ v: 'x' }, { v: 'x' }, { v: 'x' }, { v: 'x' }]) // garbage after quote → count error
      i = j + 1
    } else {
      const k = line.indexOf(',', i)
      if (k < 0) { out.push({ v: line.slice(i) }); return out }
      out.push({ v: line.slice(i, k) }); i = k + 1
    }
  }
}
const validDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false
  const y = +m[1], mo = +m[2], d = +m[3]; if (mo < 1 || mo > 12 || d < 1) return false
  const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
  return d <= dim
}
const toCents = (s) => {
  const m = /^(-?)([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(s); if (!m) return null
  const c = Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0'))
  return c === 0 ? 0 : (m[1] ? -c : c)
}
export function parseLedger(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string')
  const lines = text.split(/\r?\n/); const rows = []; const errors = []; let header = false
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]; const no = n + 1
    if (line.trim() === '') continue
    if (!header) {
      const f = split(line)
      if (!f || f.length !== 4 || f.some((x, i) => x.v.trim() !== HEADER[i])) return { rows: [], errors: [{ line: no, message: 'bad header' }] }
      header = true; continue
    }
    const f = split(line)
    if (!f) { errors.push({ line: no, message: 'unterminated quote' }); continue }
    if (f.length !== 4) { errors.push({ line: no, message: `expected 4 fields, got ${f.length}` }); continue }
    const v = f.map((x) => x.q ? x.v : x.v)
    const date = v[0].trim(); if (!validDate(date)) { errors.push({ line: no, message: 'bad date' }); continue }
    const c = toCents(v[1].trim()); if (c === null) { errors.push({ line: no, message: 'bad amount' }); continue }
    const cat = v[2].trim().toLowerCase(); if (!cat) { errors.push({ line: no, message: 'empty category' }); continue }
    rows.push({ line: no, date, amountCents: c, category: cat, note: v[3].trim() })
  }
  return { rows, errors }
}
