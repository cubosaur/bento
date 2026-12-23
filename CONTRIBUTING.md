# Take part

**A problem or an idea:** [open an issue](https://github.com/cubosaur/bento/issues/new/choose). Look first whether somebody was faster. Leave out what is private: names, notes, screenshots of your own week. `npm run demo` has made-up data to show something with.

**Code:** open an issue first and wait for a yes. Bento stays small on purpose, so a good feature can still get a no. Code without an issue is not looked at.

Then:

1. [Build it](docs/build.md) and read [AGENTS.md](AGENTS.md): how the parts fit together, and the rules.
2. Keep to one thing for each pull request. Say what you looked at: the PC, the phone, the dark and the light look.
3. `npm run build` must pass, and `cargo test` when you changed `worker/`, `migrations/` or `desktop/`.

Your change comes with the next version, with your name in its commit.

**A security problem:** not as an issue. See [SECURITY.md](SECURITY.md).
