# Build it yourself

You need [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run demo
```

This starts Bento at `http://localhost:8791` with a made-up person in it, in every plugin. It has a database of its own and talks to nobody.

| | |
| --- | --- |
| `npm run build` | Check the types and build the page |
| `npm run dev` | An empty Bento at `http://localhost:8787` (once before: `npm run db:local`) |
| `npm run demo -- --keep` | The demo as you left it |
| `npm run pictures` | The pictures of these docs, made anew where Bento changed (needs Edge or Chrome) |

## The Windows app

You need [Rust](https://rustup.rs) and the C++ tools of Visual Studio.

```powershell
npm run build
$env:TAURI_CONFIG = '{"identifier":"io.github.cubosaur.bento.dev"}'
$env:HQ_DEV_DATA = "$PWD\.wrangler\pc"
npm run desktop:run
```

The first line of settings keeps this build apart from an installed Bento, the second gives it a folder of its own for the data. `npm run desktop:build` makes an installer. It is not signed. Once installed it gets the updates of Bento from GitHub like any other.

`cargo test` in `desktop/src-tauri` starts a Bento in a temporary folder and asks it things.

## The Android app

You need the Android SDK with the NDK, a JDK 17 and the Android targets of Rust. `node scripts/android.mjs` says where it looks for them, and `npm run android:apk` builds the app.
