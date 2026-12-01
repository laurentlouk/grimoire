export function summarize(rows, opts) {
  const month = opts && opts.month
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RangeError('month must be YYYY-MM')
  const by = new Map(); let total = 0, count = 0
  for (const r of rows) {
    if (!r.date.startsWith(month + '-')) continue
    const g = by.get(r.category) || { category: r.category, totalCents: 0, count: 0 }
    g.totalCents += r.amountCents; g.count++; by.set(r.category, g); total += r.amountCents; count++
  }
  const categories = [...by.values()].sort((a, b) => b.totalCents - a.totalCents || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0))
  return { month, categories, totalCents: total, count }
}
export function formatCents(c) {
  if (!Number.isSafeInteger(c)) throw new TypeError('cents must be a safe integer')
  const neg = c < 0; const a = Math.abs(c); const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${neg ? '-' : ''}${whole}.${String(a % 100).padStart(2, '0')}`
}
