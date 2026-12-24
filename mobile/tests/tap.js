(() => {
  if (location.hostname !== "w.soundcloud.com" || window.tap) return;
  const listen = node => {
    const ear = node.context.createAnalyser();
    ear.fftSize = 32768;
    ear.smoothingTimeConstant = 0;
    node.connect(ear);
    return ear;
  };
  const tap = window.tap = { song: null, after: null };
  const { createMediaElementSource } = AudioContext.prototype;
  AudioContext.prototype.createMediaElementSource = function (element) {
    const node = createMediaElementSource.call(this, element);
    tap.song = listen(node);
    return node;
  };
  window.BiquadFilterNode = new Proxy(window.BiquadFilterNode, {
    construct(target, args) {
      const node = Reflect.construct(target, args);
      if (args[1].type === "highshelf") tap.after = listen(node);
      return node;
    }
  });
  tap.change = async (tones, seconds) => {
    const { song, after } = tap;
    const step = song.context.sampleRate / song.fftSize;
    const bins = new Float32Array(song.frequencyBinCount);
    const power = [song, after].map(() => tones.map(() => 0));
    const end = performance.now() + seconds * 1000;
    while (performance.now() < end) {
      await new Promise(done => setTimeout(done, 60));
      [song, after].forEach((ear, side) => {
        ear.getFloatFrequencyData(bins);
        tones.forEach((tone, i) => {
          const from = Math.max(1, Math.round(tone / 1.09 / step));
          const to = Math.max(from, Math.round(tone * 1.09 / step));
          for (let bin = from; bin <= to; bin++) power[side][i] += 10 ** (bins[bin] / 10);
        });
      });
    }
    return tones.map((_, i) => 10 * Math.log10(power[1][i] / power[0][i]));
  };
})();
