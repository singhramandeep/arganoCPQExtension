// The forms at the right side. Each is saved as a whole; the names of the fields are those that main.ts reads.

import { levelDecision, PERMISSION_NAMES } from "../../src/shared/access.ts";
import { ACCESS_LEVELS, PERMISSIONS, type AccessLevel } from "../../src/shared/service-contract.ts";
import { html, type Html } from "./html.ts";
import { accessOf, audienceOf, decidedBy, LEVEL_NAMES, personName, personTitle, ruleOf, siteOf, SITE_TYPES, targetName, type ConsoleData, type Target } from "./model.ts";
import { button, choices, field, option, segment, sidePanel } from "./parts.ts";
import { targetKey, targetOptions, type Panel } from "./view.ts";

export const LEVEL_TEXTS: Readonly<Record<AccessLevel, string>> = {
  noAccess: "Cannot use the environment from the extension", readOnly: "Can download, search and validate", readWrite: "Can also save and deploy",
};
const VERSION_PATTERN = "[0-9]+\\.[0-9]+\\.[0-9]+";

export const placeOf = (data: ConsoleData, host: string | null): string => {
  if (host === null) return "All environments";
  const site = siteOf(data, host);
  return site.customer === host ? host : `${site.customer}${site.type === null ? "" : ` ${site.type}`}, ${host}`;
};

function rulePanel(data: ConsoleData, { target, host }: Extract<Panel, { kind: "rule" }>): Html {
  const rule = ruleOf(data.state, target, host);
  // What counts when this rule says nothing about the level.
  const others: ConsoleData = { ...data, state: { ...data.state, rules: data.state.rules.filter((one) => one !== rule) } };
  const without = levelDecision(accessOf(others, target), host);
  const levels = [{ value: "", label: "Not set", text: `Then: ${LEVEL_NAMES[without.value]} (${decidedBy(without)})` }, ...ACCESS_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level], text: LEVEL_TEXTS[level] }))];
  const body = html`${choices("level", "Access", levels, rule?.level ?? "")}<fieldset class="features"><legend>Features</legend>${PERMISSIONS.map((one) => segment(one, PERMISSION_NAMES[one], [{ value: "", label: "Not set" }, { value: "yes", label: "Allow" }, { value: "no", label: "Block" }], rule?.permissions[one] === undefined ? "" : rule.permissions[one] ? "yes" : "no"))}</fieldset>
<p class="note">The first rule that says something counts: person, then group, then everyone; and in each the one for this environment before the one for all environments.</p>`;
  return sidePanel(targetName(data, target), placeOf(data, host), "rule", { target: targetKey(target), host: host ?? "" }, body, "Save access");
}

function sitePanel(data: ConsoleData, host: string | null): Html {
  const site = host === null ? null : siteOf(data, host);
  const address = host === null && field("Address", html`<input name="host" placeholder="acme.bigmachines.com" required>`, "Sites also appear by themselves after someone used them.");
  const types = SITE_TYPES.map((type) => ({ value: type, label: type === "other" ? "Other" : type }));
  const body = html`${address}${field("Customer", html`<input name="customer" maxlength="200" list="customers" value="${site !== null && site.customer !== site.host && site.customer}">`, site === null || site.isSet ? "" : "This name was used most. Save it to keep it.")}<datalist id="customers">${[...new Set(data.state.sites.filter((one) => one.customer !== one.host).map(({ customer }) => customer))].map((name) => html`<option value="${name}"></option>`)}</datalist>${choices("type", "Type", [{ value: "", label: "Not set" }, ...types], site?.type ?? "")}
<p class="note">The dashboard uses the name and the type, also for work that was done before. Sites with the same customer name are added up.</p>`;
  return sidePanel(host === null ? "Add a site" : site?.customer ?? host, host ?? "A site that nobody used yet", "site", { host: host ?? "" }, body, host === null ? "Add site" : "Save site");
}

function groupPanel(data: ConsoleData, id: string | null): Html {
  const name = data.state.groups.find((group) => group.id === id)?.name ?? "";
  const people = id === null ? [] : audienceOf(data, { who: "group", id });
  const body = html`${field("Name", html`<input name="name" maxlength="100" required value="${name}">`)}<h3>People</h3><p>${people.length === 0 ? "Nobody yet." : people.map(personTitle).join(", ")}</p><p class="note">A person is in at most one group. Change it on the page of the person.</p>`;
  return sidePanel(id === null ? "New group" : name, id === null ? "For rules, limits and messages" : `${people.length} ${people.length === 1 ? "person" : "people"}`, "group", id === null ? {} : { id }, body, id === null ? "Add group" : "Save name", id === null ? html`` : button("Delete", "deleteGroup", { id, name }, "btn danger"));
}

function limitPanel(data: ConsoleData, target: Target): Html {
  const limit = data.state.limits.find(({ who, id }) => who === target.who && id === target.id);
  const count = (name: "day" | "month", label: string): Html => field(label, html`<input name="${name}" type="number" min="0" max="1000000" value="${limit?.[name] ?? ""}" placeholder="No limit">`);
  const body = html`<div class="two">${count("day", "Each day")}${count("month", "Each month")}</div><p class="note">A generation is one answer of an AI button, or one request to an assistant that changes BML files. The limit is for each person. The limit of a person counts before the one of the group, and that one before everyone's. 0 allows none. Days and months start at midnight IST.</p>`;
  return sidePanel("AI limit", targetName(data, target), "limit", { target: targetKey(target) }, body, "Save limit");
}

function personGroupPanel(data: ConsoleData, id: string): Html {
  const person = data.people.find((one) => one.id === id);
  const body = choices("groupId", "Group", [{ value: "", label: "No group" }, ...data.state.groups.map((group) => ({ value: group.id, label: group.name }))], person?.groupId ?? "");
  return sidePanel("Change group", personTitle(person), "person", { id }, body, "Save group");
}

function mergePanel(data: ConsoleData, id: string): Html {
  const person = data.people.find((one) => one.id === id);
  const others = data.people.filter((one) => one.id !== id).sort((a, b) => personTitle(a).localeCompare(personTitle(b)));
  const body = html`${field("The same person as", html`<select name="into" required><option value="">Choose a person</option>${others.map((other) => option(other.id, personTitle(other), person?.maybeKnown[0] ?? ""))}</select>`)}<p class="note">All computers and activity go to that person. The rules, the limit and the group of ${personName(person)} are deleted.</p>`;
  return sidePanel("Merge", personTitle(person), "merge", { id }, body, "Merge into that person");
}

function messagePanel(data: ConsoleData): Html {
  const body = html`${field("To", html`<select name="target">${targetOptions(data, "everyone:")}</select>`)}${choices("kind", "Kind", [{ value: "important", label: "Important", text: "A row in the CPQ Explorer, and one notification" }, { value: "info", label: "Info", text: "Only a row in the CPQ Explorer, without a notification" }], "important")}
${field("Title", html`<input name="title" maxlength="100" required>`)}${field("Text", html`<textarea name="text" maxlength="2000" rows="4" required></textarea>`)}${field("Link (optional)", html`<input name="link" type="url" pattern="https://.*" placeholder="https://">`)}${field("Ends (IST, optional)", html`<input name="endsAt" type="datetime-local">`)}<p class="note">A message is plain text. It cannot be changed after it was sent; delete it and send another.</p>`;
  return sidePanel("New message", "Open windows show it within a minute", "message", {}, body, "Send message");
}

function switchPanel({ permission }: Extract<Panel, { kind: "switch" }>): Html {
  const version = (name: string, label: string, example: string): Html => field(label, html`<input name="${name}" pattern="${VERSION_PATTERN}" placeholder="${example}">`);
  const body = html`${field("Reason that the user sees", html`<input name="reason" maxlength="200" required>`)}<div class="two">${version("fromVersion", "From version (optional)", "0.1.129")}${version("toVersion", "To version (optional)", "0.1.130")}</div><p class="note">Without versions it is off in all of them. It is off for everyone, also for people who are allowed to use it.</p>`;
  return sidePanel("Switch off", PERMISSION_NAMES[permission], "switch", { permission }, body, "Switch off for everyone");
}

export function panelOf(data: ConsoleData, panel: Panel): Html {
  switch (panel.kind) {
    case "rule": return rulePanel(data, panel);
    case "site": return sitePanel(data, panel.host);
    case "group": return groupPanel(data, panel.id);
    case "limit": return limitPanel(data, panel.target);
    case "person": return personGroupPanel(data, panel.id);
    case "merge": return mergePanel(data, panel.id);
    case "message": return messagePanel(data);
    case "switch": return switchPanel(panel);
  }
}
