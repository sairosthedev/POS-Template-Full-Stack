import React from 'react';
import { KeyboardAvoidingView, SafeAreaView, ScrollView, StatusBar, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from './theme';

/**
 * Page body with the standard padding.
 *
 * - `scroll`: the whole page scrolls and moves up out of the keyboard's way. Use
 *   it for any screen that isn't built around its own list.
 * - `bottomInset`: keep content above the Android navigation bar. Needed on
 *   screens pushed over the tabs (the tab bar already does this for tab screens),
 *   because the app draws edge-to-edge.
 */
export function Screen({ children, scroll = false, bottomInset = false }) {
  const insets = useSafeAreaInsets();
  const paddingBottom = theme.space.md + (bottomInset ? insets.bottom : 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <StatusBar barStyle="light-content" />
      {scroll ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: theme.space.md, paddingBottom }}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <View style={{ flex: 1, padding: theme.space.md, paddingBottom }}>{children}</View>
      )}
    </SafeAreaView>
  );
}
