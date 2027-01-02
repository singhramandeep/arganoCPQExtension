/** A small glob matcher (`*`, `**`, `?`, `{a,b}`, `[a-z]`), enough to tell whether a search glob can reach one file name. */
export function globToRegExp(glob: string): RegExp {
  let source = "";
  let depth = 0;
  const g = glob.replace(/\\/g, "/");
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      i++;
      if (g[i + 1] === "/") {
        i++;
        source += "(?:.*/)?";
      } else source += ".*";
    } else if (c === "*") source += "[^/]*";
    else if (c === "?") source += "[^/]";
    else if (c === "{") {
      depth++;
      source += "(?:";
    } else if (c === "}" && depth > 0) {
      depth--;
      source += ")";
    } else if (c === "," && depth > 0) source += "|";
    else if (c === "[" && /^\[!?[\w-]+\]/.test(g.slice(i))) {
      const close = g.indexOf("]", i);
      source += g.slice(i, close + 1).replace("[!", "[^").replace(/-(?=\])/, "\\-");
      i = close;
    }
    else source += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "i");
}
