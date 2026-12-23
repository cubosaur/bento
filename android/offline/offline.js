// Local page of the Android app: "connecting", then "cannot connect" (src-tauri/src/lib.rs), or the question for the server.
// The same as desktop/offline/offline.js, without the window buttons.
const shell = window.bentoShell;
const $ = (id) => document.getElementById(id);

// The text goes through its lines while the app reaches Bento, so the screen never stands still
// (the page of Bento then goes on with its own lines: index.html, src/lib/splash.ts).
const LINES = ['Starting Bento…', 'Connecting to Bento…', 'Looking for the server…', 'Waiting for the server…', 'Still connecting…'];
let line = 0;
let lines = 0;
const say = (text) => {
  const label = $('connecting-label');
  label.textContent = text;
  label.classList.remove('swap');
  void label.offsetWidth;
  label.classList.add('swap');
};
const startLines = () => {
  clearInterval(lines);
  line = 0;
  $('connecting-label').textContent = LINES[0];
  lines = setInterval(() => {
    if (line < LINES.length - 1) say(LINES[++line]);
  }, 1300);
};
startLines();

// If no answer comes (for example a message before this script ran): try again.
let timer = setTimeout(() => retry(), 20000);
// The phone may have no network yet (just switched on, a tunnel): the first tries come fast.
// A page of Bento that did not load comes back here with the tries so far (MainActivity.kt:
// #offline=<tries>).
const back = /^#offline=(\d+)/.exec(location.hash);
let tries = back ? Number(back[1]) : 0;
const retry = () => {
  clearTimeout(timer);
  timer = setTimeout(retry, 20000);
  $('offline').hidden = true;
  $('connecting').hidden = false;
  // The bar and the text start again.
  const fill = $('connecting-fill');
  fill.style.animation = 'none';
  void fill.offsetWidth;
  fill.style.animation = '';
  startLines();
  shell.retry();
};

// Called by the app when Bento cannot be reached.
window.bentoOffline = () => {
  if (!$('setup').hidden) return;
  $('connecting').hidden = true;
  $('offline').hidden = false;
  clearInterval(lines);
  clearTimeout(timer);
  timer = setTimeout(retry, tries++ < 6 ? 3000 : 15000);
};

$('retry').onclick = retry;

// ---------- which server ----------

// The app knows no address by itself: the person types the one of their server, the app looks
// whether a Bento is there, keeps it and starts again (src-tauri/src/lib.rs: server_use).
const WRONG = { address: 'This is not an address', none: 'No Bento at this address', unreachable: 'Nothing answers at this address' };
const setup = () => {
  clearTimeout(timer);
  clearInterval(lines);
  $('connecting').hidden = true;
  $('offline').hidden = true;
  $('setup').hidden = false;
  $('back').hidden = !shell.server;
  $('address').value = shell.server.replace(/^https:\/\//, '');
  $('address').focus();
};
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const said = $('said');
  said.className = '';
  said.textContent = 'Looking…';
  $('use').disabled = true;
  try {
    await shell.use($('address').value);
    said.textContent = 'Bento found';
  } catch (why) {
    said.className = 'bad';
    said.textContent = WRONG[why] ?? WRONG.unreachable;
    $('use').disabled = false;
  }
});
// The code that a PC with Bento shows (Settings, Hosting): its address, then as if it was typed.
$('scan').onclick = async () => {
  const text = await shell.scan();
  if (text === 'none') {
    $('said').className = 'bad';
    $('said').textContent = 'This phone cannot scan: type the address';
  } else if (text) {
    $('address').value = text.replace(/^https:\/\/|\/$/g, '');
    $('form').requestSubmit();
  }
};
$('address').addEventListener('input', () => ($('said').textContent = ''));
$('other').onclick = setup;
$('back').onclick = () => {
  $('setup').hidden = true;
  retry();
};
$('where').textContent = shell.server.replace(/^https?:\/\//, '');

// This page asks the app to go to Bento as soon as it is there (the app does not do it on its
// own: a navigation sent while Android still loads this page was undone by it). After a page of
// Bento did not load: "Cannot connect", and the next try a little later.
if (!shell.server) setup();
else if (back) window.bentoOffline();
else shell.retry();

// A touch and hold shows nothing here: Bento has its own menus, and this page has none.
window.addEventListener('contextmenu', (e) => e.preventDefault());
