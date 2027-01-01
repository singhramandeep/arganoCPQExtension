// The only file that calls the access service. It sends what service-contract.ts allows and checks every answer with it.

import { isSecureCpqUrl } from "../shared/environments.ts";
import type { ServiceAddress } from "../shared/service-address.ts";
import { parseCheckWriteResponse, parseMyActivityResponse, parseRegisterResponse, parseReturnGenerationResponse, parseSyncResponse, parseTakeGenerationResponse, type CheckWriteRequest, type CheckWriteResponse, type ContractResult, type MyActivityRequest, type MyActivityResponse, type RegisterRequest, type RegisterResponse, type ReturnGenerationRequest, type ReturnGenerationResponse, type SyncRequest, type SyncResponse, type TakeGenerationRequest, type TakeGenerationResponse } from "../shared/service-contract.ts";
import { readBoundedBytes } from "./cpq-api.ts";

const TIME_LIMIT_MS = 15_000;
const MAX_ANSWER_BYTES = 1024 * 1024;

/** `code` is the service's own word for the problem, for example `unknown_computer`, or `http_503`, `no_connection` and `bad_answer`. */
export class ServiceError extends Error {
  readonly code: string;
  constructor(code: string, options?: ErrorOptions) {
    super(`The access service did not answer as expected (${code})`, options);
    this.code = code;
  }
}

export interface ServiceApi {
  register(request: RegisterRequest): Promise<RegisterResponse>;
  sync(request: SyncRequest, timeLimitMs?: number): Promise<SyncResponse>;
  checkWrite(request: CheckWriteRequest, timeLimitMs?: number): Promise<CheckWriteResponse>;
  takeGeneration(request: TakeGenerationRequest, timeLimitMs?: number): Promise<TakeGenerationResponse>;
  returnGeneration(request: ReturnGenerationRequest, timeLimitMs?: number): Promise<ReturnGenerationResponse>;
  myActivity(request: MyActivityRequest): Promise<MyActivityResponse>;
}

/** The words that the functions of the service use. Anything else in an answer can be a text of a proxy, and is not passed on. */
const KNOWN_PROBLEMS = new Set(["unknown_computer", "unsupported_contract", "invalid_request", "too_many_requests"]);

async function problemOf(response: Response): Promise<string> {
  try {
    const body = JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, MAX_ANSWER_BYTES, "The access service"))) as { message?: unknown } | null;
    if (typeof body?.message === "string" && KNOWN_PROBLEMS.has(body.message)) return body.message;
  } catch {
    // The status says enough.
  }
  return `http_${response.status}`;
}

export function serviceApi({ url, publishableKey }: ServiceAddress): ServiceApi {
  if (!isSecureCpqUrl(url)) throw new Error("The address of the access service must start with https://");

  async function call<T>(name: string, payload: object, parse: (raw: unknown) => ContractResult<T>, timeLimitMs = TIME_LIMIT_MS): Promise<T> {
    let raw: unknown;
    try {
      const response = await fetch(new URL(`/rest/v1/rpc/${name}`, url), {
        method: "POST",
        headers: { apikey: publishableKey, "content-type": "application/json", "user-agent": "oracle-cpq-bml-workbench" },
        body: JSON.stringify({ payload }),
        // A redirect could send the computer key to another site.
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(timeLimitMs),
      });
      if (!response.ok) throw new ServiceError(await problemOf(response));
      raw = JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, MAX_ANSWER_BYTES, "The access service")));
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw new ServiceError(error instanceof SyntaxError ? "bad_answer" : "no_connection", { cause: error });
    }
    const parsed = parse(raw);
    if (!parsed.ok) throw new ServiceError("bad_answer", { cause: parsed.problem });
    return parsed.value;
  }

  return {
    register: (request) => call("ext_register", request, parseRegisterResponse),
    sync: (request, timeLimitMs) => call("ext_sync", request, parseSyncResponse, timeLimitMs),
    checkWrite: (request, timeLimitMs) => call("ext_check_write", request, parseCheckWriteResponse, timeLimitMs),
    takeGeneration: (request, timeLimitMs) => call("ext_take_generation", request, parseTakeGenerationResponse, timeLimitMs),
    returnGeneration: (request, timeLimitMs) => call("ext_return_generation", request, parseReturnGenerationResponse, timeLimitMs),
    myActivity: (request) => call("ext_my_activity", request, parseMyActivityResponse),
  };
}
