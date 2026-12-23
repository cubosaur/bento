# For agents, and everyone who changes the code

Bento is one page (React, `src/`), one server (`worker/`) and two apps around them. Read this first, then the comment at the top of the file you change: it says how that part works and why.

## The parts

| | |
| --- | --- |
| `src/` | The page. `App.tsx` is the frame, `lib/` what is shared, `components/` what is drawn in more than one place |
| `src/plugins/<id>/` | One folder for each tab. `index.tsx` says what the plugin has (`src/lib/plugins.tsx`: `Plugin`) |
| `worker/` | The server: `index.ts` has every route, `merge.ts` puts two devices together, `move.ts` moves the data |
| `shared/` | Used by the page and the server |
| `migrations/` | The tables, one file for each change. A file that is out never changes |
| `desktop/` | The Windows app (Tauri). `src/local/` runs `worker/` on the PC, on a SQLite file |
| `android/` | The Android app (Tauri and Kotlin) |
| `scripts/` | Everything `npm run` calls |

**The same server code runs in two places:** on Cloudflare, and inside the Windows app in a small JavaScript engine (QuickJS). There only what `desktop/src-tauri/src/local/prelude.js` gives is there: no Node, no other Cloudflare service than `DB` and `MEDIA`.

**The same page runs in three:** a browser, the Windows app (`window.hqDesktop`, `src/lib/desktop.ts`) and the Android app (`window.bentoAndroid`, `src/lib/android.ts`). A bridge may be older than the page: ask whether a call is there.

## Try it

`npm run demo` starts Bento with a made-up person in it. `npm run build` checks the types and the walls between the plugins. `cargo test` in `desktop/src-tauri` starts a Bento on a PC: run it after a change of `worker/`, `migrations/` or `desktop/`. More in [docs/build.md](docs/build.md).

Look at a change of the page at 1280 × 800 and at 375 × 780, dark and light.

## Rules

**Data**
- Save what a person changes with `queue` (`src/lib/outbox.ts`), so it survives being offline and a restart. `track` is only for what must have an answer now (a PIN, an export).
- A new route that saves goes through `merge` (`worker/merge.ts`): of one field the later change wins, whichever arrives first.
- A new table goes into `TABLES` of `worker/move.ts`, and into the export and the backup.
- A setting is one for all devices: `synced` (`src/lib/prefs.ts`). Only a view (what is folded or open) stays on the device.
- The journal, Health and locked canvases are never on the device, in a log, in a hint or in `/api/boot`. A route that gives them asks for the key of the lock first.
- Every change a person makes is a step of Undo (`src/lib/undo.ts`).

**Plugins**
- A plugin imports nothing of another plugin, and shared code imports no plugin. What one needs of another is a slot or a service, and must work when the other is off.
- A plugin that is off is gone everywhere, and keeps its data.

**Look**
- Colours are variables (`src/styles/app.css`), each with a value for the dark and the light look. Never write a colour into a rule.
- What can be done with a thing is in its right-click menu, by finger with touch and hold (`useMenuAt`, `RowMenu`). No buttons that show only under the pointer.
- Use what is there: `SwitchRow`, `Choice`, `DateField`, `TimeField`, `TagChip`, `Dialog`. No `<select>`, no date or time field of the browser.
- What only a pointer or a key can do needs a way by finger too, or is left out there.
- Motion only while `<html>` has `data-motion`.
- Texts are short and plain. No text that explains what can be seen.

**Privacy**
- Nothing in this repository says who anyone is: no names, addresses, employers, or real data in code, tests, pictures or commit messages. Made-up names only ("Alex", "Project Atlas"), pictures only from `npm run demo`.
- Bento talks to nobody the person did not connect, but for the question to GitHub whether there is a new version.

## A version

`npm run set-version` gives the page and both apps the next number. `CHANGELOG.md` gets a line for each change, for the person who uses Bento: a bold title, at most one short sentence. On `main` a new number is built at once, into the one release `next` for those who want every version, and on Thursday it goes to everyone as a release of its own (`.github/workflows/`, `scripts/releases.mjs`).
