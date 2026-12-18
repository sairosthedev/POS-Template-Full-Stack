import React from 'react';
import { View, Text, Pressable, ScrollView, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useDispatch, useSelector } from 'react-redux';

import { clearCart, removeFromCart, setPaymentMethod, setQuantity } from '../../state/cartSlice';
import { deductLocalStock, enqueueSync } from '../../services/db';
import { refreshSyncCounts, syncNow } from '../../state/syncSlice';
import { loadLocalProducts } from '../../state/productsSlice';
import { Card } from '../../ui/Card';
import { PrimaryButton } from '../../ui/PrimaryButton';
import { theme } from '../../ui/theme';
import { HeaderBar } from '../../ui/HeaderBar';
import { Keypad } from '../../ui/Keypad';
import { api } from '../../services/api';
import { getStoreSettings } from '../../services/settings';
import { buildReceiptHtml, buildReceiptTextLines } from '../../services/receipt';

export default function CartScreen({ navigation }) {
  const dispatch = useDispatch();
  const insets = useSafeAreaInsets();
  const items = useSelector((s) => s.cart.items);
  const total = useSelector((s) => s.cart.total);
  const paymentMethod = useSelector((s) => s.cart.paymentMethod);
  const cashierName = useSelector((s) => s.auth.user?.name || '');

  const [amountReceived, setAmountReceived] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const receivedNumber = React.useMemo(() => {
    const n = Number(String(amountReceived).replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }, [amountReceived]);

  const change = React.useMemo(() => {
    if (paymentMethod !== 'cash') return 0;
    return Math.max(0, receivedNumber - Number(total || 0));
  }, [paymentMethod, receivedNumber, total]);

  React.useEffect(() => {
    // For non-cash methods, default "amount received" to total (editable)
    if (paymentMethod !== 'cash' && String(amountReceived).trim() === '') {
      setAmountReceived(String(Number(total || 0).toFixed(2)));
    }
  }, [paymentMethod, total, amountReceived]);

  const completeSale = async () => {
    setSubmitting(true);
    const saleId =
      global.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const createdAt = new Date().toISOString();
    const paid = receivedNumber;
    const changeDue = paymentMethod === 'cash' ? change : 0;
    const payload = {
      // Lets the backend deduplicate if this sale is posted again by the
      // offline sync queue after a network failure.
      clientSaleId: saleId,
      // When the sale happened, so a sale uploaded later keeps its real date.
      soldAt: createdAt,
      items: items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        price: i.price,
      })),
      paymentMethod,
      amountReceived: paid,
      change: changeDue,
    };

    let serverSale = null;
    let queued = false;
    try {
      // Short timeout: with no connection the cashier shouldn't wait. A sale
      // that did reach the server is deduplicated by clientSaleId on resend.
      const res = await api.post('/api/sales', payload, { timeout: 8000 });
      serverSale = res?.data?.data || res?.data;
    } catch (err) {
      const status = err?.response?.status;
      const msg = err?.response?.data?.message || err?.message || 'Sale failed';
      // 401 = sign-in expired: keep the sale on the terminal like an offline one.
      if (status >= 400 && status < 500 && status !== 401) {
        alert(msg);
        setSubmitting(false);
        return;
      }
      try {
        await enqueueSync('sale:create', payload);
        queued = true;
      } catch (e) {
        alert(`Could not save the sale on this terminal: ${e?.message || e}`);
        setSubmitting(false);
        return;
      }
    } finally {
      setSubmitting(false);
    }

    deductLocalStock(payload.items)
      .then(() => dispatch(loadLocalProducts()))
      .catch(() => {});
    if (queued) dispatch(refreshSyncCounts());

    const receiptId = serverSale?.receiptNo || serverSale?._id || saleId;
    // Store name/address/etc come from Back Office settings (cached for offline).
    const store = await getStoreSettings();
    const receiptData = {
      store,
      receiptNo: receiptId,
      createdAt: serverSale?.createdAt || createdAt,
      cashierName,
      paymentMethod,
      items,
      total,
      paid,
      change: changeDue,
    };
    const html = buildReceiptHtml(receiptData);
    const textLines = buildReceiptTextLines(receiptData);
    dispatch(clearCart());
    // Fire-and-forget sync (don't block UI)
    dispatch(syncNow());
    // Replace Cart with Receipt so it stays visible
    navigation.replace('Receipt', {
      sale: serverSale || {
        _id: receiptId,
        items,
        total,
        paymentMethod,
        createdAt,
        amountReceived: paid,
        change: changeDue,
        status: 'Completed',
        receiptNo: receiptId,
      },
      html,
      textLines,
      store,
      autoPrint: true,
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <StatusBar barStyle="light-content" />
      <HeaderBar onBack={() => navigation.goBack()} rightIcon="cart-outline" />

      {/* Tender entry comes first so the keypad is reachable without scrolling on
          small POS screens (e.g. 360x640dp); the items follow for review. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: theme.space.md }}>
        <Text style={{ ...theme.text.body, color: theme.colors.muted, marginBottom: 8 }}>
          Payment method
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
          {[
            { label: 'Cash', value: 'cash' },
            { label: 'Card', value: 'card' },
            { label: 'Online', value: 'online' },
          ].map((p) => {
            const active = paymentMethod === p.value;
            return (
              <Pressable
                key={p.value}
                onPress={() => dispatch(setPaymentMethod(p.value))}
                style={({ pressed }) => ({
                  flex: 1,
                  borderRadius: theme.radius.md,
                  paddingVertical: 8,
                  alignItems: 'center',
                  backgroundColor: active ? 'rgba(141, 198, 63, 0.16)' : theme.colors.surface,
                  borderWidth: 1,
                  borderColor: active ? 'rgba(141, 198, 63, 0.55)' : theme.colors.border,
                  opacity: pressed ? 0.9 : 1,
                })}>
                <Text style={{ color: active ? theme.colors.accent : theme.colors.text, fontFamily: theme.fonts.extrabold }}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginBottom: 10 }}>
          <Text style={{ ...theme.text.body, color: theme.colors.muted, marginBottom: 8 }}>
            Amount received
          </Text>
          <View
            style={{
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
              paddingVertical: 8,
              paddingHorizontal: 14,
              flexDirection: 'row',
              alignItems: 'center',
            }}>
            <Text style={{ flex: 1, color: theme.colors.text, fontFamily: theme.fonts.extrabold, fontSize: 22 }}>
              ${amountReceived || '0'}
            </Text>
            {amountReceived ? (
              <Pressable
                onPress={() => setAmountReceived('')}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear amount">
                <Ionicons name="close-circle" size={22} color={theme.colors.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
        <Keypad value={amountReceived} onChange={setAmountReceived} keyHeight={48} decimal />

        <Text style={{ ...theme.text.body, color: theme.colors.muted, marginTop: 20, marginBottom: 8 }}>
          Items ({items.length})
        </Text>
        {items.length === 0 ? (
          <Card>
            <Text style={{ ...theme.text.body, color: theme.colors.muted }}>
              Cart is empty. Add items from Sell.
            </Text>
          </Card>
        ) : (
          items.map((item, index) => (
            <View key={String(item.productId)} style={{ marginTop: index === 0 ? 0 : 8 }}>
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...theme.text.h1, color: theme.colors.text }}>{item.name}</Text>
                    <Text style={{ ...theme.text.body, color: theme.colors.muted, marginTop: 4 }}>
                      {item.quantity} × ${Number(item.price).toFixed(2)}
                    </Text>
                  </View>
                  <Text style={{ ...theme.text.h1, color: theme.colors.text }}>
                    ${Number(item.price * item.quantity).toFixed(2)}
                  </Text>
                </View>

                <View style={{ height: 12 }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radius.md,
                      overflow: 'hidden',
                      backgroundColor: theme.colors.surface,
                    }}>
                    <Pressable
                      onPress={() => {
                        const next = Number(item.quantity) - 1;
                        if (next <= 0) dispatch(removeFromCart(item.productId));
                        else dispatch(setQuantity({ productId: item.productId, quantity: next }));
                      }}
                      style={({ pressed }) => ({
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        opacity: pressed ? 0.85 : 1,
                      })}>
                      <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.extrabold, fontSize: 16 }}>−</Text>
                    </Pressable>
                    <View style={{ width: 1, height: '100%', backgroundColor: theme.colors.border }} />
                    <View style={{ paddingVertical: 8, paddingHorizontal: 12, minWidth: 42, alignItems: 'center' }}>
                      <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.extrabold }}>{item.quantity}</Text>
                    </View>
                    <View style={{ width: 1, height: '100%', backgroundColor: theme.colors.border }} />
                    <Pressable
                      onPress={() =>
                        dispatch(setQuantity({ productId: item.productId, quantity: Number(item.quantity) + 1 }))
                      }
                      style={({ pressed }) => ({
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        opacity: pressed ? 0.85 : 1,
                      })}>
                      <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.extrabold, fontSize: 16 }}>+</Text>
                    </Pressable>
                  </View>

                  <View style={{ flex: 1 }} />

                  <Pressable
                    onPress={() => dispatch(removeFromCart(item.productId))}
                    style={({ pressed }) => ({
                      paddingVertical: 8,
                      paddingHorizontal: 12,
                      borderRadius: theme.radius.md,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: 'rgba(255, 77, 79, 0.08)',
                      opacity: pressed ? 0.9 : 1,
                    })}>
                    <Text style={{ color: theme.colors.danger, fontFamily: theme.fonts.extrabold }}>Remove</Text>
                  </Pressable>
                </View>
              </Card>
            </View>
          ))
        )}

        <View style={{ height: 16 }} />
        <PrimaryButton
          title="Back to Sell"
          onPress={() => navigation.navigate('Main', { screen: 'Sell' })}
          disabled={items.length === 0}
        />
        <View style={{ height: 12 }} />
        <Pressable onPress={() => dispatch(clearCart())}>
          <Text style={{ color: theme.colors.danger, textAlign: 'center', fontSize: 13 }}>
            Clear cart
          </Text>
        </Pressable>
      </ScrollView>

      {/* Pinned footer: the charge button is always on screen, lifted above the
          Android navigation bar (the app draws edge-to-edge). */}
      <View
        style={{
          paddingHorizontal: theme.space.md,
          paddingTop: 10,
          paddingBottom: insets.bottom + 12,
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
          backgroundColor: theme.colors.bg,
        }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
          <Text style={{ ...theme.text.body, color: theme.colors.muted }}>
            Total{'  '}
            <Text style={{ ...theme.text.h1, color: theme.colors.accent }}>${Number(total).toFixed(2)}</Text>
          </Text>
          <Text style={{ ...theme.text.body, color: theme.colors.muted }}>
            Change{'  '}
            <Text style={{ ...theme.text.h1, color: theme.colors.text }}>
              ${paymentMethod === 'cash' ? Number(change).toFixed(2) : '0.00'}
            </Text>
          </Text>
        </View>
        <PrimaryButton
          title={submitting ? 'Processing…' : 'Complete sale'}
          tone="accent"
          loading={submitting}
          disabled={
            submitting ||
            items.length === 0 ||
            receivedNumber <= 0 ||
            (paymentMethod === 'cash' && receivedNumber < Number(total || 0))
          }
          onPress={completeSale}
        />
      </View>
    </View>
  );
}
