'use strict';
// Håller mobilens skärm tänd. Webbläsarens egen funktion kräver https, så på
// hemmanätet spelar NoSleep en tyst, osynlig film i stället. Det måste starta
// av ett tryck, så vi försöker vid varje tryck tills det fungerar.
const noSleep = new NoSleep();
let awake = false;
function keepAwake() {
  if (awake) return;
  awake = true;
  noSleep.enable().catch(() => { awake = false; });
}
for (const type of ['touchend', 'click']) document.addEventListener(type, keepAwake, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) awake = false; else keepAwake(); });
