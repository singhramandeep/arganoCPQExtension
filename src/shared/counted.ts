// How the pages, the Explorer and the reports write a number of things.

/** `1 script`, `12,480 lines`, `2 queries` */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

export const queryCount = (n: number): string => counted(n, "query", "queries");
