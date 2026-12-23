// Build and run the Android app (docs/build.md). Sets the paths of the Android tools for what it
// starts: nothing of Android is set in the system. The emulator and what Gradle keeps are in
// `android` of the home folder, or where BENTO_ANDROID or private/android.txt says; so is the SDK
// (Sdk), unless ANDROID_HOME names one.
//
//   npm run android:emu                 start the emulator (the AVD "bento", made if missing)
//   npm run android:dev                 a debug APK that shows the local test server (npm run dev,
//                                       port 8787, through adb reverse); installs and starts it on
//                                       the device that is connected (emulator or phone);
//                                       -- --port 8788 for a test server on another port
//   npm run android:apk                 a debug APK for a phone
//                                       (-- --install: for the device that is connected, installed
//                                       and started there)
//   npm run android:release             the signed APK: android/release/Bento-<version>.apk
//   npm run android:release -- --new-key   the same, and makes the release key first (once)
//
// With more than one device connected: -- --device <serial> (adb devices lists them).

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEY_ALIAS, makeAndroidKey } from './android-key.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const what = argv[0];
const flag = (name) => argv.includes(name);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);

const stop = (text) => {
  console.error(`STOP: ${text}`);
  process.exit(1);
};

// ---------------------------------------------------------------- the tools

const own = path.join(root, 'private', 'android.txt');
const said = fs.existsSync(own) ? fs.readFileSync(own, 'utf8').trim() : '';
const HOME = process.env.BENTO_ANDROID || (said && fs.existsSync(said) ? said : path.join(os.homedir(), 'android'));
const SDK = process.env.ANDROID_HOME || path.join(HOME, 'Sdk');
const exe = (file) => (process.platform === 'win32' ? `${file}.exe` : file);
const bat = (file) => (process.platform === 'win32' ? `${file}.bat` : file);

/** The newest folder in `dir` (NDK, build-tools), or undefined. */
function newest(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((d) => /^\d+(\.\d+)*$/.test(d))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .pop();
  } catch {
    return undefined;
  }
}

/** JDK 17 (Gradle and the Android tools need it). */
function javaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const base = 'C:\\Program Files\\Eclipse Adoptium';
  const jdk = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith('jdk-17')).sort().pop() : undefined;
  if (!jdk) stop('no JDK 17: install it (Eclipse Temurin 17) or set JAVA_HOME.');
  return path.join(base, jdk);
}

if (!fs.existsSync(SDK)) stop(`no Android SDK at ${SDK} (docs/build.md).`);
const ndk = newest(path.join(SDK, 'ndk'));
const buildTools = newest(path.join(SDK, 'build-tools'));
const JAVA = javaHome();
const env = {
  ...process.env,
  ANDROID_HOME: SDK,
  ANDROID_SDK_ROOT: SDK,
  ...(ndk ? { NDK_HOME: path.join(SDK, 'ndk', ndk) } : {}),
  ANDROID_USER_HOME: path.join(HOME, 'home'),
  ANDROID_AVD_HOME: path.join(HOME, 'avd'),
  GRADLE_USER_HOME: path.join(HOME, 'gradle'),
  JAVA_HOME: JAVA,
  PATH: [path.join(SDK, 'platform-tools'), path.join(SDK, 'emulator'), path.join(JAVA, 'bin'), path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
};
delete env.Path; // Windows names it Path; one PATH only.

const ADB = path.join(SDK, 'platform-tools', exe('adb'));
const EMULATOR = path.join(SDK, 'emulator', exe('emulator'));
const AVDMANAGER = path.join(SDK, 'cmdline-tools', 'latest', 'bin', bat('avdmanager'));
const TAURI = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const APP = 'io.github.cubosaur.bento';
const AVD = 'bento';
const IMAGE = 'system-images;android-36;google_apis;x86_64';
const conf = JSON.parse(fs.readFileSync(path.join(root, 'android', 'src-tauri', 'tauri.conf.json'), 'utf8'));
const version = conf.version;

/** Run a program; its output shows unless `quiet` (then it is returned). */
function run(cmd, args, { cwd = root, quiet = false, allowFail = false, extraEnv = {}, input } = {}) {
  // A .bat file runs through the shell, which takes the words as they are: quote those with spaces.
  const shell = /\.(bat|cmd)$/i.test(cmd);
  const words = shell ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args;
  const r = spawnSync(shell ? `"${cmd}"` : cmd, words, { cwd, env: { ...env, ...extraEnv }, stdio: quiet || input !== undefined ? 'pipe' : 'inherit', encoding: 'utf8', shell, input });
  if (r.error) stop(`${path.basename(cmd)} did not start: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) stop(`${path.basename(cmd)} ${args[0] ?? ''} failed${quiet ? `:\n${r.stdout}\n${r.stderr}` : ''}`);
  return r;
}

// ---------------------------------------------------------------- devices

/** The serial of the device to use: --device, ANDROID_SERIAL, or the one that is connected. */
function device({ need = true } = {}) {
  const asked = option('--device') || process.env.ANDROID_SERIAL;
  const list = run(ADB, ['devices'], { quiet: true })
    .stdout.split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);
  if (asked) {
    if (!list.includes(asked)) stop(`device ${asked} is not connected (adb devices).`);
    return asked;
  }
  if (list.length === 1) return list[0];
  if (!need) return undefined;
  if (!list.length) stop('no device: start the emulator (npm run android:emu) or connect the phone by USB (USB debugging on, the PC allowed once).');
  stop(`more than one device (${list.join(', ')}): add -- --device <serial>.`);
}

const adb = (serial, args, opts) => run(ADB, ['-s', serial, ...args], opts);

/** The Rust target of the device: the phone is aarch64, the emulator of this PC x86_64. */
function targetOf(serial) {
  const abi = adb(serial, ['shell', 'getprop', 'ro.product.cpu.abi'], { quiet: true }).stdout.trim();
  const target = { 'arm64-v8a': 'aarch64', 'x86_64': 'x86_64', 'armeabi-v7a': 'armv7', x86: 'i686' }[abi];
  if (!target) stop(`unknown ABI of the device: '${abi}'.`);
  return target;
}

function install(serial, apk) {
  console.log(`== Install on ${serial}`);
  const r = adb(serial, ['install', '-r', apk], { quiet: true, allowFail: true });
  const out = `${r.stdout}\n${r.stderr}`;
  if (r.status !== 0) {
    if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(out))
      stop(`the Bento on ${serial} was signed with another key (a debug build and the release build each have their own). Uninstall it first (adb -s ${serial} uninstall ${APP}; the sign-in on it goes too), then run this again.`);
    stop(`install failed:\n${out}`);
  }
  console.log(`== Start Bento`);
  adb(serial, ['shell', 'am', 'start', '-n', `${APP}/.MainActivity`], { quiet: true });
}

// ---------------------------------------------------------------- builds

/** Build the APK with the Tauri CLI (it builds the Rust library and runs Gradle). */
function build({ release, targets, devUrl }) {
  const args = ['android', 'build', '--apk', '--target', ...targets];
  if (!release) args.push('--debug');
  console.log(`== Build ${release ? 'release' : 'debug'} APK (${targets.join(', ')})${devUrl ? `, page ${devUrl}` : ''}`);
  // HQ_DEV_URL: the page of the local test server, only in a debug build (src-tauri/src/lib.rs).
  const extraEnv = { HQ_DEV_URL: devUrl ?? '' };
  run(process.execPath, [TAURI, ...args], { cwd: path.join(root, 'android'), extraEnv });
  const kind = release ? 'release' : 'debug';
  const out = path.join(root, 'android/src-tauri/gen/android/app/build/outputs/apk/universal', kind, `app-universal-${kind}${release ? '-unsigned' : ''}.apk`);
  if (!fs.existsSync(out)) stop(`no APK at ${out}.`);
  return out;
}

/** Is the local test server there (npm run dev)? */
function serverUp(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.setTimeout(1500);
    s.on('connect', () => (s.destroy(), resolve(true)));
    s.on('error', () => resolve(false));
    s.on('timeout', () => (s.destroy(), resolve(false)));
  });
}

// ---------------------------------------------------------------- the release key

// The key that signs the release APK. Not in the repository, no copy: without it a new APK cannot
// replace the installed one (uninstall, install, sign in again). Its password is in a file next
// to it, made at random once and never printed.
const KEY_DIR = path.join(os.homedir(), '.config', 'bento');
const KEY = process.env.BENTO_ANDROID_KEY || path.join(KEY_DIR, 'android.jks');
const KEY_PASS = `${KEY}.pass`;
function sign(unsigned) {
  if (!fs.existsSync(KEY) || !fs.existsSync(KEY_PASS)) stop(`no release key at ${KEY} (and ${path.basename(KEY_PASS)} next to it). The first time: npm run android:release -- --new-key.`);
  if (!buildTools) stop(`no build-tools in ${SDK}.`);
  const tools = path.join(SDK, 'build-tools', buildTools);
  const outDir = path.join(root, 'android', 'release');
  fs.mkdirSync(outDir, { recursive: true });
  const aligned = path.join(outDir, `Bento-${version}-unsigned.apk`);
  const apk = path.join(outDir, `Bento-${version}.apk`);
  console.log('== Sign');
  run(path.join(tools, exe('zipalign')), ['-P', '16', '-f', '4', unsigned, aligned], { quiet: true });
  run(path.join(tools, bat('apksigner')), ['sign', '--ks', KEY, '--ks-key-alias', KEY_ALIAS, '--ks-pass', `file:${KEY_PASS}`, '--out', apk, aligned], { quiet: true });
  fs.rmSync(aligned, { force: true });
  fs.rmSync(`${apk}.idsig`, { force: true });
  run(path.join(tools, bat('apksigner')), ['verify', apk], { quiet: true });
  return apk;
}

// ---------------------------------------------------------------- the emulator

async function emulator() {
  const avds = run(EMULATOR, ['-list-avds'], { quiet: true }).stdout.split(/\r?\n/).map((l) => l.trim());
  if (!avds.includes(AVD)) {
    console.log(`== Make the AVD ${AVD} (${IMAGE})`);
    run(AVDMANAGER, ['create', 'avd', '-n', AVD, '-k', IMAGE, '-d', 'pixel_7'], { input: 'no\n' });
    // avdmanager puts it under ANDROID_USER_HOME\avd, whatever ANDROID_AVD_HOME says: move it
    // there. A phone that keeps its data, with the graphics card of the PC.
    const made = path.join(env.ANDROID_USER_HOME, 'avd');
    const home = env.ANDROID_AVD_HOME;
    if (path.resolve(made) !== path.resolve(home) && fs.existsSync(path.join(made, `${AVD}.ini`))) {
      fs.mkdirSync(home, { recursive: true });
      fs.renameSync(path.join(made, `${AVD}.avd`), path.join(home, `${AVD}.avd`));
      fs.rmSync(path.join(made, `${AVD}.ini`));
      fs.writeFileSync(path.join(home, `${AVD}.ini`), `avd.ini.encoding=UTF-8\npath=${path.join(home, `${AVD}.avd`)}\npath.rel=avd${path.sep}${AVD}.avd\ntarget=android-36\n`);
    }
    const ini = path.join(home, `${AVD}.avd`, 'config.ini');
    const config = fs
      .readFileSync(ini, 'utf8')
      .split(/\r?\n/)
      .filter((l) => !l.startsWith('disk.dataPartition.path='))
      .map((l) => l.replace(/^hw\.gpu\.enabled=no$/, 'hw.gpu.enabled=yes').replace(/^disk\.dataPartition\.size=.*$/, 'disk.dataPartition.size=6G'));
    fs.writeFileSync(ini, config.join('\n'));
  }
  const running = run(ADB, ['devices'], { quiet: true }).stdout.includes('emulator-');
  if (running) {
    console.log('An emulator runs already.');
    return;
  }
  console.log(`== Start the emulator ${AVD}`);
  spawn(EMULATOR, ['-avd', AVD, '-netdelay', 'none', '-netspeed', 'full'], { env, detached: true, stdio: 'ignore' }).unref();
  run(ADB, ['wait-for-device'], { quiet: true });
  for (let i = 0; i < 120; i++) {
    const r = run(ADB, ['shell', 'getprop', 'sys.boot_completed'], { quiet: true, allowFail: true });
    if (r.stdout.trim() === '1') {
      console.log('The emulator is ready.');
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  stop('the emulator did not finish starting in four minutes.');
}

// ---------------------------------------------------------------- what to do

if (what === 'emu') {
  await emulator();
} else if (what === 'dev') {
  const serial = device();
  const port = Number(option('--port')) || 8787;
  if (!(await serverUp(port))) console.warn(`Note: nothing answers on port ${port}: start the local test server (npm run dev).`);
  const apk = build({ release: false, targets: [targetOf(serial)], devUrl: `http://localhost:${port}/` });
  adb(serial, ['reverse', `tcp:${port}`, `tcp:${port}`], { quiet: true });
  install(serial, apk);
  console.log(`Bento (debug, local test server) runs on ${serial}. APK: ${path.relative(root, apk)}`);
} else if (what === 'apk') {
  // For the device it is installed on; else for a phone (aarch64), also while the emulator runs.
  const serial = flag('--install') ? device() : undefined;
  const targets = serial ? [targetOf(serial)] : ['aarch64'];
  const apk = build({ release: false, targets });
  if (flag('--install')) install(serial, apk);
  console.log(`Debug APK of Bento (${targets.join(', ')}): ${path.relative(root, apk)}`);
} else if (what === 'release') {
  if (flag('--new-key')) {
    try {
      makeAndroidKey(KEY);
    } catch (e) {
      stop(e.message);
    }
    console.log(`== New release key: ${KEY}`);
  }
  // The phone (aarch64) and the emulator of this PC (x86_64).
  const apk = sign(build({ release: true, targets: ['aarch64', 'x86_64'] }));
  console.log(`Bento for Android ${version}: ${path.relative(root, apk)} (${(fs.statSync(apk).size / 1024 / 1024).toFixed(1)} MB)`);
} else {
  stop('what? emu, dev, apk or release (npm run android:<what>).');
}
