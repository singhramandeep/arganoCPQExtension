// What My Access shows a person about their own access. Every reason is the text of access.ts, so that the page never says
// something else than the message of a refused action.

import { PERMISSION_NAMES, refusalOf, usedNow, type AccessRefusal, type AccessSite, type AccessState } from "./access.ts";
import { isReadOnly, type EnvironmentMode } from "./environments.ts";
import { READ_ONLY, READ_ONLY_REASON } from "./read-only.ts";
import { PERMISSIONS, type PermissionId } from "./service-contract.ts";

export interface MyPlace extends AccessSite {
  mode?: EnvironmentMode;
}

export interface PlaceRow {
  label: string;
  /** "Read and write", "Read-only", "No access" or what stops it. */
  level: string;
  /** Empty when nothing is stopped. */
  reasons: string[];
}

export interface PermissionRow {
  name: string;
  refusal: AccessRefusal | null;
}

const LEVEL_OF: Partial<Record<AccessRefusal["reason"], string>> = {
  minimumVersion: "Update needed",
  noAccess: "No access",
  readOnly: READ_ONLY,
  offlineProduction: "Read-only until the next contact",
};

const PERMISSION_IDS: readonly PermissionId[] = PERMISSIONS;

export const permissionRows = (state: AccessState): PermissionRow[] =>
  PERMISSION_IDS.map((permission) => ({ name: PERMISSION_NAMES[permission], refusal: refusalOf(state, { needs: [permission], site: null }) }));

export function placeRows(state: AccessState, places: readonly MyPlace[]): PlaceRow[] {
  return places.map((site) => {
    const level = refusalOf(state, { needs: [], does: "read", site }) ?? refusalOf(state, { needs: [], does: "write", site });
    // What differs here from the list of permissions, which is about every environment.
    const special = PERMISSION_IDS.flatMap((permission) => {
      const here = refusalOf(state, { needs: [permission], site });
      const everywhere = refusalOf(state, { needs: [permission], site: null });
      if (here?.reason === "permission" && everywhere === null) return [here.text];
      return here === null && everywhere?.reason === "permission" ? [`${PERMISSION_NAMES[permission]}: allowed here.`] : [];
    });
    const isReadOnlyHere = isReadOnly(site);
    const word = level === null ? undefined : LEVEL_OF[level.reason] ?? READ_ONLY;
    return {
      label: site.label,
      level: word ?? (isReadOnlyHere ? READ_ONLY : "Read and write"),
      reasons: [...(isReadOnlyHere ? [READ_ONLY_REASON] : []), ...(level === null ? [] : [level.text]), ...special],
    };
  });
}

export function limitRows(state: AccessState): [period: string, text: string][] {
  const limits = state.access?.limits;
  if (limits === undefined) return [];
  const used = usedNow(limits, state);
  const text = (count: number, limit: number | null): string => `${count.toLocaleString("en-US")} used, ${limit === null ? "no limit" : `limit ${limit.toLocaleString("en-US")}`}`;
  return [["Today (UTC)", text(used.day, limits.day)], ["This month (UTC)", text(used.month, limits.month)]];
}

function age(ms: number): string {
  const [count, word] = ms < 3_600_000 ? [Math.round(ms / 60_000), "minute"] : ms < 172_800_000 ? [Math.round(ms / 3_600_000), "hour"] : [Math.round(ms / 86_400_000), "day"];
  return `${count} ${word}${count === 1 ? "" : "s"} ago`;
}

/** How old the access on the page is. */
export function contactText({ access, lastContactAt, now }: AccessState): string {
  if (access === null || lastContactAt === null) return "This computer had no contact with the access service yet. Until then everything is allowed, except changes on production after 24 hours.";
  const ms = now - Date.parse(lastContactAt);
  return ms < 120_000 ? "Up to date." : `Last contact with the access service: ${age(ms)}. This access stays until the next contact.`;
}
