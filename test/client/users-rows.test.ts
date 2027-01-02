// The rows of the CPQ users and user groups in the CPQ Explorer (decisions 31 to 33 and 36, acceptance K). Everybody is made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import type { TreeItem } from "vscode";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";
import { output, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import type { BmlTreeNode } from "../../src/client/bml-tree-view.ts";
import type { RowView } from "../../src/client/select-row.ts";
import type { Customer } from "../../src/shared/environments.ts";
import { groupKey, linkGroups, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { UserReferenceSearches } = await import("../../src/client/user-reference-searches.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { UserRows } = await import("../../src/client/users-rows.ts");
const { personSelector } = await import("../../src/client/select-person.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const PLACE = { customerName: "Acme", environmentName: "DEV" };
const resources = fileURLToPath(new URL("../../resources", import.meta.url));
const service = new EnvironmentService({ get: async () => "secret" } as never, output);

const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });
const person = (login: string, lastName: string, more: object = {}): object => ({ login, firstName: "P", lastName, status: coded(1, "Active"), type: coded("FULL", "FullAccess"), groups: { items: [] }, ...more });
const member = (...names: string[]): object => ({ groups: { items: names.map((variableName) => ({ variableName, label: variableName })) } });
const group = (variableName: string, label = variableName): object => ({ variableName, label, company: { loginName: "_host" }, type: coded(0, "Sales"), status: coded(1, "Active") });

function dataOf(people: object[], groupList: object[] = [group("salesEast", "Sales East"), group("empty", "Empty")]): UsersAndGroups {
  const groups = groupList.map((raw) => readGroup(raw, null)!);
  return { version: 1, fetchedAt: "2027-01-01T10:00:00.000Z", fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users: linkGroups(people.map((raw) => readUser(raw, "_host")!), groups), groups };
}
const many = (count: number, more: object = {}): object[] => Array.from({ length: count }, (_, i) => person(`u${i}`, `Person ${String(i).padStart(4, "0")}`, more));
const keyOfUser = (login: string): string => userKey({ company: "_host", login });
const keyOfGroup = (variableName: string): string => groupKey({ company: "_host", variableName });

let store: InstanceType<typeof UsersStore>;
let references: InstanceType<typeof UserReferenceSearches>;
let tree: InstanceType<typeof BmlTreeDataProvider>;

const setType = (type: "prod" | "non-prod"): Promise<unknown> =>
  service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type, url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]) as Promise<unknown>;

beforeEach(async () => {
  reset();
  await setType("non-prod");
  const saved = new Map<string, unknown>();
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) } as never;
  store = new UsersStore({ service, state, output, readSummary: () => null });
  references = new UserReferenceSearches({ service, users: store, output });
  tree = new BmlTreeDataProvider(service, output, resources, { shownStatus: async () => null }, noTasks, noSearches, undefined, new UserRows({ service, users: store, references }));
});

const environmentRow = (): BmlTreeNode => tree.getChildren(tree.getChildren()[0])[0];
const topRows = (): BmlTreeNode[] => tree.getChildren(environmentRow()).slice(-2);
const groupsTop = (): BmlTreeNode => topRows()[0];
const usersTop = (): BmlTreeNode => topRows()[1];
const itemOf = (node: BmlTreeNode): Promise<TreeItem> => tree.getTreeItem(node);
const find = (rows: BmlTreeNode[], label: string): BmlTreeNode => rows.find((row) => row.label === label) ?? assert.fail(`${label} is missing`);

test("before the first fetch both rows say so, name the step, and have nothing to open or delete", async () => {
  assert.deepEqual(topRows().map(({ label }) => label), ["User Groups", "Users"]);
  for (const row of topRows()) {
    const item = await itemOf(row);
    assert.equal(item.description, "Not fetched. Step 9: Get Users and Groups");
    assert.equal(item.collapsibleState, 0);
    assert.doesNotMatch(item.contextValue ?? "", /^(usersGroup|userGroupsGroup)$/);
  }
});

test("production without stored data says that nothing was fetched since VS Code started, and with the tick only that nothing was", async () => {
  await setType("prod");
  for (const row of topRows()) {
    assert.equal(row.description, "Not fetched since VS Code started");
    assert.match(row.tooltip ?? "", /Step 9: Get Users and Groups/);
  }
  await store.save(DEV, dataOf(many(1)));
  assert.deepEqual(topRows().map(({ label }) => label), ["User Groups (2)", "Users (1)"]);
  await store.remove(DEV);
  await store.setKeepProduction(DEV, true);
  assert.match(usersTop().description ?? "", /^Not fetched\. Step 9/);
});

test("a damaged file is not called 'not fetched', and can be deleted", async () => {
  write("users-and-groups/users-and-groups.json", "{");
  for (const row of topRows()) assert.match(row.description ?? "", /^Damaged file/);
  assert.deepEqual(await Promise.all(topRows().map(async (row) => (await itemOf(row)).contextValue)), ["userGroupsGroup", "usersGroup"]);
});

test("the two rows are at the bottom with their numbers, and open their tab", async () => {
  await store.save(DEV, dataOf([...many(2), person("old", "Old", { type: coded("SALES", "SalesAgent") })]));
  assert.deepEqual(topRows().map(({ label }) => label), ["User Groups (2)", "Users (3)"]);
  const items = await Promise.all(topRows().map(itemOf));
  assert.deepEqual(items.map(({ contextValue }) => contextValue), ["userGroupsGroup", "usersGroup"]);
  assert.deepEqual(items.map(({ command }) => command?.arguments), [[{ ...PLACE, target: { tab: "groups" } }], [{ ...PLACE, target: { tab: "users" } }]]);
  assert.deepEqual(items.map(({ command }) => command?.command), ["argano.bml.showUsersAndGroups", "argano.bml.showUsersAndGroups"]);
});

test("users are below their type by name, with the login; a missing type is 'Not known'", async () => {
  await store.save(DEV, dataOf([person("zed", "Brown"), person("amy", "Adams"), person("sal", "Sales", { type: coded("SALES", "SalesAgent") }), person("odd", "Odd", { type: undefined })]));
  const types = tree.getChildren(usersTop());
  assert.deepEqual(types.map(({ label }) => label), ["FullAccess (2)", "SalesAgent (1)", "Not known (1)"]);
  assert.deepEqual(tree.getChildren(types[0]).map(({ label, description }) => [label, description]), [["Adams, P", "amy"], ["Brown, P", "zed"]]);
  const item = await itemOf(tree.getChildren(types[0])[0]);
  assert.deepEqual(item.command?.arguments, [{ ...PLACE, target: { user: keyOfUser("amy") } }]);
});

test("an inactive user is grey and the tooltip says it; a status that is not known is not inactive", async () => {
  await store.save(DEV, dataOf([person("a", "A"), person("b", "B", { status: coded(0, "Locked") }), person("c", "C", { status: undefined })]));
  const [active, inactive, unknown] = await Promise.all(tree.getChildren(tree.getChildren(usersTop())[0]).map(itemOf));
  const greyOf = (item: TreeItem): string | undefined => (item.iconPath as { color?: { id: string } }).color?.id;
  assert.deepEqual([active, inactive, unknown].map(greyOf), [undefined, "disabledForeground", undefined]);
  assert.deepEqual([active, inactive, unknown].map(({ resourceUri }) => resourceUri !== undefined), [false, true, false]);
  assert.match(String(inactive.tooltip), /Status: Inactive \(Locked\)/);
  assert.match(String(unknown.tooltip), /Status: Not known/);
  assert.doesNotMatch(String(unknown.tooltip) + String(active.tooltip), /inactive/i);
  assert.deepEqual([active, inactive, unknown].map(({ contextValue }) => contextValue), ["cpqUserActive", "cpqUserInactive", "cpqUserStatusNotKnown"]);
});

test("a user row has the key for the actions on a user, and nothing of the person in its ID or its resource", async () => {
  await store.save(DEV, dataOf([person("jjones", "Jones", { status: coded(0, "Inactive") })]));
  const row = tree.getChildren(tree.getChildren(usersTop())[0])[0];
  assert.deepEqual([row.customerName, row.environmentName, row.userKey], ["Acme", "DEV", keyOfUser("jjones")]);
  const { id, resourceUri } = await itemOf(row);
  assert.ok(id);
  assert.doesNotMatch(`${id} ${String(resourceUri)}`, /jones/i);
});

test("a group row has its number of users and a mark when BML uses it, without starting a search", async () => {
  write(script("alpha", "one"), 'return find(_system_user_groups, "salesEast");');
  await store.save(DEV, dataOf([person("a", "A", member("salesEast"))]));
  const rows = (): BmlTreeNode[] => tree.getChildren(groupsTop());
  assert.deepEqual(rows().map(({ label, description }) => [label, description]), [["Empty", "0 users"], ["Sales East", "1 user"]]);
  assert.match(find(rows(), "Sales East").tooltip ?? "", /BML: not searched yet/);
  assert.equal(references.stateOf(DEV), null, "drawing the rows searches nothing");
  await references.start(DEV);
  assert.deepEqual(rows().map(({ description }) => description), ["0 users", "1 user · Used in BML"]);
  assert.match(find(rows(), "Empty").tooltip ?? "", /No reference found/);
  const item = await itemOf(find(rows(), "Sales East"));
  assert.deepEqual(item.command?.arguments, [{ ...PLACE, target: { group: keyOfGroup("salesEast") } }]);
});

test("the number of users is 'at least' when the groups of a user are not known", async () => {
  await store.save(DEV, dataOf([person("a", "A", member("salesEast")), person("b", "B", { groups: undefined })]));
  assert.equal(find(tree.getChildren(groupsTop()), "Sales East").description, "at least 1 user");
});

test("names from CPQ are plain text, in one line", async () => {
  await store.save(DEV, dataOf([person("x", "<b>x</b>\n[y](command:z)")], [group("g", "a\nStatus: fake")]));
  const user = await itemOf(tree.getChildren(tree.getChildren(usersTop())[0])[0]);
  const named = await itemOf(tree.getChildren(groupsTop())[0]);
  for (const { tooltip, label } of [user, named]) {
    assert.equal(typeof tooltip, "string", "a string is never read as Markdown");
    assert.doesNotMatch(String(label), /\n/);
  }
  assert.match(String(user.tooltip), /^<b>x<\/b> \[y\]\(command:z\), P\n/);
  assert.match(String(named.tooltip), /^a Status: fake\n/);
});

test("a list has 200 rows and then Search all..., which opens the page with that filter", async () => {
  await store.save(DEV, dataOf([...many(205), person("s", "S", { type: coded("SALES", "SalesAgent") })], Array.from({ length: 201 }, (_, i) => group(`g${i}`))));
  const full = tree.getChildren(tree.getChildren(usersTop())[0]);
  assert.equal(full.length, 201);
  assert.deepEqual([full[200].label, full[200].description], ["Search all...", "5 more"]);
  assert.deepEqual((await itemOf(full[200])).command?.arguments, [{ ...PLACE, target: { tab: "users", filters: { type: "FullAccess" } } }]);
  assert.equal(tree.getChildren(tree.getChildren(usersTop())[1]).length, 1);
  const groups = tree.getChildren(groupsTop());
  assert.deepEqual([groups.length, groups[200].description], [201, "1 more"]);
  assert.deepEqual((await itemOf(groups[200])).command?.arguments, [{ ...PLACE, target: { tab: "groups", filters: {} } }]);
});

/** As VS Code: a row can be selected only when the tree gives it, with every row above it. */
function viewOf(): RowView & { selected: () => string | undefined } {
  const view = {
    selection: [] as BmlTreeNode[],
    reveal: async (node: BmlTreeNode) => {
      for (let at: BmlTreeNode | undefined = node; at !== undefined; at = tree.getParent(at)) {
        const { rowId, label }: BmlTreeNode = at;
        const beside: BmlTreeNode[] = tree.getChildren(tree.getParent(at));
        assert.ok(beside.some((row) => row.label === label && row.rowId === rowId), label);
      }
      view.selection = [node];
    },
    selected: () => view.selection[0]?.label,
  };
  return view;
}

test("a link selects the row of a user or a group, also one beyond the first 200, which then stays in its list", async () => {
  await store.save(DEV, dataOf(many(205), Array.from({ length: 205 }, (_, i) => group(`g${i}`))));
  const view = viewOf();
  const select = personSelector(view, tree, service, output, 0);
  let refreshed = 0;
  tree.onDidChangeTreeData(() => void refreshed++);
  await select({ ...DEV, kind: "user", key: keyOfUser("u3") });
  assert.deepEqual([view.selected(), refreshed], ["Person 0003, P", 0]);
  await select({ ...DEV, kind: "user", key: keyOfUser("u203") });
  assert.deepEqual([view.selected(), refreshed], ["Person 0203, P", 1]);
  const rows = tree.getChildren(tree.getChildren(usersTop())[0]);
  assert.deepEqual(rows.slice(-2).map(({ label, description }) => [label, description]), [["Person 0203, P", "u203"], ["Search all...", "4 more"]]);
  await select({ ...DEV, kind: "group", key: keyOfGroup("g204") });
  assert.deepEqual([view.selected(), refreshed], ["g204", 2]);
  assert.deepEqual(seen.logs, []);
});

test("two users with one name are two rows, and the right one is selected", async () => {
  await store.save(DEV, dataOf([person("one", "Same"), person("two", "Same")]));
  const view = viewOf();
  await personSelector(view, tree, service, output, 0)({ ...DEV, kind: "user", key: keyOfUser("two") });
  assert.equal(view.selection[0].userKey, keyOfUser("two"));
  const ids = await Promise.all(tree.getChildren(tree.getChildren(usersTop())[0]).map(async (row) => (await itemOf(row)).id));
  assert.equal(new Set(ids).size, 2);
});

test("of two links that are clicked quickly the last one is selected, and a row that is gone is told without its name", async () => {
  await store.save(DEV, dataOf(many(3)));
  const view = viewOf();
  const select = personSelector(view, tree, service, output, 5);
  await Promise.all([select({ ...DEV, kind: "user", key: keyOfUser("u0") }), select({ ...DEV, kind: "user", key: keyOfUser("u2") })]);
  assert.deepEqual([view.selected(), seen.logs.length], ["Person 0002, P", 0]);
  await select({ ...DEV, kind: "user", key: keyOfUser("jjones") });
  assert.equal(seen.logs.length, 1);
  assert.match(seen.logs[0], /no row to select for a user of Acme \/ DEV/);
  assert.doesNotMatch(seen.logs[0], /jones/);
});

test("2,500 users are drawn quickly", async () => {
  await store.save(DEV, dataOf(many(2500, member("salesEast"))));
  const draw = (): void => topRows().forEach((top) => tree.getChildren(top).forEach((row) => tree.getChildren(row)));
  draw();
  const startedAt = performance.now();
  for (let i = 0; i < 10; i++) draw();
  assert.ok(performance.now() - startedAt < 1000);
});

test("with several companies a user and a group say their company beside the name", async () => {
  const data = dataOf([person("amy", "Adams", member("salesEast"))]);
  await store.save(DEV, { ...data, companies: [...data.companies, { login: "globex", name: "Globex", isHost: false }], users: [...data.users, { ...data.users[0], company: "globex", groups: [] }] });
  const [type] = tree.getChildren(usersTop());
  assert.deepEqual(tree.getChildren(type).map(({ description }) => description), ["amy · Acme", "amy · Globex"]);
  assert.equal(find(tree.getChildren(groupsTop()), "Sales East").description, "1 user · Acme");
});
