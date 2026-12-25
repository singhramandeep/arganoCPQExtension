// The prompt and the reply for "Update the description with AI before the first save or deploy".

const MAX_DESCRIPTION = 400;

export function descriptionConsentText(fileName: string, lines: number, tokens: number): string {
  return `Send ${fileName} (${lines} ${lines === 1 ? "line" : "lines"}, about ${tokens.toLocaleString("en-US")} tokens) to an AI model to write its description?`;
}

export function buildDescriptionPrompt(input: { varName: string; description: string; code: string }): string {
  return [
    `Describe what the Oracle CPQ BML library \`${input.varName}\` does, for a developer who looks for a library to call.`,
    "Write one or two plain sentences: what it returns or changes, and from which input. Use only what the code shows. No Markdown, no code, no introduction.",
    `The author's own description: ${input.description}`,
    `The code:\n\`\`\`bml\n${input.code}\n\`\`\``,
  ].join("\n\n");
}

/** The reply as one line of text, or null when there is nothing to use. */
export function readDescriptionReply(reply: string): string | null {
  const text = reply.replace(/```\w*/g, " ").replace(/\s+/g, " ").trim().replace(/^description:\s*/i, "").replace(/^"(.*)"$/, "$1").trim();
  if (text === "") return null;
  return text.length <= MAX_DESCRIPTION ? text : `${text.slice(0, MAX_DESCRIPTION).replace(/\s+\S*$/, "")}...`;
}
