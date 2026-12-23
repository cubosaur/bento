// Local page of the Windows app: "connecting", then "cannot connect" (src-tauri/src/window.rs), or the question for the server.
const desk = window.hqDesktop;
const shell = window.hqShell;
const $ = (id) => document.getElementById(id);

// Title bar: drag, double-click to maximize, window buttons.
$('bar').addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  if (e.detail === 2) desk.toggleMaximize();
  else desk.startDrag();
});
$('min').onclick = () => desk.minimize();
$('max').onclick = () => desk.toggleMaximize();
$('close').onclick = () => desk.close();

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
// After a start with Windows the network may not be there yet: the first tries come fast.
let tries = 0;
const retry = () => {
  clearTimeout(timer);
  timer = setTimeout(retry, 20000);
  for (const m of ['offline', 'setup', 'trouble']) $(m).hidden = true;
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
window.hqOffline = () => {
  if (!$('setup').hidden) return;
  $('connecting').hidden = true;
  $('offline').hidden = false;
  clearInterval(lines);
  clearTimeout(timer);
  timer = setTimeout(retry, tries++ < 6 ? 3000 : 15000);
};

$('retry').onclick = retry;

// ---------- where the data is ----------

// The app knows no server by itself. The person picks: the data is on this PC (then the server is
// in the app: src-tauri/src/local), or at an address they type. The app looks whether a Bento is
// there, keeps the choice and starts again (src-tauri/src/hosting.rs, server.rs).
const WRONG = { address: 'This is not an address', none: 'No Bento at this address', unreachable: 'Nothing answers at this address' };
const show = (id) => {
  clearTimeout(timer);
  clearInterval(lines);
  for (const m of ['connecting', 'offline', 'setup', 'trouble']) $(m).hidden = m !== id;
};
let here = true;
const pick = (pc) => {
  here = pc;
  $('pick-pc').setAttribute('aria-pressed', pc);
  $('pick-own').setAttribute('aria-pressed', !pc);
  $('address').hidden = pc;
  $('said').textContent = '';
  if (!pc) $('address').focus();
};
const setup = (address) => {
  show('setup');
  $('back').hidden = !shell.server;
  $('address').value = (address ?? shell.server).replace(/^https:\/\//, '');
  pick(!$('address').value);
};
$('pick-pc').onclick = () => pick(true);
$('pick-own').onclick = () => pick(false);
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const said = $('said');
  said.className = '';
  said.textContent = here ? 'Starting…' : 'Looking…';
  $('use').disabled = true;
  try {
    await (here ? shell.here() : shell.use($('address').value));
    if (!here) said.textContent = 'Bento found';
  } catch (why) {
    $('use').disabled = false;
    if (here) return void trouble(await shell.trouble(why));
    said.className = 'bad';
    said.textContent = WRONG[why] ?? WRONG.unreachable;
  }
});
$('address').addEventListener('input', () => ($('said').textContent = ''));
$('other').onclick = () => setup();
$('back').onclick = () => retry();
$('where').textContent = shell.server.replace(/^https?:\/\//, '');

// The data on this PC cannot be opened (src-tauri/src/local/store.rs: Why).
const again = ['Try again', () => shell.again()];
const other = async () => {
  $('wrong').textContent = '';
  try {
    if (await shell.folder()) await shell.again();
  } catch {
    $('wrong').textContent = 'Bento cannot use this folder';
  }
};
const trouble = ({ word, folder, copy }) => {
  const day = copy && new Date(copy).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const say = {
    newer: ['This data is from a newer Bento', 'Get the new version for this PC. Until then the data stays as it is.', ['Get the new version', () => shell.releases()], again],
    busy: ['Another Bento has this data open', `Close it there first. The folder is ${folder}.`, again, ['Another folder', other]],
    broken: ['The data file cannot be read', copy ? `The copy of ${day} can take its place. What was changed after it is not in it. The unreadable file is kept.` : `There is no copy of it yet. The folder is ${folder}.`, copy ? ['Use the copy', () => shell.lastCopy()] : again, ['Another folder', other]],
    folder: ['Bento cannot write into its folder', `The folder is ${folder}.`, again, ['Another folder', other]],
  }[word];
  if (!say) return setup();
  $('what').textContent = say[0];
  $('why').textContent = say[1];
  for (const [id, [text, run]] of [['way', say[2]], ['other-way', say[3]]]) {
    $(id).textContent = text;
    $(id).onclick = () => Promise.resolve(run()).catch((e) => ($('wrong').textContent = String(e)));
  }
  show('trouble');
};

shell.trouble().then(({ word, folder, copy, address }) => {
  if (address) {
    // The address that was typed into the installer.
    setup(address);
    $('form').requestSubmit();
  } else if (word) trouble({ word, folder, copy });
  else if (!shell.server) setup();
});

// A right click shows nothing here: Bento has its own menus, and this page has none.
window.addEventListener('contextmenu', (e) => e.preventDefault());
