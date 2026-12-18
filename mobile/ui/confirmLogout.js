import { Alert } from 'react-native';
import { logout } from '../state/authSlice';

// Signing in needs the server, so signing out while offline locks the terminal
// until the connection is back. Ask first, and mention sales not yet uploaded.
export function confirmLogout({ dispatch, navigation, pending = 0 }) {
  const waiting =
    pending > 0
      ? `${pending} sale${pending === 1 ? ' is' : 's are'} still waiting to upload. They stay saved on this terminal.\n\n`
      : '';
  Alert.alert(
    'Sign out?',
    `${waiting}You need a connection to the server to sign back in.`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          dispatch(logout());
          navigation.reset({ index: 0, routes: [{ name: 'Auth' }] });
        },
      },
    ],
  );
}
