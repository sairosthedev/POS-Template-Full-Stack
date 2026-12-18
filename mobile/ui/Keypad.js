import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { theme } from './theme';

function Key({ label, icon, onPress, onLongPress, tone = 'default', height = 64 }) {
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      onLongPress={
        onLongPress
          ? () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onLongPress();
            }
          : undefined
      }
      style={({ pressed }) => ({
        flex: 1,
        height,
        borderRadius: theme.radius.lg,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed
          ? 'rgba(240, 247, 238, 0.14)'
          : tone === 'ghost'
            ? 'transparent'
            : theme.colors.surface,
      })}>
      {icon ? (
        <Ionicons
          name={icon}
          size={22}
          color={tone === 'danger' ? theme.colors.danger : theme.colors.muted}
        />
      ) : (
        <Text style={{ color: theme.colors.text, fontFamily: theme.fonts.bold, fontSize: 24 }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/**
 * Numeric keypad. With `decimal`, the bottom-left key types a decimal point
 * (money entry, up to 2 decimal places) instead of clearing; long-press the
 * backspace key to clear in either mode.
 */
export function Keypad({ value, onChange, keyHeight = 64, decimal = false }) {
  const v = String(value ?? '');

  const push = (ch) => {
    if (decimal) {
      const dot = v.indexOf('.');
      if (ch === '.') {
        if (dot === -1) onChange(v === '' ? '0.' : `${v}.`);
        return;
      }
      if (dot !== -1 && v.length - dot > 2) return; // already has cents
      if (v === '0') {
        onChange(ch); // no leading zeros like "05"
        return;
      }
    }
    onChange(v + ch);
  };
  const back = () => onChange(v.slice(0, -1));
  const clear = () => onChange('');

  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <View style={{ gap: 10 }}>
      {rows.map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row', gap: 10 }}>
          {row.map((d) => (
            <Key key={d} label={d} height={keyHeight} onPress={() => push(d)} />
          ))}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {decimal ? (
          <Key label="." height={keyHeight} onPress={() => push('.')} />
        ) : (
          <Key icon="close-outline" tone="ghost" height={keyHeight} onPress={clear} />
        )}
        <Key label="0" height={keyHeight} onPress={() => push('0')} />
        <Key
          icon="backspace-outline"
          tone="ghost"
          height={keyHeight}
          onPress={back}
          onLongPress={clear}
        />
      </View>
    </View>
  );
}
