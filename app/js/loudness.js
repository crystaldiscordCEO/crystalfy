"use strict";

window.CRYSTALFY_LOUDNESS = (() => {
  const MOST = 2;
  const inside = (x, top) => Math.max(0, Math.min(top, x));
  return {
    MOST,
    gain: level => (inside(level, MOST) / MOST) ** 4,
    level: gain => MOST * inside(gain, 1) ** 0.25
  };
})();
