(() => {
  const say = text => fetch("/log", { method: "POST", body: "chime " + text, keepalive: true }).catch(() => {});
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    constructor(...args) {
      super(...args);
      say("made " + this.state);
      this.addEventListener("statechange", () => say("is " + this.state));
    }
  };
  setInterval(() => { if (window.Crystal?.chime) say(`ring ${Crystal.chime.ring("message")} hidden ${document.hidden}`); }, 20000);
})();
