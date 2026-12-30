// The made-up customer Acme, for the pictures of the guides. Never put anything of a real customer in here.
// The folder has the scripts of resources/guide/getting-started/sample-workspace.md, and more for the other pictures.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hashText } from "../../src/shared/script-review-store.ts";

const PROCESS = "commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries";
const LIBRARIES = "developerTools/bmlLibrary";

export function writeUnder(base: string, relative: string, content: string | object): void {
  const path = join(base, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

interface Meta {
  description: string;
  returnType?: string;
  parameters?: { name: string; type: string }[];
  libraryFunctions?: string[];
}

const metaOf = (name: string, { description, returnType = "String", parameters = [], libraryFunctions = [] }: Meta, attributes: object = {}): object => ({ name, variableName: name, description, libraryFunctions, returnType, parameters, ...attributes });

/** A script that a review can improve. */
export const MARGIN_CODE = `rate = 0.0;
rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE Region = $region");
for row in rows {
  rate = getfloat(row, "UnitPrice");
}
x = cost * 1.15;
if (rate > 0) {
  x = rate;
}
return x;
`;

const review = {
  summary: "Works out the selling price from the regional price, or from the cost when the region has none.",
  positives: ["The query reads only the column that the script needs.", "There is a value for a region without a price."],
  negatives: [
    { title: "The 15 percent is hidden in the code", severity: "high", category: "maintainability", impact: "Nobody can change the margin without changing the script.", line: 6, fix: "Give the number a name, or read it from a data table." },
    { title: "The loop keeps only the last row", severity: "medium", category: "risk", impact: "With two prices for one region, the result depends on the order of the rows.", line: 3, fix: "Stop after the first row, or say which price wins." },
    { title: "x says nothing", severity: "low", category: "readability", impact: "A reader must follow the whole script to know what is returned.", line: 6, fix: "Call it sellingPrice." },
  ],
  rewrite: null,
};

const attribute = (variableName: string, label: string, type: string, description: string): object => ({ variableName, label, description, userDefault: type === "Text" ? "" : "0.0", type, usageType: "Standard", dateModified: "2026-01-01" });

function seedDev(root: string): void {
  const dev = join(root, "Acme/DEV");
  const library = (name: string, code: string, meta: Meta): void => {
    writeUnder(dev, `${LIBRARIES}/${name}/${name}.bml`, code);
    writeUnder(dev, `${LIBRARIES}/${name}/${name}-meta.json`, metaOf(name, meta));
  };
  library("report", 'text = "";\nfor item in items {\n  text = text + "row";\n}\nprint "done";\nreturn text;\n', { description: "Joins rows.", parameters: [{ name: "items", type: "String[]" }] });
  library("rates", "rows = bmql(\"SELECT UnitPrice FROM Pricing_Lookup WHERE Region = 'EU'\");\nreturn rows;\n", { description: "Reads the regional price.", returnType: "BMQLRecordSet" });
  library("legacy", "a = totals;\nb = rounding; //bml-ignore undefined-variable\nreturn a + b;\n", { description: "Adds the rounding." });
  library("margin", MARGIN_CODE, { description: "Works out the selling price.", returnType: "Float", parameters: [{ name: "cost", type: "Float" }, { name: "region", type: "String" }] });
  library("shipping", "cost = 0.0;\nif (weight > 20) {\n  cost = weight * 1.5;\n}\nreturn cost;\n", { description: "Works out the shipping cost.", returnType: "Float", parameters: [{ name: "weight", type: "Float" }] });

  const commerce = (name: string, code: string, meta: Meta, attributes: object): void => {
    writeUnder(dev, `${PROCESS}/${name}/${name}.bml`, code);
    writeUnder(dev, `${PROCESS}/${name}/${name}-meta.json`, metaOf(name, meta, attributes));
  };
  commerce("calc", "total = netPrice_t * 2;\nreturn total;\n", { description: "Doubles the net price.", returnType: "Float" }, { mainDocAttributes: [], subDocAttributes: [], systemAttributes: [] });
  commerce("pricing", "total = 0;\nfor line in transactionLine {\n  total = total + line.requestedQuantity_l;\n}\nreturn netPrice_t * total;\n", { description: "Extends the net price by quantity.", returnType: "Float" }, { mainDocAttributes: ["netPrice_t", "discount_t"], subDocAttributes: ["requestedQuantity_l"], systemAttributes: [] });

  writeUnder(dev, "metadata/oraclecpqo/attributes.json", {
    processVarName: "oraclecpqo",
    transactionVarName: "transaction",
    transactionLineVarName: "transactionLine",
    hasIds: true,
    transaction: [
      attribute("netPrice_t", "Net Price", "Currency", "Total net price of the quote"),
      attribute("discount_t", "Discount", "Float", "Discount of the quote in percent"),
      attribute("customerName_t", "Customer Name", "Text", "Name of the customer"),
      attribute("region_t", "Region", "Text", "Sales region of the customer"),
      attribute("contractTerm_t", "Contract Term", "Integer", "Length of the contract in months"),
    ],
    transactionLine: [attribute("requestedQuantity_l", "Requested Quantity", "Integer", "Line item requested quantity"), attribute("listPrice_l", "List Price", "Currency", "List price of the line")],
  });
  writeUnder(dev, "metadata/system-attributes.json", { systemAttributes: [{ variableName: "_system_user_login", label: "User Login", description: "Login name of the user", type: "Text" }, { variableName: "_system_user_groups", label: "User Groups", description: "Groups of the user", type: "Text" }] });

  const now = new Date().toISOString();
  const column = (name: string, type: string, key: boolean, index: boolean, order: number): object => ({ name, type, description: "", key, index, order });
  const table = (name: string, description: string, rowCount: number, columns: object[]): object => ({ name, description, isLive: true, hasUndeployedChanges: false, folder: null, rowCount, rowCountAt: now, columns });
  writeUnder(dev, "metadata/dataTables.json", {
    fetchedAt: now,
    environment: "DEV",
    tables: [
      table("Pricing_Lookup", "Regional pricing tiers", 12_500, [column("Tier", "String", true, true, 1), column("Region", "String", false, false, 2), column("UnitPrice", "Float", false, false, 3)]),
      table("Region_Map", "Countries of each region", 240, [column("Country", "String", true, true, 1), column("Region", "String", false, true, 2)]),
    ],
  });

  const option = (variableName: string, label: string, displayType: string, type = "Text", required = false): object => ({ variableName, label, description: "", type, displayType, required, status: "Active", isArray: false, arraySet: null });
  writeUnder(dev, "metadata/configuration-attributes.json", {
    fetchedAt: now,
    environment: "DEV",
    hasIds: true,
    families: [{ variableName: "pumps", label: "Pumps", isChosen: true }, { variableName: "valves", label: "Valves", isChosen: false }],
    isAllProductsKnown: true,
    products: [
      { path: [], label: "All Products", attributes: [option("country", "Country", "Single Select Menu", "Text", true)], arraySets: [], isComplete: true },
      { path: ["pumps"], label: "Pumps", attributes: [option("voltage", "Voltage", "Single Select Menu", "Integer", true), option("housing", "Housing", "Single Select Menu"), option("flowRate", "Flow Rate", "Text Field", "Float")], arraySets: [], isComplete: true },
      { path: ["pumps", "industrial"], label: "Industrial Pumps", attributes: [option("pressureClass", "Pressure Class", "Single Select Menu"), option("isExplosionProof", "Explosion Proof", "Boolean", "Boolean")], arraySets: [], isComplete: true },
      { path: ["pumps", "industrial", "ip200"], label: "IP 200", attributes: [option("impeller", "Impeller", "Single Select Menu")], arraySets: [], isComplete: true },
    ],
  });
  writeUnder(dev, "metadata/script-reviews.json", {
    version: 1,
    reviews: { [`${LIBRARIES}/margin/margin.bml`]: { reviewedAt: "2026-12-20T09:30:00Z", model: { name: "Example model", vendor: "example" }, codeHash: hashText(MARGIN_CODE), review, size: null, rewriteHash: null, checks: null, compile: null, appliedAt: null } },
  });
}

export function seedWorkspace(root: string): void {
  for (const name of ["DEV", "PROD"]) {
    const library = join(root, `Acme/${name}`, LIBRARIES);
    writeUnder(library, "helper/helper.bml", "return p;\n");
    writeUnder(library, "helper/helper-meta.json", metaOf("helper", { description: "Returns its input.", parameters: [{ name: "p", type: "String" }] }));
    writeUnder(library, "caller/caller.bml", 'x = util.helper("a");\nreturn x + util.missing(1);\n');
    writeUnder(library, "caller/caller-meta.json", metaOf("caller", { description: "Calls the helper." }));
    writeUnder(library, "calc/calc.bml", "return price * qty;\n");
    writeUnder(library, "messy/messy.bml", "x=1;y=2;\n");
  }
  seedDev(root);
}

export function seedUserSettings(userData: string): void {
  const process = { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", isDefault: true };
  const environment = (name: string, type: string, host: string): object => ({ name, type, url: `https://${host}.bigmachines.com`, username: `${name.toLowerCase()}.user`, commerceProcesses: [process] });
  writeUnder(userData, "User/settings.json", {
    "argano.bml.customers": [{ name: "Acme", environments: [environment("DEV", "non-prod", "acme-dev"), environment("PROD", "prod", "acme")] }],
    "argano.bml.showMetadataBeside": false,
    "argano.bml.autoValidateOnChange": false,
    "argano.bml.guideToExplorer": false,
    "argano.bml.ai.librarySummaries": "never",
    "workbench.colorTheme": "Default Light Modern",
    "workbench.startupEditor": "none",
    "workbench.tips.enabled": false,
    "explorer.autoReveal": false,
    "window.title": "${rootName}",
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "chat.disableAIFeatures": true,
    "editor.minimap.enabled": false,
    "editor.fontSize": 15,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "extensions.autoUpdate": false,
  });
}
