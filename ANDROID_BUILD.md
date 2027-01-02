# Android APK build

The Android shell uses Capacitor 9.2.1 and bundles the same read-only Spot application as the web build. It does not add exchange credentials, account access, or order execution.

## Local debug build

Requirements: Node.js 24+, Android Studio 2026.1.4 or newer, and Android SDK API 26+.

```bash
npm install
npm run build:web
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

The debug APK is written to:

`android/app/build/outputs/apk/debug/app-debug.apk`

## GitHub Actions build

Run **Engine Self Tests** from the repository Actions tab (or push a web-app change to the development branch). The Android job starts only after engine, real Binance data, and browser UI tests pass. On success, download the `kripto-pro-debug-apk` artifact from that workflow run. This is a debug-signed APK for device testing, not a Play Store release package.

The APK includes the static web app and PWA assets. Market data still comes from Binance public Spot endpoints; internet access is required for live market data. No private Binance API keys are used.
