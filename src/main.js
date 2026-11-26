// Startup: load settings, create the scene, start the game loop and connect the UI.
import { Renderer } from './engine/renderer.js';
import { createLoop } from './engine/loop.js';
import { SCENES, DEFAULT_SCENE } from './scenes/index.js';
import { loadSettings, saveSettings, watchSettings } from './storage.js';
import { initClock } from './ui/clock.js';
import { initSearch } from './ui/search.js';
import { initBookmarks } from './ui/bookmarks.js';
import { initGoogleLinks } from './ui/google-links.js';
import { initSettings } from './ui/settings.js';

const canvas = document.getElementById('scene');
const renderer = new Renderer(canvas);
let settings = await loadSettings();
if (!SCENES[settings.scene]) settings.scene = DEFAULT_SCENE; // e.g. a scene that was removed
let scene = null;

// How wide each character cell is, in pixels. A scene can ask for its own size (its
// `cellWidth`): winter uses smaller cells, so its mountains are drawn in finer detail.
const CELL_WIDTH = 9;
// The most cells a scene may have (a scene can set its own, `maxCells`). Drawing a frame takes
// time for every cell, and zooming the page out makes the window bigger in page pixels: at 50%
// zoom it's twice as wide and twice as tall, so it would hold four times as many cells and
// every frame would take four times as long. So once a window would need more cells than
// this, the cells get bigger instead: zooming out past that point leaves the scene the same.
const MAX_CELLS = 20000;

function cellWidthFor(w, h) {
  const fit = Math.sqrt((w * h) / (1.45 * (scene.maxCells ?? MAX_CELLS))); // cells are 1.45 times taller than wide
  return Math.max(scene.cellWidth ?? CELL_WIDTH, Math.ceil(fit));
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.resize(w, h, Math.min(window.devicePixelRatio || 1, 2), cellWidthFor(w, h));
  scene.resize(w, h, renderer.cw, renderer.ch);
}

// Each theme with a sunset has its own setting for it, so turning it on in one doesn't
// change the others.
const sunsetFor = (s) => (s.scene === 'beach' ? s.beachSunset : s.sunset);

function buildScene() {
  scene = SCENES[settings.scene].create({
    density: settings.density,
    pads: settings.pads,
    flowers: settings.flowers,
    pond: settings.meadowPond,
    sunset: sunsetFor(settings),
    waves: settings.waves,
    snow: settings.snow,
  });
  document.body.dataset.scene = settings.scene; // lets the stylesheet adjust to the theme
  scene.setLight?.(settings.light);
  renderer.use(scene.palette, scene.tuning, scene.ground);
  resize();
  renderer.render(scene, 0);
  // Snapshot the new scene once it has settled a little, so a tab opened next starts on it.
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(saveSnapshot, 2000);
}

// Saves a small picture of the current frame for boot.js to show while the next new tab
// starts up. It's shrunk and saved as a JPEG to keep it small (about 100 KB); it's only on
// screen for a moment, so the softness doesn't show.
let snapshotTimer = 0;
function saveSnapshot() {
  try {
    const scale = Math.min(1, 960 / canvas.width);
    const small = document.createElement('canvas');
    small.width = Math.round(canvas.width * scale);
    small.height = Math.round(canvas.height * scale);
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    localStorage.setItem('asciify:snapshot', small.toDataURL('image/jpeg', 0.8));
  } catch {
    // Storage full or blocked: new tabs just start on the plain background.
  }
}

const loop = createLoop({
  fps: 30,
  update: (dt) => scene.step(dt),
  render: (elapsed) => renderer.render(scene, elapsed),
});

const clock = initClock();
const search = initSearch();
const bookmarks = initBookmarks();
const googleLinks = initGoogleLinks();
const panel = initSettings({ scenes: SCENES, onChange: saveSettings });

function applySettings(patch) {
  const prev = settings;
  settings = { ...settings, ...patch };
  if (!SCENES[settings.scene]) settings.scene = DEFAULT_SCENE;
  const changed = (key) => key in patch && patch[key] !== prev[key];
  if (changed('scene') || changed('meadowPond')) buildScene();
  else {
    if (changed('density')) scene.setDensity(settings.density);
    if (changed('light')) scene.setLight?.(settings.light);
    if (changed('pads')) scene.setPads?.(settings.pads);
    if (changed('flowers')) scene.setFlowers?.(settings.flowers);
    if (changed('sunset') || changed('beachSunset')) scene.setSunset?.(sunsetFor(settings));
    if (changed('waves')) scene.setWaves?.(settings.waves);
    if (changed('snow')) scene.setSnow?.(settings.snow);
  }
  if (changed('speed')) loop.setSpeed(settings.speed);
  clock.update(settings);
  search.update(settings);
  bookmarks.update(settings);
  googleLinks.update(settings);
  panel.show(settings);
}

// ---- start everything ----
buildScene();
applySettings({});
loop.setSpeed(settings.speed);
loop.start();
watchSettings(applySettings);

// Clicking the water (not the clock, search bar or settings) is passed to the scene:
// in the koi pond, that drops food.
window.addEventListener('pointerdown', (e) => {
  if (e.target === canvas) scene.tap(e.clientX, e.clientY);
});

// Moving the mouse anywhere over the page drags through the water.
window.addEventListener('pointermove', (e) => scene.pointer?.(e.clientX, e.clientY));

// Snapshot the latest frame whenever this tab is left: switched away from, navigated
// to a website, or closed.
window.addEventListener('pagehide', saveSnapshot);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveSnapshot();
});

// Resize after the window stops changing size for a moment.
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 150);
});
