import { currencySymbol } from './settings';
import { RECEIPT_COLUMNS } from './receipt';

// Day-end and period sales reports: date ranges, totals, and the slip printed
// on the terminal's 32-column thermal printer.

const WIDTH = RECEIPT_COLUMNS;
const DAY_MS = 24 * 60 * 60 * 1000;

export const PERIODS = ['Today', 'Yesterday', 'This week', 'This month', 'Pick dates'];

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/**
 * The period as local midnights: sales at or after `from` and before `to`.
 * Weeks start on Monday. `custom` is { from, to } (days, inclusive) for "Pick dates".
 */
export function periodRange(period, custom, now = new Date()) {
  const today = startOfDay(now);
  switch (period) {
    case 'Yesterday':
      return { from: addDays(today, -1), to: today };
    case 'This week':
      return { from: addDays(today, -((today.getDay() + 6) % 7)), to: addDays(today, 1) };
    case 'This month':
      return { from: new Date(today.getFullYear(), today.getMonth(), 1), to: addDays(today, 1) };
    case 'Pick dates':
      return { from: startOfDay(custom.from), to: addDays(startOfDay(custom.to), 1) };
    default:
      return { from: today, to: addDays(today, 1) };
  }
}

export function rangeDays({ from, to }) {
  return Math.max(1, Math.round((to - from) / DAY_MS));
}

export function fmtDay(d) {
  return new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtTime(d) {
  return new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function fmtDateTime(d) {
  return new Date(d).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** "Fri, 18 Dec 2026", or "01 Dec 2026 – 18 Dec 2026" for several days. */
export function rangeLabel(range) {
  const last = addDays(range.to, -1);
  if (rangeDays(range) === 1) return fmtDay(range.from);
  const short = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${short(range.from)} – ${short(last)}`;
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

function cashierOf(sale) {
  const c = sale.cashierId;
  if (c && typeof c === 'object') return { id: String(c._id || c.name || ''), name: c.name || c.email || 'Unknown' };
  return { id: String(c || ''), name: 'Unknown' };
}

/** Totals for a list of sales from the server. */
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

    const c = cashierOf(s);
    const cs = cashiers.get(c.id) || { name: c.name, count: 0, total: 0 };
    cs.count += 1;
    cs.total += amount;
    cashiers.set(c.id, cs);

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
    byPay,
    countByPay,
    products: [...products.values()].sort((a, b) => b.amount - a.amount),
    cashiers: [...cashiers.values()].sort((a, b) => b.total - a.total),
  };
}

/** Sales saved on this terminal but not on the server, that fall in the range. */
export function unsentInRange(unsent = { pending: [], refused: [] }, range) {
  const pick = (list) => {
    const inRange = list.filter((s) => {
      const t = new Date(s.soldAt).getTime();
      return t >= range.from.getTime() && t < range.to.getTime();
    });
    return { count: inRange.length, total: inRange.reduce((a, s) => a + Number(s.total || 0), 0) };
  };
  return { pending: pick(unsent.pending || []), refused: pick(unsent.refused || []) };
}

// --- Printed slip -----------------------------------------------------------

function center(s) {
  const t = String(s ?? '').slice(0, WIDTH);
  return ' '.repeat(Math.max(0, Math.floor((WIDTH - t.length) / 2))) + t;
}

function split(left, right) {
  const r = String(right ?? '');
  const l = String(left ?? '').slice(0, Math.max(0, WIDTH - r.length - 1));
  return l + ' '.repeat(Math.max(1, WIDTH - l.length - r.length)) + r;
}

function wrap(text) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    if (!word) continue;
    if (line && (line + ' ' + word).length > WIDTH) {
      out.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push(line);
  return out;
}

function qtyText(q) {
  return Number.isInteger(q) ? String(q) : q.toFixed(2);
}

/**
 * The report as 32-column lines for the built-in printer.
 * - cashierName: set for a cashier's own report ("MY ..."), so it says whose sales they are.
 * - listSales: print every sale, grouped by payment type (what the drawer and card slips are checked against).
 */
export function buildReportTextLines({
  store = {},
  range,
  sales = [],
  summary = summarizeSales(sales),
  printedBy,
  cashierName,
  listSales = true,
  unsent,
  now = new Date(),
}) {
  const sym = currencySymbol(store.currency);
  const m = (n) => `${sym}${Number(n || 0).toFixed(2)}`;
  const divider = '-'.repeat(WIDTH);
  const oneDay = rangeDays(range) === 1;

  const lines = [center((store.companyName || 'SALES REPORT').toUpperCase())];
  lines.push(center(`${cashierName ? 'MY ' : ''}${oneDay ? 'DAY-END REPORT' : 'SALES REPORT'}`));
  lines.push(divider);
  if (oneDay) {
    lines.push(split('Date', fmtDay(range.from)));
  } else {
    lines.push(split('From', fmtDay(range.from)));
    lines.push(split('To', fmtDay(addDays(range.to, -1))));
  }
  if (cashierName) lines.push(split('Cashier', cashierName));
  lines.push(split('Printed', fmtDateTime(now)));
  if (printedBy) lines.push(split('By', printedBy));
  lines.push(divider);

  lines.push(split('Sales', String(summary.count)));
  lines.push(split('Items sold', qtyText(summary.itemsSold)));
  for (const k of [...PAY_KEYS, 'other']) {
    if (k === 'other' && !summary.countByPay.other) continue;
    lines.push(split(`${PAY_LABELS[k]} (${summary.countByPay[k]})`, m(summary.byPay[k])));
  }
  lines.push(split('TOTAL', m(summary.total)));
  lines.push(divider);

  if (!cashierName && summary.cashiers.length) {
    lines.push('BY CASHIER');
    for (const c of summary.cashiers) lines.push(split(`${c.name} (${c.count})`, m(c.total)));
    lines.push(divider);
  }

  if (summary.products.length) {
    lines.push('ITEMS SOLD');
    for (const p of summary.products) {
      const right = `${qtyText(p.qty).padStart(4)} ${m(p.amount).padStart(9)}`;
      if (p.name.length <= WIDTH - right.length - 1) {
        lines.push(split(p.name, right));
      } else {
        lines.push(p.name.slice(0, WIDTH));
        lines.push(split('', right));
      }
    }
    lines.push(divider);
  }

  if (listSales && sales.length) {
    const ordered = [...sales].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    for (const k of [...PAY_KEYS, 'other']) {
      const group = ordered.filter((s) => payKey(s.paymentMethod) === k);
      if (!group.length) continue;
      lines.push(split(`${PAY_LABELS[k].toUpperCase()} SALES (${group.length})`, m(summary.byPay[k])));
      let day = '';
      for (const s of group) {
        if (!oneDay) {
          const d = fmtDay(s.createdAt);
          if (d !== day) {
            day = d;
            lines.push(`  ${d}`);
          }
        }
        lines.push(split(`${fmtTime(s.createdAt)} ${receiptNoOf(s)}`, m(s.total)));
      }
    }
    lines.push(divider);
  }

  const warn = [];
  if (unsent?.pending?.count) {
    const n = unsent.pending.count;
    warn.push(
      `NOT INCLUDED: ${n} sale${n === 1 ? '' : 's'} (${m(unsent.pending.total)}) on this terminal still waiting to upload. Connect to the internet and print again.`,
    );
  }
  if (unsent?.refused?.count) {
    const n = unsent.refused.count;
    warn.push(
      `NOT INCLUDED: ${n} sale${n === 1 ? '' : 's'} (${m(unsent.refused.total)}) refused by the server, kept on this terminal.`,
    );
  }
  if (warn.length) {
    for (const w of warn) lines.push(...wrap(w));
    lines.push(divider);
  }

  lines.push(center('End of report'));
  return lines;
}

/** The same slip as a page, for phones without a built-in printer (PDF share sheet). */
export function reportLinesToHtml(lines = []) {
  const esc = (s) =>
    String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><html><head><meta charset="utf-8" />
<style>body{display:flex;justify-content:center;padding:18px 0;background:#fff;color:#111}
pre{font-family:'Courier New',Courier,monospace;font-size:12px;line-height:1.35;margin:0}</style>
</head><body><pre>${lines.map(esc).join('\n')}</pre></body></html>`;
}
