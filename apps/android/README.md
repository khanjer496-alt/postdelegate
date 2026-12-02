# PostDelegate for Android

The Google Play package is `com.postdelegate.app`. The app uses Kotlin and Jetpack Compose for the publishing calendar, composer, media library, connected channels, and workspace controls. These screens use the existing PostDelegate API. Existing social sign-in uses the system browser for authorization and a one-time verified App Link to return to the native app.

## Build

Use JDK 17 with Android SDK platform 36. Set `JAVA_HOME` and `ANDROID_HOME`, then run:

```sh
./gradlew --no-daemon :app:assembleDebug :app:bundleRelease :app:lintRelease
```

The unsigned bundle is `app/build/outputs/bundle/release/app-release.aab`. The initial native build is version `1.1.0` (code `3`). The Gradle properties `postdelegateVersionCode` and `postdelegateVersionName` override these values.

## Internal test

Deploy the Android auth and affiliate changes to the API and website first. Sign the bundle with the existing Play upload key. Validate the verified callback at `https://app.postdelegate.com/android/callback` with a Play-installed copy, including an existing Google account, email login, draft creation and scheduling with a dedicated test channel, media upload, reporting, and the upgrade from the old package. The Play signing association remains at `https://app.postdelegate.com/.well-known/assetlinks.json`.

The Android app omits affiliate payout and billing functions. Complete the Play content-rating questionnaire against the distributed build and wait for the rating authority's result before making a listing claim.
