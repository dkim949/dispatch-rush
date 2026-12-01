// Dispatch Rush audio: short SFX and a calm background loop.
// Browsers block autoplay, so nothing plays until the first user gesture
// (unlock). Mute state is remembered. Missing files fail silently.
(() => {
'use strict';
const BASE = 'assets/audio/';
// Ogg Vorbis everywhere it plays; AAC (.m4a) fallback for browsers without it.
const EXT = (() => { try { return new Audio().canPlayType('audio/ogg; codecs="vorbis"') ? '.ogg' : '.m4a'; } catch { return '.ogg'; } })();
const SFX = ['click', 'up', 'down', 'select', 'ontime', 'late', 'early', 'miss', 'surge', 'upgrade', 'clear', 'win', 'lose'];
const VOLUME = { click: .35, up: .35, down: .35, select: .5, ontime: .45, late: .45, early: .35, miss: .5, surge: .5, upgrade: .6, clear: .6, win: .7, lose: .6 };
const MUSIC = BASE + 'bgm' + EXT, MUSIC_VOLUME = .3;
let muted = false, unlocked = false, music = null;
try { muted = localStorage.getItem('dispatch-rush:muted') === '1'; } catch {}
const pool = {};
function clip(name) {
  if (!SFX.includes(name)) return null;
  pool[name] ??= [];
  let a = pool[name].find(x => x.paused || x.ended);
  if (!a && pool[name].length < 4) { a = new Audio(BASE + name + EXT); a.preload = 'auto'; pool[name].push(a); }
  return a;
}
function play(name) {
  if (muted || !unlocked) return;
  const a = clip(name); if (!a) return;
  try { a.currentTime = 0; a.volume = VOLUME[name] ?? .5; a.play().catch(() => {}); } catch {}
}
function startMusic() {
  if (muted || !unlocked) return;
  if (!music) { music = new Audio(MUSIC); music.loop = true; music.volume = MUSIC_VOLUME; }
  music.play().catch(() => {});
}
function unlock() { if (unlocked) return; unlocked = true; startMusic(); }
function toggle() {
  muted = !muted;
  try { localStorage.setItem('dispatch-rush:muted', muted ? '1' : '0'); } catch {}
  if (muted) music?.pause(); else startMusic();
}
window.RushAudio = { play, unlock, toggle, get muted() { return muted; }, get unlocked() { return unlocked; }, get musicPlaying() { return !!music && !music.paused; } };
})();
