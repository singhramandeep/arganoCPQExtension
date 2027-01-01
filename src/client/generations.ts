// One Generation: a click on an AI button that gives an answer, or one request to an AI assistant that changes a script.
// However many questions to a model it takes, it counts once, and only when there was an answer.

import { randomUUID } from "node:crypto";
import { AccessRefusedError, returnGeneration, takeGeneration, type AccessQuestion } from "./access-gate.ts";

export class Generation {
  private readonly id = randomUUID();
  private readonly question: AccessQuestion;
  private taking: Promise<void> | undefined;
  private returned: Promise<void> = Promise.resolve();
  private running = 0;
  private hasAnswer = false;
  private isOn = false;

  constructor(question: AccessQuestion) {
    this.question = question;
  }

  /** It is counted now. */
  get isTaken(): boolean {
    return this.isOn;
  }

  /** Before a part of the work. Parts can run at the same time. Throws when the work may not start. */
  async begin(): Promise<void> {
    this.running += 1;
    try {
      await (this.taking ??= this.take());
    } catch (error) {
      this.running -= 1;
      // The administrator can allow it in the meantime, so the next try asks again.
      this.taking = undefined;
      throw error;
    }
  }

  /** After a part that began. True at the first answer. Without any answer the generation is given back, and another try takes it again. */
  end(isAnswered: boolean): boolean {
    this.running -= 1;
    const isFirst = isAnswered && !this.hasAnswer;
    this.hasAnswer ||= isAnswered;
    if (!this.hasAnswer && this.running === 0) {
      this.returned = returnGeneration(this.id);
      this.taking = undefined;
      this.isOn = false;
    }
    return isFirst;
  }

  private async take(): Promise<void> {
    await this.returned;
    const refusal = await takeGeneration(this.id, this.question);
    if (refusal !== null) throw new AccessRefusedError(refusal);
    this.isOn = true;
  }
}
