// What a message or a log line about CPQ users may say of an error: a number or a code. Never its text, which can hold an address
// with a login, a path, or what CPQ says about a user.

import { CpqHttpError } from "./cpq-api.ts";

/** " (HTTP 404)" for an answer of CPQ that is not a success, to put behind a sentence; otherwise empty. */
export const httpStatusWords = (error: unknown): string => (error instanceof CpqHttpError ? ` (HTTP ${error.status})` : "");

/** The code of an error of the file system, such as EBUSY. */
export const errorCodeWords = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? "unknown error";
