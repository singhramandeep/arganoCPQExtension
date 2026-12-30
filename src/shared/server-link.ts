// The link that opens a library's page on the CPQ server. It is built from the settings and the script's folder; nothing here calls CPQ.

import { setupStepTitle } from "./environment-setup.ts";
import { environmentTitle } from "./environment-tags.ts";
import { commerceProcessesOf, DEFAULT_COMMERCE_PROCESS, environmentPlatform, isSecureCpqUrl } from "./environments.ts";
import type { Environment } from "./environments.ts";
import type { ScriptTarget } from "./pathing.ts";
import type { ServerPresence } from "./script-status.ts";
import { isSameProcess } from "./selected-processes.ts";

export type ServerLink = { url: string; label: string } | { reason: string };

const PAGE_PATHS = {
  fusion: "/fscmUI/redwood/cx-cpq/application/container/bml/bml-edit",
  standalone: "/cpq/redwood/vp/cx-cpq/application/container/bml/bml-edit",
} as const;

/** The address of the library's page; null when the environment's URL is not a secure one. */
export function serverPageUrl(environment: Environment, target: ScriptTarget): string | null {
  if (!isSecureCpqUrl(environment.url)) return null;
  const page = `${new URL(environment.url).origin}${PAGE_PATHS[environmentPlatform(environment)]}`;
  const name = encodeURIComponent(target.varName);
  if (target.kind === "util" || target.process === null) return `${page}?mode=edit&name=${name}`;
  const { process } = target;
  const saved = commerceProcessesOf(environment).find((p) => isSameProcess(p.processVarName, process));
  const document = encodeURIComponent((saved ?? DEFAULT_COMMERCE_PROCESS).transactionVarName);
  return `${page}?document=${document}&mode=edit&name=${name}&process=${encodeURIComponent(process)}&type=commerce`;
}

/** The link to show, or the reason why there is none. */
export function serverLink(environment: Environment, target: ScriptTarget, presence: ServerPresence): ServerLink {
  if (presence === "absent") return { reason: "Not on CPQ yet. Save or deploy it to get a link." };
  if (presence === "unknown") return { reason: `Not known whether this is on CPQ. Run ${setupStepTitle("downloadEnvironment")}.` };
  const url = serverPageUrl(environment, target);
  if (url === null) return { reason: "No link: the environment's URL must start with https://." };
  return { url, label: `Open on CPQ Server (${environmentTitle(environment)}${environment.type === "prod" ? ", production" : ""})` };
}
