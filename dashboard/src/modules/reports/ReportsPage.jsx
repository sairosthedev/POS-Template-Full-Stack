import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Card } from '../../components/ui/Card';
import { TrendingUp, DollarSign, ShoppingCart, Package, Download, Printer, Receipt } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import {
  PRESETS,
  PAY_LABELS,
  buildReportHtml,
  buildSalesCsv,
  cashierName,
  currencySymbol,
  fmtDateTime,
  itemCount,
  payKey,
  presetDates,
  printHtml,
  rangeLabel,
  rangeTimes,
  receiptNoOf,
  summarizeSales,
  toInputDate,
} from './salesReport';

const API = ''; // baseURL is configured globally (services/axios.config.js)

const COLORS = ['#2E7D32', '#43A047', '#7AC143', '#A8D97C', '#D4EDBC'];

const StatBadge = ({ icon, label, value, sub }) => (
  <Card className="flex items-center gap-5 border-slate-100 shadow-xl shadow-slate-200/50 hover:border-primary/20 hover:scale-[1.02] transition-all duration-300">
    <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0 shadow-sm">
      {icon}
    </div>
    <div>
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{label}</p>
      <p className="text-2xl font-black text-text-main tracking-tight leading-none">{value}</p>
      {sub && <p className="text-[10px] text-slate-400 font-bold mt-1.5 uppercase tracking-tighter">{sub}</p>}
    </div>
  </Card>
);

const dateInputClass =
  'h-9 px-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-text-main focus:outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary';

const signedInName = () => {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}').name || '';
  } catch {
    return '';
  }
};

const Reports = () => {
  const initial = presetDates('today');
  const [preset, setPreset] = useState('today');
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [sales, setSales] = useState([]);
  const [loadedKey, setLoadedKey] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [store, setStore] = useState({});
  const [period, setPeriod] = useState('daily');
  const request = useRef(0);

  const rangeKey = `${fromDate}|${toDate}`;
  const validRange = Boolean(fromDate && toDate && fromDate <= toDate);

  useEffect(() => {
    axios
      .get(`${API}/settings`)
      .then((res) => setStore(res.data?.data || {}))
      .catch(() => {});
  }, []);

  const fetchData = async () => {
    if (!validRange) return;
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const { from, to } = rangeTimes(fromDate, toDate);
      const res = await axios.get(`${API}/sales`, { params: { from: from.toISOString(), to: to.toISOString() } });
      if (id !== request.current) return;
      setSales(res.data.data || []);
      setLoadedKey(rangeKey);
    } catch (err) {
      if (id !== request.current) return;
      // Never show (or print) another period's sales under this period's dates.
      setSales([]);
      setLoadedKey(null);
      setError(err?.response?.data?.message || 'Could not load sales. Check the connection and try again.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey]);

  const ready = validRange && loadedKey === rangeKey;
  const shown = useMemo(() => (ready ? sales : []), [ready, sales]);
  const summary = useMemo(() => summarizeSales(shown), [shown]);
  const sym = currencySymbol(store.currency);
  const money = (n) => `${sym}${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const oneDay = fromDate === toDate;

  const choosePreset = (id) => {
    const d = presetDates(id);
    setPreset(id);
    setFromDate(d.from);
    setToDate(d.to);
  };

  const onPrint = () => {
    printHtml(buildReportHtml({ store, fromDate, toDate, sales: shown, summary, printedBy: signedInName() }));
  };

  const onExportCsv = () => {
    // The BOM makes Excel read names with accents correctly.
    const blob = new Blob(['﻿', buildSalesCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = oneDay ? `sales-${fromDate}.csv` : `sales-${fromDate}-to-${toDate}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const chartData = useMemo(() => {
    const map = new Map();
    const ordered = [...shown].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    ordered.forEach((sale) => {
      const date = new Date(sale.createdAt);
      let key;
      if (period === 'daily') key = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      else if (period === 'monthly') key = date.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
      else {
        const monday = new Date(date);
        monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
        key = `Wk ${monday.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`;
      }
      map.set(key, (map.get(key) || 0) + Number(sale.total || 0));
    });
    return [...map].map(([name, total]) => ({ name, total: +total.toFixed(2) }));
  }, [shown, period]);

  const pieData = summary.payKeys
    .filter((k) => summary.byPay[k] > 0)
    .map((k) => ({ name: PAY_LABELS[k], value: +summary.byPay[k].toFixed(2) }));

  return (
    <div className="w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-black text-text-main tracking-tight leading-none">Financial Intelligence</h1>
          <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mt-1.5">Comprehensive analysis of business performance</p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onExportCsv} disabled={!ready}>
            <Download size={16} /> Export CSV
          </Button>
          <Button size="sm" className="gap-1.5" onClick={onPrint} disabled={!ready}>
            <Printer size={16} /> {oneDay ? 'Print day-end report' : 'Print report'}
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-xl shadow-slate-200/40 px-5 py-4 mb-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="bg-slate-50 p-1 rounded-xl border border-slate-200 flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => choosePreset(p.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${preset === p.id ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-slate-500 hover:text-text-main hover:bg-white'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest" htmlFor="report-from">From</label>
          <input
            id="report-from"
            type="date"
            className={dateInputClass}
            value={fromDate}
            max={toInputDate(new Date())}
            onChange={(e) => {
              setPreset('custom');
              setFromDate(e.target.value);
              if (e.target.value && e.target.value > toDate) setToDate(e.target.value);
            }}
          />
          <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest ml-2" htmlFor="report-to">To</label>
          <input
            id="report-to"
            type="date"
            className={dateInputClass}
            value={toDate}
            max={toInputDate(new Date())}
            onChange={(e) => {
              setPreset('custom');
              setToDate(e.target.value);
              if (e.target.value && e.target.value < fromDate) setFromDate(e.target.value);
            }}
          />
        </div>
        <div className="ml-auto text-sm whitespace-nowrap" data-testid="range-status">
          {validRange ? (
            <>
              <span className="font-bold text-text-main">{rangeLabel(fromDate, toDate)}</span>
              <span className="text-slate-400 font-semibold"> · {loading ? 'Loading…' : ready ? `${summary.count} sale(s)` : ''}</span>
            </>
          ) : (
            <span className="text-danger font-semibold">Choose both dates.</span>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-6 px-5 py-3 rounded-xl bg-red-50 border border-red-100 text-sm font-semibold text-danger">{error}</div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 mb-8">
        <StatBadge icon={<DollarSign size={24} className="text-primary" />} label="Gross Turnover" value={money(summary.total)} sub={oneDay ? 'This day' : 'This period'} />
        <StatBadge icon={<TrendingUp size={24} className="text-success" />} label="Average Sale" value={money(summary.average)} sub="Per transaction" />
        <StatBadge icon={<ShoppingCart size={24} className="text-emerald-500" />} label="Total Activity" value={summary.count} sub="Closed transactions" />
        <StatBadge icon={<Package size={24} className="text-warning" />} label="Volume Moved" value={Number(summary.itemsSold.toFixed(2))} sub="Items delivered" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-8">
        <Card className="lg:col-span-2 shadow-xl shadow-slate-200/40">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-base font-black text-text-main tracking-tight">Revenue Dynamics</h3>
            <div className="bg-slate-50 p-1 rounded-xl border border-slate-200 flex gap-1">
              {['daily', 'weekly', 'monthly'].map((p) => (
                <button key={p} onClick={() => setPeriod(p)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all ${period === p ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-slate-400 hover:text-text-main hover:bg-white'}`}>
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>
          {chartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-slate-300 gap-3 italic">
              <TrendingUp size={48} className="opacity-10" />
              <p>No sales in this period</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 700, fill: '#94a3b8' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 700, fill: '#94a3b8' }} dx={-10} />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{ border: 'none', borderRadius: '16px', boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1)', fontWeight: 800, fontSize: '12px' }}
                  formatter={(v) => [money(v), 'Revenue']}
                />
                <Bar dataKey="total" fill="#2E7D32" radius={[8, 8, 0, 0]} barSize={40} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>

        <Card className="shadow-xl shadow-slate-200/40">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-base font-black text-text-main tracking-tight">Payment Split</h3>
          </div>
          {pieData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-slate-300 gap-3 italic text-center">
              <DollarSign size={48} className="opacity-10" />
              <p>No payments in this period</p>
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={5} dataKey="value">
                    {pieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} stroke="none" />)}
                  </Pie>
                  <Tooltip
                    contentStyle={{ border: 'none', borderRadius: '16px', boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1)', fontWeight: 800, fontSize: '12px' }}
                    formatter={(v) => money(v)}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 space-y-2">
                {summary.payKeys.map((k) => (
                  <div key={k} className="flex justify-between text-sm">
                    <span className="font-semibold text-slate-500">{PAY_LABELS[k]} ({summary.countByPay[k]})</span>
                    <span className="font-black text-text-main">{money(summary.byPay[k])}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-8">
        <Card className="lg:col-span-2 shadow-xl shadow-slate-200/40" padding="p-0">
          <div className="px-6 py-5 border-b border-slate-50 flex items-center justify-between">
            <h3 className="text-base font-black text-text-main tracking-tight">Items Sold</h3>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{summary.products.length} product(s)</p>
          </div>
          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50/50 text-[10px] uppercase font-black tracking-widest text-slate-400 border-b border-slate-100 sticky top-0">
                <tr>
                  <th className="px-6 py-3">Product</th>
                  <th className="px-6 py-3 text-right">Qty</th>
                  <th className="px-6 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {summary.products.length === 0 && (
                  <tr><td colSpan={3} className="px-6 py-10 text-center text-slate-300 italic">No items sold in this period</td></tr>
                )}
                {summary.products.map((p) => (
                  <tr key={p.name} className="hover:bg-slate-50/50">
                    <td className="px-6 py-2.5 text-sm font-semibold text-text-main">{p.name}</td>
                    <td className="px-6 py-2.5 text-sm font-bold text-slate-500 text-right">{Number(p.qty.toFixed(2))}</td>
                    <td className="px-6 py-2.5 text-sm font-black text-text-main text-right">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="shadow-xl shadow-slate-200/40">
          <h3 className="text-base font-black text-text-main tracking-tight mb-5">By Cashier</h3>
          {summary.cashiers.length === 0 ? (
            <p className="text-slate-300 italic text-sm">No sales in this period</p>
          ) : (
            <div className="space-y-3">
              {summary.cashiers.map((c) => (
                <div key={c.name} className="flex justify-between items-center text-sm">
                  <span className="font-semibold text-slate-600">{c.name} <span className="text-slate-400">({c.count})</span></span>
                  <span className="font-black text-text-main">{money(c.total)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="bg-white rounded-[32px] shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden mb-8">
        <div className="px-8 py-6 border-b border-slate-50 flex items-center justify-between">
          <h3 className="text-base font-black text-text-main tracking-tight">Transaction Ledger</h3>
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{summary.count} sale(s) in this period</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50/50 text-[10px] uppercase font-black tracking-widest text-slate-400 border-b border-slate-100">
              <tr>
                <th className="px-8 py-4">Receipt</th>
                <th className="px-8 py-4">Timestamp</th>
                <th className="px-8 py-4">Cashier</th>
                <th className="px-8 py-4">Items</th>
                <th className="px-8 py-4">Tender Type</th>
                <th className="px-8 py-4 text-right">Settlement Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {shown.length === 0 && (
                <tr><td colSpan={6} className="px-8 py-20 text-center text-slate-300 italic font-medium">
                  {loading ? 'Loading…' : 'No sales in this period.'}
                </td></tr>
              )}
              {shown.map((sale) => (
                <tr key={sale._id} className="group hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-4 font-mono text-[11px] font-bold text-slate-400 group-hover:text-primary transition-colors">
                    <span className="inline-flex items-center gap-1.5"><Receipt size={12} />{receiptNoOf(sale)}</span>
                  </td>
                  <td className="px-8 py-4 text-sm font-medium text-slate-500 whitespace-nowrap">{fmtDateTime(sale.createdAt)}</td>
                  <td className="px-8 py-4 text-sm font-semibold text-slate-600">{cashierName(sale)}</td>
                  <td className="px-8 py-4 text-sm font-bold text-text-main">{Number(itemCount(sale).toFixed(2))}</td>
                  <td className="px-8 py-4">
                    <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-green-50 text-primary border border-green-100">
                      {PAY_LABELS[payKey(sale.paymentMethod)]}
                    </span>
                  </td>
                  <td className="px-8 py-4 font-black text-text-main text-right text-lg">{money(sale.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Reports;
