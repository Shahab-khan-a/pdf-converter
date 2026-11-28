# Assets — icon & splash placeholders

This folder intentionally contains **no binary images**. Do not generate
placeholder PNGs and ship them — a blurry or wrong-size icon is worse
than a missing one, and the store will reject bad assets.

## What is needed (create these before a release build)

| Asset | File | Size | Notes |
|---|---|---|---|
| App icon | `icon.png` | **1024×1024** PNG | Full-bleed, no transparency issues; Expo/`app.json` uses it to derive adaptive icons. Keep the logo inside the safe centre (~80%) so Android's adaptive-icon masking doesn't clip it. |
| Adaptive icon (Android) | `adaptive-icon.png` | **1024×1024** PNG | Foreground layer; background colour set in `app.json` (`android.adaptiveIcon.backgroundColor`). |
| Splash screen | `splash.png` | **1242×2436** PNG (portrait) | App name + logo centred on a plain background matching the brand colour; no small text — it shows for ~1 s. Also provide `splash-dark.png` at the same size for dark mode if the app supports it. |
| Favicon (web, optional) | `favicon.png` | 48×48 or 96×96 | Only if `expo start --web` is ever used. |

## How to create them

1. Design the logo at 1024×1024 in Figma / Illustrator / any vector tool.
2. Export PNG at exactly the sizes above (no upscaling from a small source).
3. Place the files in this folder and reference them in `app.json`:
   ```json
   {
     "expo": {
       "icon": "./assets/icon.png",
       "splash": { "image": "./assets/splash.png", "resizeMode": "contain" },
       "android": {
         "adaptiveIcon": {
           "foregroundImage": "./assets/adaptive-icon.png",
           "backgroundColor": "#ffffff"
         }
       }
     }
   }
   ```
4. Verify: `npx expo prebuild --clean` renders the icons, and the
   Play Store listing checklist in `PLAY_STORE.md` (512×512 store icon
   is derived from `icon.png`) is satisfied.

## Do not

- Commit a `.jpg` icon, an icon smaller than 1024×1024, or an AI-generated
  image with text in it (text renders badly at small sizes).
- Reuse another app's icon or a stock logo — trademark risk.
