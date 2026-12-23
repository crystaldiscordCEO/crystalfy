window.SILENT = [];
window.Audio = new Proxy(window.Audio, {
  construct(make, args) {
    const made = Reflect.construct(make, args);
    if (String(args[0]).includes("silence")) window.SILENT.push(made);
    return made;
  }
});
