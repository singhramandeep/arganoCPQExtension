// What AI-written .bml code may do with debug prints: the setting's bullet in the BML rules, and the line for prompts that rewrite a script.

/** For prompts that rewrite an existing script. */
export const KEEP_PRINTS_RULE =
  "- Keep existing `print` lines and their `DEBUG_PRINT` switch as they are, also when the switch is off, and add no new ones.";

const NEW_SCRIPT_BULLET = /^- \*\*Debug prints in new scripts:\*\*[^\r\n]*/m;
const VS_CODE_DEBUG_NOTE = / In VS Code, call the `#bmlSettings` tool \(`argano_bml_get_settings`\) once: when its `debugPrints` value is `false`[^\r\n]*?asks\./;

const OFF_BULLET =
  "- **No debug prints in new scripts** (`argano.bml.ai.debugPrints` is off): write no `print` and no `DEBUG_PRINT` in a script you create, unless the user asks for it.";

/**
 * Turns the shipped "debug prints in new scripts" bullet off when the user switched the setting off. Without the
 * settings tool (Cursor, Antigravity) the tool sentence goes, because the choice is already written in.
 */
export function applyDebugPrintSetting(rules: string, debugPrints: boolean, keepToolNotes: boolean): string {
  if (!debugPrints) return rules.replace(NEW_SCRIPT_BULLET, OFF_BULLET);
  return keepToolNotes ? rules : rules.replace(VS_CODE_DEBUG_NOTE, "");
}
