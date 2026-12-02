// Loads the browser-style modules in dependency order so tests can use globalThis.ELM.
const path = require('path');
const root = path.join(__dirname, '..', 'js');
const files = ['compat', 'music/stations', 'music/stream', 'audio', 'bdf', 'framebuffer', 'textlayout', 'nas', 'data', 'perf', 'catalog', 'settings', 'settingsmodel', 'pickers', 'scheduler', 'net', 'exif', 'media', 'zones', 'util', 'icons', 'cities', 'context', 'keys',
  'widgets/clock', 'widgets/tetris', 'widgets/worldclock', 'widgets/countdown', 'widgets/rates', 'widgets/forecast', 'widgets/sports', 'widgets/phrases', 'widgets/word', 'widgets/pixelart', 'widgets/matrixrain', 'widgets/fireplace', 'widgets/aquarium', 'widgets/fireworks', 'widgets/plasma', 'widgets/life', 'widgets/starfield', 'widgets/visualizer', 'widgets/navidad/lib', 'widgets/navidad/scenes-a', 'widgets/navidad/scenes-b', 'widgets/navidad/scenes-c', 'widgets/navidad', 'widgets/nasmedia', 'widgets/fotos', 'widgets/videos', 'widgets/news'];
files.forEach(f => require(path.join(root, f + '.js')));
// dev-time music data (used by tools/render-music.js; not shipped in the app scripts)
require(path.join(__dirname, '..', 'tools', 'music', 'theory.js'));
require(path.join(__dirname, '..', 'tools', 'music', 'carols.js'));
module.exports = global.ELM;
