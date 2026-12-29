'use strict';
// Keeps the phone's screen on. The browser's own feature requires https, so on
// the home network NoSleep plays a silent, invisible video instead. It has to start
// from a tap, so we try on every tap until it works.
const noSleep = new NoSleep();
let awake = false;
function keepAwake() {
  if (awake) return;
  awake = true;
  noSleep.enable().catch(() => { awake = false; });
}
for (const type of ['touchend', 'click']) document.addEventListener(type, keepAwake, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) awake = false; else keepAwake(); });
