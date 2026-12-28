// Pure latch rules for the Metadata panel (user dismiss vs closing the script's .bml tab).

/** True when disposing the panel should stop auto-follow until Open Metadata Panel / Explorer open. */
export function latchClosedByUserAfterDispose(input: { programmatic: boolean }): boolean {
  return !input.programmatic;
}
