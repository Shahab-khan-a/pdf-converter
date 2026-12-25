# Google Play Store — Publishing Preparation

App: **PDF to Word – Smart Document Converter**  
Package name: `com.smartdoc.pdf2word`  
Support / Privacy contact: `kms475531@gmail.com`  
Privacy Policy URL: `https://pdf-to-word-converter-750d8.web.app/privacy-policy`  
Terms URL: `https://pdf-to-word-converter-750d8.web.app/terms`

## 1. Versioning & Target SDK

- `versionCode`: `1` (increment by +1 for every Play Store upload; `eas.json` uses `"appVersionSource": "remote"`).
- `version`: `1.0.0`.
- **Target API requirement (since Aug 31, 2026):** Google Play requires new apps and updates for phones/tablets to target **Android 16 (API level 36)**.
  - Expo SDK 52 defaults below API 36. Before building your production AAB for Play Store upload, upgrade to an Expo SDK that targets API 36 (or configure `expo-build-properties` `compileSdkVersion: 36` / `targetSdkVersion: 36` and verify Gradle/AGP compatibility with a real `eas build --profile production --platform android`).
- 64-bit (`arm64-v8a`, `x86_64`) is enabled automatically by EAS Android App Bundle (`app-bundle`) builds.

## 2. Signing

- Use **Play App Signing** (Google manages the app signing key; EAS manages the upload keystore).
- Never commit `*.keystore`, `*.jks`, or `play-service-account.json`.
- Build AAB with `eas build --profile production --platform android` and upload the first release manually in Play Console.

## 3. Permissions (aligned with `app.json`)

- Uses Android's **Storage Access Framework / system file picker** (`expo-document-picker`) and app-private storage (`expo-file-system`).
- Broad storage/media permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `SYSTEM_ALERT_WINDOW`) are explicitly blocked in `app.json`.
- Only `android.permission.INTERNET` (and standard library defaults like `VIBRATE` if present) are required.
- No restricted permissions (SMS, Call Log, Location, Accessibility, Camera) are requested.

## 4. Listing checklist

- [ ] App icon 512×512 PNG (source `assets/icon.png` is 1024×1024).
- [ ] Feature graphic 1024×500 PNG.
- [ ] Phone screenshots (4–8): Auth, Home, File Selection, Conversion Settings, Progress, Complete, History, Edit PDF, Settings.
- [ ] Tablet / foldable screenshots if claiming large-screen optimization (`orientation` is set to `"default"`).
- [ ] Short description (≤80 chars): plain, accurate summary.
- [ ] Full description (≤4000 chars): describe the **actual** 14 visible tools (PDF ↔ Word/PPTX/Excel/JPG/PNG/Text, Edit PDF, OCR Scanner). Do **not** claim removed tools, pixel-perfect formatting, guaranteed OCR accuracy, or paid plans/ads not yet shipped.
- [ ] Category: **Productivity**.
- [ ] Content rating (IARC): honest answers (no ads, no IAP in this release; allows user-picked documents).
- [ ] Privacy Policy URL: `https://pdf-to-word-converter-750d8.web.app/privacy-policy`.
- [ ] **Account deletion URL** (Play Console → Data Safety): same hosted Privacy Policy page covering `Settings → Delete account & cloud data` and email deletion.
- [ ] Re-deploy updated hosting files before submission: `firebase deploy --only hosting`.

## 5. Data Safety form (match actual app behavior)

| Question | Answer |
|---|---|
| Does the app collect or share user data? | **Yes** — optional Google Sign-In profile & history metadata (Cloud Firestore); Web-only Firebase Analytics. |
| Data types | Personal info: Name, Email address, User ID (optional Google Sign-In). App info/activity: conversion history metadata (file name, tool, size, timestamp — never file contents). Files: only if optional cloud conversion backend is configured and user enables it in Settings. |
| Advertising ID / Ads SDK | **No** in this release (no ads SDK installed). |
| In-app purchases / Play Billing | **No** in this release (no billing SDK installed). |
| Encrypted in transit? | **Yes** (HTTPS / Firebase TLS; backend client enforces HTTPS in production). |
| Users can request deletion? | **Yes** — in-app (`Settings → Delete account & cloud data`) + email (`kms475531@gmail.com`). |
| Independent security review? | No. |

## 6. Pre-submission gates

- [ ] Re-deploy updated `hosting/` (`firebase deploy --only hosting`).
- [ ] Verify Google Sign-In is **Enabled** in Firebase Console → Authentication → Sign-in method, and SHA-1 fingerprint matches your **Play App Signing** + **upload key** certificates.
- [ ] Confirm Android targetSdkVersion is **API 36** before uploading AAB to Play Console.
- [ ] Test the signed release **AAB/APK** on a physical Android phone and tablet (offline mode, Google Sign-In, Delete Account, PDF/Word/JPG conversions, Edit PDF).
- [ ] Upload to **Internal testing** track first, run Play Console pre-launch report, fix any warnings, then promote.
