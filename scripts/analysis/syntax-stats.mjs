import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync("resources/examples.json", "utf8"));
const ops = new Map();
let tokens = 0;
const odd = [];
for (const [idx, e] of data.examples.entries()) {
  // strip strings and comments
  let s = e.code, out = "", i = 0;
  while (i < s.length) {
    const c = s[i], n = s[i+1];
    if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") i++; }
    else if (c === "/" && n === "*") { i = s.indexOf("*/", i+2); i = i < 0 ? s.length : i+2; out += " "; }
    else if (c === '"') { i++; while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1; i++; out += '""'; }
    else { out += c; i++; }
  }
  for (const m of out.matchAll(/[^A-Za-z0-9_\s"]+/g)) { ops.set(m[0], (ops.get(m[0]) ?? 0) + 1); }
  if (/'/.test(out)) odd.push([idx, "single-quote"]);
  if (/<[a-z]+>/i.test(out)) odd.push([idx, "angle-generic"]);
  if (/\bif\s*\([^)]*\)\s*[^{\s]/.test(out) && /\bif\s*\([^)]*\)\s*(?!\{)\S/.test(out)) odd.push([idx, "braceless-if?"]);
}
console.log([...ops.entries()].sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${JSON.stringify(k)}:${v}`).join("  "));
console.log(odd.slice(0,15));
console.log(odd.length);
