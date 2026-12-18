import * as React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Provider } from 'react-redux';
import { store } from './store';
import { initDb } from './services/db';
import { useSelector } from 'react-redux';

import AuthScreen from './modules/auth/AuthScreen';
import SalesScreen from './modules/sales/SalesScreen';
import CartScreen from './modules/cart/CartScreen';
import ProductsScreen from './modules/products/ProductsScreen';
import InventoryScreen from './modules/inventory/InventoryScreen';
import ReportsScreen from './modules/reports/ReportsScreen';
import SettingsScreen from './modules/settings/SettingsScreen';
import UsersScreen from './modules/users/UsersScreen';
import { theme } from './ui/theme';
import { Ionicons } from '@expo/vector-icons';
import ScanScreen from './modules/scan/ScanScreen';
import NetInfo from '@react-native-community/netinfo';
import { refreshSyncCounts, syncNow } from './state/syncSlice';
import { hydrateAuth, markSessionExpired } from './state/authSlice';
import { refreshProducts } from './state/productsSlice';
import { setUnauthorizedHandler } from './services/api';
import ReceiptScreen from './modules/sales/ReceiptScreen';
import { Splash } from './ui/Splash';
import {
  useFonts,
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';

const Stack = createStackNavigator();
const Tabs = createBottomTabNavigator();

setUnauthorizedHandler(() => store.dispatch(markSessionExpired()));

// Upload queued sales, and retry the product list if the last load was offline.
function syncInBackground() {
  const { auth, products } = store.getState();
  if (!auth.token) return;
  store.dispatch(syncNow());
  if (products.warning) store.dispatch(refreshProducts());
}

function MainTabs() {
  const role = String(useSelector((s) => s.auth.user?.role || '')).toLowerCase();
  const isCashier = role === 'cashier';
  const isManager = role === 'manager';
  const isAdmin = role === 'admin';

  return (
    <Tabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.colors.bg,
          borderTopColor: theme.colors.border,
        },
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.muted,
      }}>
      <Tabs.Screen
        name="Sell"
        component={ProductsScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="Inventory"
        component={InventoryScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" size={size} color={color} />,
        }}
      />
      {/* Cashiers see only their own sales here, for cashing up at the end of a shift. */}
      <Tabs.Screen
        name="Reports"
        component={ReportsScreen}
        options={{
          tabBarLabel: isCashier ? 'My sales' : 'Reports',
          tabBarIcon: ({ color, size }) => <Ionicons name="bar-chart-outline" size={size} color={color} />,
        }}
      />
      {isAdmin || isManager ? (
        <Tabs.Screen
          name="Settings"
          component={SettingsScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" size={size} color={color} />,
          }}
        />
      ) : null}
    </Tabs.Navigator>
  );
}

function RootStack() {
  const token = useSelector((s) => s.auth.token);
  const hydrated = useSelector((s) => s.auth.hydrated);

  // Branded splash while SecureStore loads, so the wrong navigator never flashes
  if (!hydrated) return <Splash />;

  return (
    <Stack.Navigator initialRouteName={token ? 'Main' : 'Auth'}>
      <Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false }} />

      {token ? (
        <>
          <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
          <Stack.Screen name="Cart" component={CartScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Scan" component={ScanScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Receipt" component={ReceiptScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Users" component={UsersScreen} options={{ headerShown: false }} />
        </>
      ) : null}
    </Stack.Navigator>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });

  React.useEffect(() => {
    initDb()
      .then(() => store.dispatch(refreshSyncCounts()))
      .catch(() => {
        // keep app running; errors will show in console
      });
  }, []);

  React.useEffect(() => {
    // Upload anything left from last time as soon as the saved sign-in is loaded.
    store.dispatch(hydrateAuth()).then(syncInBackground);
  }, []);

  React.useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) {
        syncInBackground();
      }
    });
    // Also retry on a timer: the server can come back while the network
    // itself never changed (e.g. the back-office PC was switched off).
    const timer = setInterval(syncInBackground, 60 * 1000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  // Splash is text-free, so it can render before the fonts are ready.
  if (!fontsLoaded) return <Splash />;

  return (
    <SafeAreaProvider>
      <Provider store={store}>
        <NavigationContainer>
          <RootStack />
        </NavigationContainer>
      </Provider>
    </SafeAreaProvider>
  );
}
