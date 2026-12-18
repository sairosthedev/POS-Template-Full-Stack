// Sales report for a date range: preset ranges, totals, a printable A4 page
// and a CSV export. Dates are the shop's local days; the server is asked for
// [from, to) as exact times, so it never has to guess the time zone.

const DAY_MS = 24 * 60 * 60 * 1000;

export const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
];

const pad = (n) => String(n).padStart(2, '0');

/** yyyy-mm-dd of a local date, as <input type="date"> uses. */
export function toInputDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a yyyy-mm-dd string. */
export function fromInputDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** { from, to } as yyyy-mm-dd, both days included. Weeks start on Monday. */
export function presetDates(id, now = new Date()) {
  const today = startOfDay(now);
  let from = today;
  let to = today;
  if (id === 'yesterday') from = to = addDays(today, -1);
  if (id === 'week') from = addDays(today, -((today.getDay() + 6) % 7));
  if (id === 'month') from = new Date(today.getFullYear(), today.getMonth(), 1);
  if (id === 'lastMonth') {
    from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    to = new Date(today.getFullYear(), today.getMonth(), 0);
  }
  return { from: toInputDate(from), to: toInputDate(to) };
}

/** Exact start and end times of the chosen days: sales at or after `from`, before `to`. */
export function rangeTimes(fromDate, toDate) {
  const from = fromInputDate(fromDate);
  const to = addDays(fromInputDate(toDate), 1);
  return { from, to, days: Math.max(1, Math.round((to - from) / DAY_MS)) };
}

export function fmtDay(d) {
  return new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(d) {
  return new Date(d).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function rangeLabel(fromDate, toDate) {
  return fromDate === toDate
    ? fmtDay(fromInputDate(fromDate))
    : `${fmtDay(fromInputDate(fromDate))} – ${fmtDay(fromInputDate(toDate))}`;
}

const PAY_KEYS = ['cash', 'card', 'online'];
export const PAY_LABELS = { cash: 'Cash', card: 'Card', online: 'Online', other: 'Other' };

export function payKey(method) {
  const k = String(method || 'cash').toLowerCase();
  if (k === 'mobile') return 'online';
  return PAY_KEYS.includes(k) ? k : 'other';
}

export function receiptNoOf(sale) {
  return String(sale.receiptNo || String(sale._id || '').slice(-8).toUpperCase() || '—');
}

export function cashierName(sale) {
  const c = sale.cashierId;
  return (c && typeof c === 'object' && (c.name || c.email)) || 'Unknown';
}

export function itemCount(sale) {
  return (sale.items || []).reduce((a, i) => a + Number(i.quantity || 0), 0);
}

export function summarizeSales(sales = []) {
  const byPay = { cash: 0, card: 0, online: 0, other: 0 };
  const countByPay = { cash: 0, card: 0, online: 0, other: 0 };
  const products = new Map();
  const cashiers = new Map();
  let total = 0;
  let itemsSold = 0;

  for (const s of sales) {
    const amount = Number(s.total || 0);
    const k = payKey(s.paymentMethod);
    total += amount;
    byPay[k] += amount;
    countByPay[k] += 1;

    const name = cashierName(s);
    const c = cashiers.get(name) || { name, count: 0, total: 0 };
    c.count += 1;
    c.total += amount;
    cashiers.set(name, c);

    for (const i of s.items || []) {
      const qty = Number(i.quantity || 0);
      const key = String(i.productId?._id || i.productId || i.name);
      const p = products.get(key) || { name: i.name || 'Item', qty: 0, amount: 0 };
      p.qty += qty;
      p.amount += qty * Number(i.price || 0);
      products.set(key, p);
      itemsSold += qty;
    }
  }

  return {
    count: sales.length,
    total,
    itemsSold,
    average: sales.length ? total / sales.length : 0,
    byPay,
    countByPay,
    payKeys: [...PAY_KEYS, ...(countByPay.other ? ['other'] : [])],
    products: [...products.values()].sort((a, b) => b.amount - a.amount),
    cashiers: [...cashiers.values()].sort((a, b) => b.total - a.total),
  };
}

export function currencySymbol(currency) {
  const c = String(currency || 'USD').toUpperCase();
  return c === 'USD' ? '$' : `${c} `;
}

const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const qtyText = (q) => (Number.isInteger(q) ? String(q) : q.toFixed(2));

/** A complete A4 page for the browser's print dialog (or Save as PDF). */
export function buildReportHtml({ store = {}, fromDate, toDate, sales, summary, printedBy, now = new Date() }) {
  const sym = currencySymbol(store.currency);
  const m = (n) => `${sym}${Number(n || 0).toFixed(2)}`;
  const oneDay = fromDate === toDate;
  const ordered = [...sales].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  const payRows = summary.payKeys
    .map((k) => `<tr><td>${PAY_LABELS[k]}</td><td class="n">${summary.countByPay[k]}</td><td class="n">${m(summary.byPay[k])}</td></tr>`)
    .join('');
  const cashierRows = summary.cashiers
    .map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${c.count}</td><td class="n">${m(c.total)}</td></tr>`)
    .join('');
  const productRows = summary.products
    .map((p) => `<tr><td>${esc(p.name)}</td><td class="n">${qtyText(p.qty)}</td><td class="n">${m(p.amount)}</td></tr>`)
    .join('');
  const saleRows = ordered
    .map(
      (s) => `<tr>
        <td class="mono">${esc(receiptNoOf(s))}</td>
        <td>${esc(oneDay ? new Date(s.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : fmtDateTime(s.createdAt))}</td>
        <td>${esc(cashierName(s))}</td>
        <td>${PAY_LABELS[payKey(s.paymentMethod)]}</td>
        <td class="n">${qtyText(itemCount(s))}</td>
        <td class="n">${m(s.total)}</td></tr>`,
    )
    .join('');

  const contact = [store.address, store.phone ? `Tel: ${store.phone}` : '', store.email].filter(Boolean).map(esc).join(' · ');

  return `<!doctype html>
<html><head><meta charset="utf-8" />
<title>${esc(oneDay ? 'Day-end report' : 'Sales report')} ${esc(fromDate)}${oneDay ? '' : ` to ${esc(toDate)}`}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #14261a; font-size: 11px; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #2E7D32; padding-bottom: 8px; margin-bottom: 14px; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 13px; margin: 18px 0 6px; color: #2E7D32; text-transform: uppercase; letter-spacing: .06em; }
  .muted { color: #5b6b60; }
  .right { text-align: right; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .kpi { border: 1px solid #d9e3db; border-radius: 6px; padding: 8px 10px; }
  .kpi b { display: block; font-size: 16px; margin-top: 2px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 4px 6px; border-bottom: 1px solid #e3e9e4; text-align: left; vertical-align: top; }
  th { font-size: 9.5px; text-transform: uppercase; letter-spacing: .05em; color: #5b6b60; border-bottom: 1px solid #b9c7bc; }
  td.n, th.n { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 1px solid #b9c7bc; border-bottom: none; }
  .mono { font-family: Consolas, 'Courier New', monospace; }
  tr { break-inside: avoid; }
  thead { display: table-header-group; }
  footer { margin-top: 18px; text-align: center; color: #5b6b60; }
</style></head>
<body>
  <header>
    <div>
      <h1>${esc(store.companyName || 'Sales report')}</h1>
      ${contact ? `<div class="muted">${contact}</div>` : ''}
    </div>
    <div class="right">
      <div><b>${oneDay ? 'Day-end report' : 'Sales report'}</b></div>
      <div>${esc(rangeLabel(fromDate, toDate))}</div>
      <div class="muted">Printed ${esc(fmtDateTime(now))}${printedBy ? ` by ${esc(printedBy)}` : ''}</div>
    </div>
  </header>

  <div class="kpis">
    <div class="kpi">Total sales<b>${m(summary.total)}</b></div>
    <div class="kpi">Transactions<b>${summary.count}</b></div>
    <div class="kpi">Items sold<b>${qtyText(summary.itemsSold)}</b></div>
    <div class="kpi">Average sale<b>${m(summary.average)}</b></div>
  </div>

  <div class="cols">
    <div>
      <h2>By payment</h2>
      <table><thead><tr><th>Payment</th><th class="n">Sales</th><th class="n">Amount</th></tr></thead>
      <tbody>${payRows}</tbody>
      <tfoot><tr><td>Total</td><td class="n">${summary.count}</td><td class="n">${m(summary.total)}</td></tr></tfoot></table>
    </div>
    <div>
      <h2>By cashier</h2>
      <table><thead><tr><th>Cashier</th><th class="n">Sales</th><th class="n">Amount</th></tr></thead>
      <tbody>${cashierRows || '<tr><td colspan="3" class="muted">No sales</td></tr>'}</tbody></table>
    </div>
  </div>

  <h2>Items sold</h2>
  <table><thead><tr><th>Product</th><th class="n">Qty</th><th class="n">Amount</th></tr></thead>
  <tbody>${productRows || '<tr><td colspan="3" class="muted">No items sold</td></tr>'}</tbody>
  <tfoot><tr><td>Total</td><td class="n">${qtyText(summary.itemsSold)}</td><td class="n">${m(summary.total)}</td></tr></tfoot></table>

  <h2>Transactions (${summary.count})</h2>
  <table><thead><tr><th>Receipt</th><th>${oneDay ? 'Time' : 'Date'}</th><th>Cashier</th><th>Payment</th><th class="n">Items</th><th class="n">Total</th></tr></thead>
  <tbody>${saleRows || '<tr><td colspan="6" class="muted">No sales in this period</td></tr>'}</tbody>
  <tfoot><tr><td colspan="5">Total</td><td class="n">${m(summary.total)}</td></tr></tfoot></table>

  <footer>End of report</footer>
</body></html>`;
}

/** Prints a full HTML page through a hidden frame, so the app page itself is not printed. */
export function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  frame.contentWindow.addEventListener('afterprint', cleanup);
  // Give the frame a moment to lay out before opening the print dialog.
  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }, 250);
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Every sale in the range, one row each, oldest first. */
export function buildSalesCsv(sales = []) {
  const header = ['Receipt', 'Date', 'Time', 'Cashier', 'Payment', 'Items', 'Total'];
  const rows = [...sales]
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map((s) => {
      const d = new Date(s.createdAt);
      return [
        receiptNoOf(s),
        toInputDate(d),
        d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        cashierName(s),
        PAY_LABELS[payKey(s.paymentMethod)],
        qtyText(itemCount(s)),
        Number(s.total || 0).toFixed(2),
      ];
    });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
