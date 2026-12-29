import fs from "node:fs";

export const RUSSIAN = /[а-яё]/i;
const SPOKEN = /\b(?:title|placeholder|aria-label|alt|label|value|content)="([^"]*)"/g;
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|do))\s*$/;
const SIGNS = { "&nbsp;": "\u00a0", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

export const literals = source => {
  const found = [];
  let at = 0;
  const open = () => {
    if (at < source.length) return true;
    throw new Error("The text ends inside a string");
  };

  const escaped = () => {
    const sign = source[++at];
    if (sign === "u") {
      const [all, wide, short] = /^u(?:\{([\da-f]+)\}|([\da-f]{4}))/i.exec(source.slice(at, at + 12));
      at += all.length - 1;
      return String.fromCodePoint(parseInt(wide || short, 16));
    }
    if (sign === "x") { at += 2; return String.fromCharCode(parseInt(source.slice(at - 1, at + 1), 16)); }
    return sign === "\n" ? "" : ESCAPES[sign] ?? sign;
  };
  const string = quote => {
    let text = "";
    for (at++; open() && source[at] !== quote; at++) text += source[at] === "\\" ? escaped() : source[at];
    at++;
    return text;
  };
  const template = () => {
    const parts = [""];
    for (at++; open() && source[at] !== "`"; at++) {
      if (source[at] === "$" && source[at + 1] === "{") {
        const from = at += 2;
        code("}");
        parts.push({ code: source.slice(from, at) }, "");
      } else parts[parts.length - 1] += source[at] === "\\" ? escaped() : source[at];
    }
    at++;
    return parts;
  };
  const regex = () => {
    let inside = false;
    for (at++; open() && (inside || source[at] !== "/"); at++) {
      if (source[at] === "\\") at++;
      else if (source[at] === "[") inside = true;
      else if (source[at] === "]") inside = false;
    }
    at++;
  };
  const code = end => {
    let depth = 0;
    let before = "";
    while (at < source.length) {
      const sign = source[at];
      if (!depth && sign === end) return;
      if (sign === '"' || sign === "'") { found.push([string(sign)]); before = "x"; continue; }
      if (sign === "`") {
        const slot = found.push(null) - 1;
        found[slot] = template();
        before = "x";
        continue;
      }
      if (sign === "/" && source[at + 1] === "/") { at = source.indexOf("\n", at); if (at < 0) return; continue; }
      if (sign === "/" && source[at + 1] === "*") { at = source.indexOf("*/", at) + 2; continue; }
      if (sign === "/" && BEFORE_REGEX.test(before)) { regex(); before = "x"; continue; }
      if (sign === "{") depth++;
      if (sign === "}") depth--;
      if (!/\s/.test(sign)) before = (before + sign).slice(-12);
      else if (/\w$/.test(before)) before += " ";
      if (sign !== " ") before = before.trimEnd();
      at++;
    }
  };
  code("");
  return found;
};

const spoken = html => {
  const list = [];
  const say = text => {
    const plain = text.replace(/&(?:nbsp|quot|#39|lt|gt|amp);/g, x => SIGNS[x]).replace(/[ \n\t\r]+/g, " ").trim();
    let names = 0;
    if (RUSSIAN.test(plain)) list.push(plain.replace(/\u0001/g, () => `{${String.fromCharCode(97 + names++)}}`));
  };
  const outside = html.replace(/<[^<>]*>/g, tag => {
    for (const [, text] of tag.matchAll(SPOKEN)) say(text);
    return "\u0002";
  });
  outside.split("\u0002").forEach(say);
  return list;
};

export const phrases = (source, page = false) => {
  if (page) return spoken(source.replace(/<(script|style)[\s\S]*?<\/\1>/g, ""));
  return literals(source).flatMap(parts => spoken(parts.map(part => (typeof part === "string" ? part : /<\/?[a-z]/.test(part.code) ? "\u0002" : "\u0001")).join("")));
};

export const everything = root => {
  const read = path => fs.readFileSync(new URL(path, root), "utf8");
  const all = new Map();
  const add = (file, list) => list.forEach(text => { if (!all.has(text)) all.set(text, file); });
  for (const page of ["index.html", "island.html"]) add(page, phrases(read(`app/${page}`), true));
  for (const folder of ["app/js/", "app/plugins/"]) {
    for (const file of fs.readdirSync(new URL(folder, root)).sort()) {
      if (file.endsWith(".js") && file !== "english.js") add(file, phrases(read(folder + file)));
    }
  }
  return all;
};
