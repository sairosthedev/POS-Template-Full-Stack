import React from 'react';
import { View, Text, FlatList, Pressable, Switch, Alert } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { api } from '../../services/api';
import { getUnsentSales } from '../../services/db';
import { printReceipt } from '../../services/printer';
import { currencySymbol, getStoreSettings } from '../../services/settings';
import {
  PERIODS,
  PAY_LABELS,
  addDays,
  buildReportTextLines,
  payKey,
  periodRange,
  rangeDays,
  rangeLabel,
  receiptNoOf,
  reportLinesToHtml,
  startOfDay,
  summarizeSales,
  unsentInRange,
} from '../../services/salesReport';
import { syncNow } from '../../state/syncSlice';
import { theme } from '../../ui/theme';
import { HeaderBar } from '../../ui/HeaderBar';
import { Screen } from '../../ui/Screen';
import { Card } from '../../ui/Card';
import { ChipTabs } from '../../ui/ChipTabs';
import { PrimaryButton } from '../../ui/PrimaryButton';

function Line({ label, value, strong }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
      <Text style={{ color: theme.colors.muted, flexShrink: 1, marginRight: 10 }} numberOfLines={1}>
        {label}
      </Text>
      <Text style={{ color: theme.colors.text, fontFamily: strong ? theme.fonts.extrabold : theme.fonts.bold }}>
        {value}
      </Text>
    </View>
  );
}

function StepButton({ icon, onPress, disabled }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.3 : pressed ? 0.7 : 1,
      })}>
      <Ionicons name={icon} size={18} color={theme.colors.text} />
    </Pressable>
  );
}

// One day, moved by a day (‹ ›) or a month (« »). Never past today.
function DayPicker({ label, value, onChange, max }) {
  const step = (d) => onChange(d > max ? max : d);
  const month = (n) => {
    const d = new Date(value);
    d.setMonth(d.getMonth() + n);
    return startOfDay(d);
  };
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={{ color: theme.colors.muted, marginBottom: 6 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <StepButton icon="play-back-outline" onPress={() => step(month(-1))} />
        <StepButton icon="chevron-back" onPress={() => step(addDays(value, -1))} />
        {/* No weekday here: with four buttons the row is too narrow on small terminals. */}
        <Text
          style={{ flex: 1, textAlign: 'center', color: theme.colors.text, fontFamily: theme.fonts.bold }}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}>
          {new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
        </Text>
        <StepButton icon="chevron-forward" disabled={value >= max} onPress={() => step(addDays(value, 1))} />
        <StepButton icon="play-forward-outline" disabled={value >= max} onPress={() => step(month(1))} />
      </View>
    </View>
  );
}

export default function ReportsScreen() {
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);
  const isCashier = String(user?.role || '').toLowerCase() === 'cashier';

  const [period, setPeriod] = React.useState('Today');
  const [custom, setCustom] = React.useState(() => ({ from: startOfDay(new Date()), to: startOfDay(new Date()) }));
  // Bumped on refresh and whenever the tab is opened: reloads, and lets "Today"
  // follow the clock past midnight.
  const [tick, setTick] = React.useState(0);
  const range = React.useMemo(
    () => periodRange(period, custom),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, custom, tick],
  );
  const rangeKey = `${range.from.getTime()}-${range.to.getTime()}`;

  const [sales, setSales] = React.useState([]);
  const [loadedKey, setLoadedKey] = React.useState(null);
  const [unsent, setUnsent] = React.useState(null);
  const [status, setStatus] = React.useState('idle');
  const [error, setError] = React.useState(null);
  const [store, setStore] = React.useState({});
  const [printing, setPrinting] = React.useState(false);
  // A day's slip lists every sale; longer periods print totals only, unless asked.
  const [listSales, setListSales] = React.useState(true);
  const request = React.useRef(0);

  React.useEffect(() => {
    setListSales(rangeDays(range) === 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey]);

  React.useEffect(() => {
    getStoreSettings().then(setStore).catch(() => {});
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      setTick((t) => t + 1);
    }, []),
  );

  const load = React.useCallback(async () => {
    const id = ++request.current;
    setStatus('loading');
    setError(null);
    // Upload sales still waiting on this terminal first, so they are in the report.
    try {
      await dispatch(syncNow());
    } catch {
      // offline: the report says what it leaves out
    }
    try {
      const params = { from: range.from.toISOString(), to: range.to.toISOString() };
      const res = await api.get(isCashier ? '/api/sales/my' : '/api/sales', { params, timeout: 20000 });
      if (id !== request.current) return;
      const data = Array.isArray(res.data) ? res.data : res.data?.data || [];
      setSales(data);
      setLoadedKey(rangeKey);
      setStatus('succeeded');
    } catch (e) {
      if (id !== request.current) return;
      // Never leave another period's sales on screen, or they could be printed.
      setSales([]);
      setLoadedKey(null);
      setStatus('failed');
      setError(
        e?.response
          ? e.response.data?.message || `The server answered ${e.response.status}.`
          : 'Cannot reach the server. Connect to the internet to see the report.',
      );
    }
    try {
      const u = await getUnsentSales();
      if (id === request.current) setUnsent(u);
    } catch {
      // no local queue: nothing to warn about
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, isCashier, rangeKey]);

  // The tab gains focus when it first mounts, so tick is 1 before the first load.
  React.useEffect(() => {
    if (tick > 0) load();
  }, [load, tick]);

  const ready = status === 'succeeded' && loadedKey === rangeKey;
  const summary = React.useMemo(() => summarizeSales(ready ? sales : []), [ready, sales]);
  const unsentHere = React.useMemo(() => unsentInRange(unsent || undefined, range), [unsent, range]);
  const sym = currencySymbol(store.currency);
  const money = (n) => `${sym}${Number(n || 0).toFixed(2)}`;
  const oneDay = rangeDays(range) === 1;
  const today = startOfDay(new Date());

  const setFrom = (d) => setCustom((c) => ({ from: d, to: d > c.to ? d : c.to }));
  const setTo = (d) => setCustom((c) => ({ from: d < c.from ? d : c.from, to: d }));

  const onPrint = async () => {
    setPrinting(true);
    try {
      const s = await getStoreSettings();
      const lines = buildReportTextLines({
        store: s,
        range,
        sales,
        summary,
        printedBy: user?.name,
        cashierName: isCashier ? user?.name || 'Me' : undefined,
        listSales,
        unsent: unsentHere,
      });
      await printReceipt({ textLines: lines, html: reportLinesToHtml(lines) });
    } catch (e) {
      Alert.alert('Could not print', e?.message || 'The printer reported an error.');
    } finally {
      setPrinting(false);
    }
  };

  const warnings = [];
  if (unsentHere.pending.count) {
    const n = unsentHere.pending.count;
    warnings.push(
      `${n} sale${n === 1 ? '' : 's'} (${money(unsentHere.pending.total)}) on this terminal ${n === 1 ? 'is' : 'are'} still waiting to upload and ${n === 1 ? 'is' : 'are'} not in this report yet.`,
    );
  }
  if (unsentHere.refused.count) {
    const n = unsentHere.refused.count;
    warnings.push(
      `${n} sale${n === 1 ? '' : 's'} (${money(unsentHere.refused.total)}) ${n === 1 ? 'was' : 'were'} refused by the server and ${n === 1 ? 'is' : 'are'} not in this report.`,
    );
  }

  const header = (
    <View>
      <Text style={{ ...theme.text.title, color: theme.colors.text }}>{isCashier ? 'My sales' : 'Reports'}</Text>
      {isCashier ? (
        <Text style={{ color: theme.colors.muted, marginTop: 4 }}>Only the sales you made.</Text>
      ) : null}

      <ChipTabs items={PERIODS} value={period} onChange={setPeriod} />

      {period === 'Pick dates' ? (
        <Card style={{ marginTop: 10 }}>
          <DayPicker label="From" value={custom.from} onChange={setFrom} max={today} />
          <DayPicker label="To" value={custom.to} onChange={setTo} max={today} />
        </Card>
      ) : null}

      <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.bold, marginTop: 12, marginBottom: 10 }}>
        {rangeLabel(range)}
      </Text>

      {error ? <Text style={{ color: theme.colors.danger, marginBottom: 10 }}>{String(error)}</Text> : null}

      {warnings.length ? (
        <Card style={{ marginBottom: 10, borderColor: 'rgba(245, 184, 65, 0.45)' }}>
          {warnings.map((w) => (
            <Text key={w} style={{ color: theme.colors.warning, marginTop: 2 }}>
              {w}
            </Text>
          ))}
        </Card>
      ) : null}

      <Card style={{ marginBottom: 10 }}>
        <Text style={{ color: theme.colors.muted, marginBottom: 6 }}>Total sales</Text>
        <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.extrabold, fontSize: 22 }}>
          {ready ? money(summary.total) : '—'}
        </Text>
        <Text style={{ color: theme.colors.muted, marginTop: 4 }}>
          {ready
            ? `${summary.count} sale(s) · ${Number(summary.itemsSold.toFixed(2))} item(s)`
            : status === 'loading'
              ? 'Loading…'
              : ' '}
        </Text>
        <View style={{ height: 6 }} />
        {['cash', 'card', 'online', 'other']
          .filter((k) => k !== 'other' || summary.countByPay.other)
          .map((k) => (
            <Line key={k} label={`${PAY_LABELS[k]} (${summary.countByPay[k]})`} value={money(summary.byPay[k])} />
          ))}
        {!isCashier && summary.cashiers.length ? (
          <>
            <Text style={{ color: theme.colors.muted, marginTop: 14 }}>By cashier</Text>
            {summary.cashiers.map((c) => (
              <Line key={c.name} label={`${c.name} (${c.count})`} value={money(c.total)} />
            ))}
          </>
        ) : null}
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.bold }}>List every sale on the slip</Text>
            <Text style={{ color: theme.colors.muted, marginTop: 2, fontSize: 12 }}>
              Off prints totals and items sold only.
            </Text>
          </View>
          <Switch
            value={listSales}
            onValueChange={setListSales}
            trackColor={{ true: theme.colors.primary, false: 'rgba(240, 247, 238, 0.2)' }}
            thumbColor={listSales ? theme.colors.accent : '#ccc'}
          />
        </View>
        <PrimaryButton
          title={printing ? 'Printing…' : oneDay ? 'Print day-end report' : 'Print report'}
          tone="accent"
          loading={printing}
          disabled={!ready}
          onPress={onPrint}
        />
      </Card>

      <Text style={{ color: theme.colors.muted, marginBottom: 8 }}>
        {ready ? `Sales (${sales.length})` : 'Sales'}
      </Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <HeaderBar rightIcon="refresh" onRightPress={() => setTick((t) => t + 1)} />
      <Screen>
        {/* One list for the whole page, so the summary scrolls away with the sales
            instead of pinning a small list window on short screens. */}
        <FlatList
          data={ready ? sales : []}
          keyExtractor={(s, idx) => String(s._id || idx)}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          ListHeaderComponent={header}
          renderItem={({ item }) => {
            const when = new Date(item.createdAt);
            const time = when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
            const date = oneDay ? time : `${when.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}, ${time}`;
            return (
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.extrabold }}>
                      {PAY_LABELS[payKey(item.paymentMethod)].toUpperCase()} · {date}
                    </Text>
                    <Text style={{ color: theme.colors.muted, marginTop: 4 }} numberOfLines={1}>
                      {receiptNoOf(item)}
                      {!isCashier && item.cashierId?.name ? ` · ${item.cashierId.name}` : ''}
                    </Text>
                  </View>
                  <Text style={{ color: theme.colors.accent, fontFamily: theme.fonts.extrabold }}>{money(item.total)}</Text>
                </View>
              </Card>
            );
          }}
          ListEmptyComponent={
            <Card>
              <Text style={{ color: theme.colors.muted }}>
                {status === 'loading' ? 'Loading…' : ready ? 'No sales in this period.' : 'No report loaded.'}
              </Text>
            </Card>
          }
          ListFooterComponent={
            <Pressable
              onPress={() => setTick((t) => t + 1)}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, paddingVertical: 14 })}>
              <Text style={{ color: theme.colors.muted, textAlign: 'center' }}>
                {status === 'loading' ? 'Refreshing…' : 'Refresh'}
              </Text>
            </Pressable>
          }
        />
      </Screen>
    </View>
  );
}
