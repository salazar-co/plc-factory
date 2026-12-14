# PLC Factory Android app

A thin Android wrapper (WebView) around the same game as the PC version in ../plc-factory.
The game code is NOT copied here: every build copies ../plc-factory (index.html, js/) into the app,
swaps the three.js CDN link for the bundled three.min.js (r128), so the app works offline.

Build (needs Android SDK platform 34 + build-tools 34, JDK 17+, Gradle 8.9+):
    copy plc-factory and plc-factory-android side by side, add local.properties with sdk.dir=...,
    gradle assembleRelease  ->  app/build/outputs/apk/release/app-release.apk
Signed with plcfactory.keystore (alias plcfactory); the passwords are in signing.properties. Keep both files:
Android only installs updates signed with the same key. Neither file goes into git. Bump versionCode in app/build.gradle for each update.
Back button closes the terminal, then exits. Saves live in the WebView's localStorage (separate from the PC browser).
