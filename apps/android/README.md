# PostDelegate for Android

This Trusted Web Activity launches `https://app.postdelegate.com/?source=android-twa` using Google’s Android Browser Helper. Android App Links are scoped to the same HTTPS host. A direct app link gets the Android source marker before the page loads.

## Build

Use JDK 17 with Android SDK platform 36 installed. Set `JAVA_HOME` and `ANDROID_HOME`, then run:

```sh
./gradlew --no-daemon :app:bundleRelease :app:lintRelease
```

The unsigned bundle is `app/build/outputs/bundle/release/app-release.aab`. The default version is `1.0.1` (code `2`). You can set `-PpostdelegateVersionCode=3 -PpostdelegateVersionName=1.0.2` when building an update.

Before uploading, sign the bundle with the existing Play upload key. Play-distributed copies use the Play app-signing certificate, whose SHA-256 fingerprint must be published at `https://app.postdelegate.com/.well-known/assetlinks.json`. Install through the Play internal track to verify fullscreen launch, first-launch App Links and the sign-in and workspace flows.
