// Pure parser & model for Oracle CPQ Data Tables metadata (/rest/v19/datatables & /fields).

export interface ParsedDataTableColumn {
  name: string;
  type: string;
  description: string;
  key: boolean;
  index: boolean;
  order: number | null;
}

export interface ParsedDataTable {
  name: string;
  description: string;
  isLive: boolean;
  hasUndeployedChanges?: boolean;
  deployedDate?: string | null;
  dateModified?: string | null;
  dateCreated?: string | null;
  folder: string | null;
  columns: ParsedDataTableColumn[];
}

export interface DataTablesFile {
  fetchedAt: string;
  environment: string;
  tables: ParsedDataTable[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Extracts curated fields from a raw CPQ data table object. */
export function parseDataTableItem(raw: unknown): ParsedDataTable | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || raw.name.trim() === "") return null;
  const folder = isRecord(raw.folder) && typeof raw.folder.variableName === "string" ? raw.folder.variableName : null;
  return {
    name: raw.name.trim(),
    description: typeof raw.description === "string" ? raw.description : "",
    isLive: Boolean(raw.isLive),
    hasUndeployedChanges: Boolean(raw.hasUndeployedChanges),
    deployedDate: optionalString(raw.deployedDate),
    dateModified: optionalString(raw.dateModified),
    dateCreated: optionalString(raw.dateCreated),
    folder,
    columns: [],
  };
}

/** Extracts curated fields from a raw CPQ data table column (/fields) object. */
export function parseDataTableFieldItem(raw: unknown): ParsedDataTableColumn | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || raw.name.trim() === "") return null;
  return {
    name: raw.name.trim(),
    type: typeof raw.type === "string" ? raw.type : "",
    description: typeof raw.description === "string" ? raw.description : "",
    key: Boolean(raw.key),
    index: Boolean(raw.index),
    order: typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : null,
  };
}

function compareColumns(a: ParsedDataTableColumn, b: ParsedDataTableColumn): number {
  const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
  const orderB = b.order ?? Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  return a.name.localeCompare(b.name);
}

export function buildDataTablesFile(
  environment: string,
  rawTables: readonly unknown[],
  rawFieldsByTable: ReadonlyMap<string, readonly unknown[]>,
  fetchedAt = new Date().toISOString(),
): DataTablesFile {
  const tables: ParsedDataTable[] = [];
  for (const raw of rawTables) {
    const table = parseDataTableItem(raw);
    if (table === null) continue;
    const rawFields = rawFieldsByTable.get(table.name) ?? [];
    table.columns = rawFields
      .map(parseDataTableFieldItem)
      .filter((c): c is ParsedDataTableColumn => c !== null)
      .sort(compareColumns);
    tables.push(table);
  }
  tables.sort((a, b) => a.name.localeCompare(b.name));
  return { fetchedAt, environment, tables };
}

export function parseDataTablesJson(text: string): DataTablesFile | null {
  try {
    const parsed = JSON.parse(text) as Partial<DataTablesFile>;
    if (!Array.isArray(parsed.tables)) return null;
    return {
      fetchedAt: typeof parsed.fetchedAt === "string" ? parsed.fetchedAt : "",
      environment: typeof parsed.environment === "string" ? parsed.environment : "",
      tables: parsed.tables as ParsedDataTable[],
    };
  } catch {
    return null;
  }
}
