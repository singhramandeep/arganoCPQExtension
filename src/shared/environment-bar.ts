// What the environment item in the bottom bar shows. The client only draws it.

import { placeTitle, withProdMark } from "./environment-tags.ts";
import { withMode } from "./read-only.ts";
import type { EnvironmentPlace } from "./environments.ts";

export interface EnvironmentBarInput {
  /** The environment of the open Script; null without one. */
  open: (EnvironmentPlace & { url: string }) | null;
  /** The workspace has a BML file. */
  hasBml: boolean;
  hasCustomers: boolean;
}

export interface EnvironmentBarItem {
  text: string;
  tooltip: string;
  /** Production: the item is red. */
  prod: boolean;
}

const CLICK = "Click to manage environments";

/** Null hides the item: the project has nothing to do with BML. */
export function environmentBarItem({ open, hasBml, hasCustomers }: EnvironmentBarInput): EnvironmentBarItem | null {
  if (open !== null) {
    const prod = open.type === "prod";
    const title = placeTitle(open);
    return { text: `$(server-environment) ${open.customer} / ${withMode(withProdMark(title, prod), open)}`, tooltip: `${open.url}\n${CLICK}`, prod };
  }
  return hasBml || hasCustomers ? { text: "$(server-environment) CPQ Workbench", tooltip: CLICK, prod: false } : null;
}
