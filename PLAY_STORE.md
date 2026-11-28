# Google Play Store — Publishing Preparation

App: **PDF to Word — Smart Document Converter**
Package name: `com.smartdoc.pdf2word`
(Use this exact name in `app.json` / `android/app/build.gradle` — changing
it later means a new Play listing.)

## 1. Versioning

- `versionCode`: integer, +1 on **every** release (including test tracks).
- `versionName`: semver, e.g. `1.0.0` → `1.0.1` (fix) / `1.1.0` (feature).
- Keep the version in `app.json` as the single source of truth; EAS
  Build reads it from there.
- Tag releases in git (`v1.0.0`) with the TESTING.md checklist result.

## 2. Signing

- Use **Play App Signing** (Google holds the upload key's counterpart).
- Generate the upload keystore once, keep it out of git, back it up
  offline. EAS can manage credentials: `eas credentials` — prefer letting
  EAS generate and store them, and record *where* they live.
- Never commit `*.keystore`, `*.jks`, or passwords. Never share the
  keystore in chat or email.
- First release: build the AAB with the `production` profile
  (`eas build --profile production --platform android`) and upload it
  manually in Play Console once; later releases can use
  `eas submit --platform android`.

## 3. Listing assets checklist

- [ ] App icon 512×512 PNG (see `assets/README.md` — source is 1024×1024).
- [ ] Feature graphic 1024×500.
- [ ] Phone screenshots: at least 4, ideally 8 — Home, File Selection,
      Conversion Settings, Progress, Complete, History, Premium, Settings.
      Capture on a real device/emulator, no mock data, no fake progress.
- [ ] 7-inch + 10-inch tablet screenshots if tablet support is claimed.
- [ ] Short description (≤80 chars): what the app converts, in plain words.
- [ ] Full description (≤4000 chars): features, the 20 tools, free vs
      premium limits, privacy summary. **Do not claim** perfect formatting,
      guaranteed OCR accuracy, or features not yet shipped.
- [ ] Category: Productivity. Tags: PDF converter, Word converter, OCR.
- [ ] Content rating questionnaire (IARC) — answer honestly; the app
      handles user documents, has ads in the free tier, and in-app purchases.
- [ ] Contact email + a hosted privacy-policy URL (required — see §4).

## 4. Privacy policy (outline — host the full text before submitting)

The policy must be a real hosted page, not a placeholder. It must cover:

1. **What we collect:** account-free use; no account required. File name,
   size and page count are processed to perform a conversion. No document
   content is collected for advertising or analytics.
2. **Uploads and consent:** a document is uploaded to the conversion
   server **only** when the user taps Convert, and only to the server
   named in the app. The user is told before the first upload.
3. **Retention:** files exist only for the duration of one conversion
   request and are deleted when it finishes. No cloud copies are kept.
   (If this ever changes, update the policy *before* shipping the change.)
4. **On-device processing:** OCR and image→PDF run on-device where
   possible; language packs are downloaded only when the user enables OCR.
5. **Advertising:** free tier shows banner/native ads from [provider —
   name it]; ads never appear during conversion or over downloads.
   Advertising IDs are handled per Google Play policy.
6. **In-app purchases / subscriptions:** premium plans, prices, billing
   period, auto-renewal, how to cancel, free-trial terms if any. Prices
   must match the Play listing exactly.
7. **Permissions:** why each permission is needed (storage/files for
   picking and saving documents; camera only for the OCR scanner, if
   offered). No permission is used for anything else.
8. **Data deletion:** conversion history and local files can be deleted
   in Settings; deleting history deletes the records (and, on request,
   the files). Contact [support email] for account/data requests.
9. **Children:** the app is not directed at children under 13.
10. **Changes + contact:** how policy changes are announced, support email.

## 5. Data Safety form (Play Console) — answers to give

Answer from what the app *actually does*, and re-check before every release:

| Question | Answer |
|---|---|
| Does the app collect or share user data? | **Yes** — files the user chooses to convert are sent to the conversion server for that conversion only (see §4). |
| Data types collected | Files and docs (the PDF being converted); app activity (conversion history, stored locally); advertising ID (free tier, via the ads SDK). |
| Purpose | App functionality (conversion); advertising (free tier only). |
| Shared with third parties? | The conversion server (processor, for the conversion) and the ads SDK provider (advertising ID). No document content is sold or shared for advertising. |
| Ephemeral / retained? | Uploaded files are **ephemeral** — deleted when the conversion finishes. History metadata stays on-device until the user clears it. |
| Encryption in transit? | **Yes** — HTTPS in production. (HTTP is dev-only, e.g. `10.0.2.2` on the emulator.) |
| Users can request deletion? | **Yes** — in-app history/file deletion + support-email request. |
| Independent security review? | No (state this honestly until one exists). |

Do **not** copy these answers blindly if the implementation changes —
update this file and the form together.

## 6. Free vs premium disclosure (listing + in-app)

State, in both places, exactly:

- **Free:** basic PDF → Word conversion, essential tools, daily limit
  (state the number), reasonable ads.
- **Premium:** higher limits (state them), batch conversion, advanced
  OCR, large-file processing, no ads.
- An already-converted file is **never** locked behind payment.
- Subscription terms: price, period, auto-renewal, cancellation path,
  and any free trial — identical in the listing and in the app.

## 7. Pre-submission gates

- [ ] TESTING.md release-candidate checklist fully green.
- [ ] No fake progress, fake files, or placeholder buttons anywhere.
- [ ] Backend production URL is HTTPS and CORS is restricted to the app.
- [ ] Privacy policy hosted and linked in the listing **and** in Settings.
- [ ] Ads SDK + billing tested on the `preview` (APK) track first.
- [ ] Internal testing track → closed track → production, with at least
      one real-device pass on the internal track.
- [ ] Crash-free on the oldest Android version claimed in the listing.
