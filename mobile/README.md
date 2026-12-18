# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Standalone build for the POS terminal

A development build loads its code from Metro on your PC, so it shows a white
screen once the terminal is unplugged. For day-to-day use install a release
build. It carries its own code and works without the PC or the internet.

The server address is fixed at build time. Pass it in the environment so it
wins over `.env` / `.env.local`:

```bash
cd android
EXPO_PUBLIC_API_BASE_URL=http://192.168.100.54:5050 NODE_ENV=production \
  ./gradlew app:assembleRelease -PreactNativeArchitectures=armeabi-v7a
adb install -r app/build/outputs/apk/release/app-release.apk
```

`armeabi-v7a` matches the NEWPOS NEW9220. Leave the flag off to build every
architecture (slower). The release build is signed with the debug key, so it
installs over a development build and keeps the terminal's saved sales and
sign-in. `plugins/withCleartextTraffic.js` allows `http://` server addresses.
Remove it once the server is only reached over `https://`.

**Offline behaviour.** Products are kept on the terminal. A sale that can't
reach the server within 8 seconds is saved on the terminal, printed, and
uploaded later with its real sale time. Uploads retry every minute and when
the connection returns. The Sell screen shows when the terminal is offline,
how many sales are waiting, and when the sign-in has expired. Signing in needs
the server, so don't sign out while offline.

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
