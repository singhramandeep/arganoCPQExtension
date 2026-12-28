// What the metadata lists of a configuration script need from this computer: the attributes of its product and the Util libraries.

import { usedVariableNames } from "../shared/analysis.ts";
import { configModel } from "../shared/config-meta.ts";
import { productPathOf, usableAttributes } from "../shared/config-attributes.ts";
import type { ScriptMeta } from "../shared/meta.ts";
import type { MetaPanelModel } from "../shared/meta-panel-model.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { parse } from "../shared/parser.ts";
import { readConfigAttributes, readConfigUses } from "./config-attributes.ts";
import { loadLibraries } from "./meta-context.ts";

/** `cpqCode` is the version of CPQ: no name in it is reported. */
export async function loadConfigModel(codePath: string, code: string, meta: ScriptMeta, cpqCode: string): Promise<MetaPanelModel> {
  const script = workspaceScriptOf(codePath);
  const product = script === null ? null : productPathOf(script.segments);
  const file = script === null ? null : readConfigAttributes(script.root);
  const usable = script === null || product === null || file === null ? null : usableAttributes(file, product, readConfigUses(script.root));
  const libraries = await loadLibraries({ codePath, kind: "util", process: null, varName: "" });
  return configModel({ meta, code, usable, cpqNames: usedVariableNames(parse(cpqCode).program), libraries });
}
