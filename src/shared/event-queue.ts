// Activity that waits on this computer until the access service has it: at most 7 days and MAX_WAITING events.
// The service counts an event with the same ID once, so sending one twice does no harm.

import { parseActivityEvent, splitEvents, type ActivityEvent, type RefusedEvent } from "./service-contract.ts";

const KEEP_MS = 7 * 24 * 60 * 60_000;
export const MAX_WAITING = 5_000;
/** As many as the contract allows in one call. */
export const MAX_BATCH = 500;

export class EventQueue {
  private events: ActivityEvent[] = [];
  /** Events that the service never got. Sent as a number. */
  private droppedCount = 0;
  private batchSize = MAX_BATCH;

  get size(): number {
    return this.events.length;
  }

  get dropped(): number {
    return this.droppedCount;
  }

  /** False when the event does not fit the contract: then it is a mistake in our code, and it is not kept. */
  add(event: ActivityEvent): boolean {
    const checked = parseActivityEvent(event);
    if (!checked.ok) {
      this.droppedCount += 1;
      return false;
    }
    this.events.push(checked.value);
    this.shorten();
    return true;
  }

  /** The oldest events, for one call. */
  batch(now: number): ActivityEvent[] {
    this.expire(now);
    return this.events.slice(0, this.batchSize);
  }

  /** The service has answered: it stored these events, or refused them for good. */
  sent(batch: readonly ActivityEvent[], refused: readonly RefusedEvent[], dropped: number): void {
    this.remove(batch);
    this.droppedCount = Math.max(0, this.droppedCount - dropped) + refused.length;
    this.batchSize = MAX_BATCH;
  }

  /** The service refused the whole call. Smaller calls find the event it does not take, so that one never holds back the others. */
  refusedWhole(batch: readonly ActivityEvent[]): void {
    if (batch.length > 1) {
      this.batchSize = Math.ceil(batch.length / 2);
      return;
    }
    this.remove(batch);
    this.droppedCount += batch.length;
    this.batchSize = MAX_BATCH;
  }

  toText(): string {
    return JSON.stringify({ dropped: this.droppedCount, events: this.events });
  }

  /** Adds what another window, or this one before a restart, could not send. A damaged text adds nothing. */
  addText(text: string, now: number): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return;
    }
    const { dropped, events } = (typeof raw === "object" && raw !== null ? raw : {}) as { dropped?: unknown; events?: unknown };
    if (typeof dropped === "number" && Number.isSafeInteger(dropped) && dropped > 0) this.droppedCount += dropped;
    if (!Array.isArray(events)) return;
    const { good, badCount } = splitEvents(events);
    this.droppedCount += badCount;
    const known = new Set(this.events.map((event) => event.id));
    this.events = [...good.filter((event) => !known.has(event.id)), ...this.events];
    this.expire(now);
    this.shorten();
  }

  private remove(batch: readonly ActivityEvent[]): void {
    const ids = new Set(batch.map((event) => event.id));
    this.events = this.events.filter((event) => !ids.has(event.id));
  }

  private expire(now: number): void {
    this.keep(this.events.filter((event) => now - Date.parse(event.at) <= KEEP_MS));
  }

  private shorten(): void {
    if (this.events.length > MAX_WAITING) this.keep(this.events.slice(-MAX_WAITING));
  }

  private keep(events: ActivityEvent[]): void {
    this.droppedCount += this.events.length - events.length;
    this.events = events;
  }
}
