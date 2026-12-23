"use strict";

(() => {
  const port = window.visualViewport;
  if (!port) return;
  const root = document.documentElement;
  const LEAST = 120;

  port.addEventListener("resize", () => {
    const covered = port.scale > 1.01 ? 0 : Math.round(Math.max(innerHeight, root.clientHeight) - port.height);
    const typing = covered > LEAST;
    root.style.setProperty("--keys", typing ? `${covered}px` : "0px");
    document.body.classList.toggle("typing", typing);
    if (!typing || !Crystal.phone.small()) return;
    scrollTo(0, 0);
    document.activeElement?.scrollIntoView({ block: "nearest" });
  });
})();
