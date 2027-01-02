// One CPQ site for the scripts that try the calls for users: requests through cpqRequest, and the report on disk.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cpqAuthHeader, cpqRequest, JSON_TIMEOUT_MS, readBoundedJson } from "../../src/client/cpq-api.ts";
import type { CpqCall } from "../../src/shared/cpq-calls.ts";
import { cpqRestBase, isReadOnly, parseCustomers } from "../../src/shared/environments.ts";
import type { Environment } from "../../src/shared/environments.ts";
import { ask, savedCustomers } from "../cpq-facts.ts";
import { PersonalValues, problemText, withoutLinks } from "./privacy.ts";

export interface Terminal {
  say: (line: string) => void;
  ask: (question: string) => Promise<string>;
  askHidden: (question: string) => Promise<string>;
}

export interface Answer {
  /** 0 when there was no answer. */
  status: number;
  /** Undefined when it was not JSON. */
  body: unknown;
  problem: string | null;
}

/** The run cannot go on. The message is made here, so it never has a value of the site. */
export class StopError extends Error {}

export const isOk = ({ status }: Answer): boolean => status >= 200 && status < 300;
export const outcome = ({ status, problem }: Answer): string => `${status === 0 ? "no answer" : `HTTP ${status}`}${problem === null ? "" : `: ${problem}`}`;
export const userPath = (company: string, login: string): string => `/companies/${encodeURIComponent(company)}/users/${encodeURIComponent(login)}`;
export const groupUsersPath = (company: string, group: string): string => `/companies/${encodeURIComponent(company)}/groups/${encodeURIComponent(group)}/users`;

export interface SiteRequest {
  call: CpqCall;
  method: "GET" | "PATCH" | "POST" | "PUT";
  path: string;
  body?: unknown;
}

export class Site {
  readonly env: Environment;
  private readonly password: string;
  readonly personal = new PersonalValues();
  private readonly write: (line: string) => void;

  constructor(env: Environment, password: string, say: (line: string) => void) {
    this.env = env;
    this.password = password;
    this.write = say;
    this.personal.learn([env.name, env.username, env.url, new URL(env.url).hostname, env.oauthClientId, env.oauthTokenUrl, env.oauthScope, password]);
  }

  say(line: string): void {
    this.write(withoutLinks(line));
  }

  /** Sends it once. Throws only when it was certainly not sent, or when the environment refuses it. */
  async send({ call, method, path, body }: SiteRequest): Promise<Answer> {
    this.personal.learn(body);
    const isChange = method !== "GET";
    const headers = { Authorization: await this.login(isChange), Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
    // A redirect would send a change a second time, to another address.
    const init: RequestInit = { method, headers, redirect: isChange ? "manual" : "follow", ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    try {
      return await cpqRequest({ call, env: this.env }, `${cpqRestBase(this.env)}${path}`, init, JSON_TIMEOUT_MS, (response) => this.read(response));
    } catch (error) {
      if (error instanceof Error && ["ReadOnlyEnvironmentError", "AccessRefusedError"].includes(error.name)) throw new StopError("The extension refused this request, so nothing was sent.");
      // The message has the address, so it is never shown.
      return { status: 0, body: undefined, problem: null };
    }
  }

  private async login(isChange: boolean): Promise<string> {
    try {
      return await cpqAuthHeader(this.env, this.password, undefined, isChange);
    } catch {
      throw new StopError("The login token could not be read, so the request was not sent.");
    }
  }

  private async read(response: Response): Promise<Answer> {
    let body: unknown;
    try {
      body = await readBoundedJson(response);
    } catch {
      return { status: response.status, body: undefined, problem: response.ok ? null : "the answer is not JSON" };
    }
    // The words of a refusal are not personal; what is known already is taken out of them.
    if (response.ok) this.personal.learn(body);
    return { status: response.status, body, problem: response.ok ? null : problemText(body, this.personal) };
  }

  /** Stops the run at a refused login, so that repeated tries cannot lock the account. */
  async get(path: string): Promise<Answer> {
    // The list of calls has no name for these yet. What counts is its category, which is read.
    const answer = await this.send({ call: "fetchTasks", method: "GET", path });
    if (answer.status === 401) throw new StopError("CPQ refused the login (HTTP 401). The run stops, because more tries can lock the account.");
    return answer;
  }
}

/** The file that a person named, or one in `specs/` of the main checkout, which Git ignores. */
export function reportPath(given: string | undefined, fileName: string): string {
  if (given !== undefined) return resolve(given);
  const git = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: import.meta.dirname, encoding: "utf8" }).trim();
  return join(dirname(git), "specs", "users-and-groups", fileName);
}

/** Each line goes to the file at once, so that nothing is lost when the run stops. An earlier report stays above it. */
export function reportTo(path: string, title: string): (line: string) => void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `\n# ${title} (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)\n\n`);
  return (line) => {
    console.log(line);
    appendFileSync(path, `${line}\n`);
  };
}

export interface Choice {
  label: string;
  env: Environment;
  /** The environment as it is in the settings now. */
  now: () => Environment | undefined;
}

const savedChoices = (): { label: string; env: Environment }[] =>
  parseCustomers(savedCustomers()).customers.flatMap(({ name, environments }) => environments.filter(({ type }) => type === "non-prod").map((env) => ({ label: `${name} / ${env.name}`, env })));

/** This is before the part that is pasted, because it shows the names of the environments. */
export async function chooseNonProduction(): Promise<Choice> {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal of VS Code, because it asks for a password.");
  const choices = savedChoices();
  if (choices.length === 0) throw new Error("There is no non-production environment in BML: Manage Customer Environments.");
  choices.forEach(({ label, env }, i) => console.log(`  ${i + 1}. ${label}${isReadOnly(env) ? " (read-only)" : ""}`));
  const choice = choices[Number(await ask("Which non-production environment? Number: ")) - 1];
  if (choice === undefined) throw new Error("There is no environment with that number.");
  return { ...choice, now: () => savedChoices().find(({ label }) => label === choice.label)?.env };
}
