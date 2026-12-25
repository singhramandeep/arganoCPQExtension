// Pure prompt-building and response-parsing helpers for "BML: Regenerate Code".

import { KEEP_PRINTS_RULE } from "./debug-print-setting.ts";

export interface RegeneratePromptInput {
  fileName: string;
  code: string;
  metaJson?: string;
  previousErrors?: readonly string[];
}

/** Consent title shown in the model picker before any script code leaves the machine. */
export function regenerateConsentText(fileName: string, lines: number, chars: number): string {
  return `Regenerate ${fileName} (${lines} lines, ${chars} chars)? Choose an AI model to send this script to, or decline.`;
}

/** Builds the prompt asking an AI model to rewrite a BML script more cleanly and efficiently. */
export function buildRegeneratePrompt(input: RegeneratePromptInput): string {
  const sections: string[] = [
    `You are an Oracle CPQ BML expert. Understand the business logic of \`${input.fileName}\` and rewrite it so it is cleaner, more readable, and more efficient while preserving the exact same inputs, outputs, return value, and side effects.`,
    [
      "Follow these BML rules strictly:",
      "- Use valid Oracle CPQ BML syntax (every statement ends with `;`, use `==` / `<>` / `AND` / `OR`, no JS/Java-only syntax).",
      "- Use `stringbuilder()`, `sbappend()`, and `sbtostring()` instead of repeated `+` string concatenation (especially in loops).",
      "- Avoid `bmql()` calls inside loops; batch queries into a single `bmql()` and index results in a `dict()`.",
      "- Remove unused variables, dead code, and redundant work.",
      "- Keep the header comment (every comment above the first line of code) unchanged.",
      KEEP_PRINTS_RULE,
      "- Keep all parameter names, commerce attributes, library calls, and the return format compatible with the original script.",
      "- Return ONLY the rewritten BML code inside a single ```bml fenced code block, with no extra commentary.",
    ].join("\n"),
  ];

  if (input.metaJson !== undefined && input.metaJson.trim() !== "") {
    sections.push(`Metadata (\`-meta.json\`):\n\`\`\`json\n${input.metaJson.trim()}\n\`\`\``);
  }

  sections.push(`Original BML (\`${input.fileName}\`):\n\`\`\`bml\n${input.code}\n\`\`\``);

  if (input.previousErrors !== undefined && input.previousErrors.length > 0) {
    sections.push(
      `Your previous rewrite had BML syntax errors. Fix all of them and return only the corrected \`\`\`bml code block:\n${input.previousErrors.map((e) => `- ${e}`).join("\n")}`,
    );
  }

  return sections.join("\n\n");
}

const FENCE_RE = /```(?:bml)?\s*\r?\n([\s\S]*?)```/i;

/** Extracts the rewritten BML code from a model response (fenced block or raw text); null if empty. */
export function extractRegeneratedCode(response: string): string | null {
  const match = FENCE_RE.exec(response);
  const code = (match !== null ? match[1] : response).trim();
  return code === "" ? null : code;
}
