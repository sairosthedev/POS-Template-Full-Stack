import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useDispatch, useSelector } from 'react-redux';

import { logout } from '../state/authSlice';
import { theme } from './theme';

// One line on the Sell screen that says whether the terminal is working offline,
// how many sales are waiting to upload, and when the sign-in needs renewing.
export function SyncStatus({ navigation, offlineMessage }) {
  const dispatch = useDispatch();
  const sessionExpired = useSelector((s) => s.auth.sessionExpired);
  const pending = useSelector((s) => s.sync.pending);

  const waiting = pending > 0 ? `${pending} sale${pending === 1 ? '' : 's'} waiting to upload` : null;

  if (sessionExpired) {
    return (
      <Box icon="alert-circle-outline">
        <Text style={textStyle}>
          {pending > 0
            ? `Sign-in expired. ${pending} sale${pending === 1 ? ' is' : 's are'} saved on this terminal and will upload after you sign in again.`
            : 'Sign-in expired. You can keep selling; sales are saved on this terminal until you sign in again.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            dispatch(logout());
            navigation.reset({ index: 0, routes: [{ name: 'Auth' }] });
          }}
          style={({ pressed }) => ({
            marginTop: 6,
            alignSelf: 'flex-start',
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 999,
            backgroundColor: theme.colors.warning,
            opacity: pressed ? 0.8 : 1,
          })}>
          <Text style={{ color: '#1B1B1B', fontFamily: theme.fonts.bold, fontSize: 13 }}>Sign in</Text>
        </Pressable>
      </Box>
    );
  }

  const lines = [offlineMessage, waiting].filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <Box icon={offlineMessage ? 'cloud-offline-outline' : 'cloud-upload-outline'}>
      {lines.map((l) => (
        <Text key={l} style={textStyle}>
          {l}
        </Text>
      ))}
    </Box>
  );
}

const textStyle = { color: theme.colors.text, fontFamily: theme.fonts.medium, fontSize: 13 };

function Box({ icon, children }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 8,
        padding: 10,
        marginBottom: 10,
        borderRadius: theme.radius.sm,
        borderWidth: 1,
        borderColor: 'rgba(245, 184, 65, 0.45)',
        backgroundColor: 'rgba(245, 184, 65, 0.10)',
      }}>
      <Ionicons name={icon} size={18} color={theme.colors.warning} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
