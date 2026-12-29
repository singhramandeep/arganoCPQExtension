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
  /** When Reanalyze table read the columns; without it they are as old as the file. */
  columnsAt?: string;
  /** Number of records, with the time CPQ counted them. */
  rowCount?: number;
  rowCountAt?: string;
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

function parseColumns(rawFields: readonly unknown[]): ParsedDataTableColumn[] {
  return rawFields
    .map(parseDataTableFieldItem)
    .filter((c): c is ParsedDataTableColumn => c !== null)
    .sort(compareColumns);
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
    table.columns = parseColumns(rawFieldsByTable.get(table.name) ?? []);
    tables.push(table);
  }
  tables.sort((a, b) => a.name.localeCompare(b.name));
  return { fetchedAt, environment, tables };
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function withRowCount(file: DataTablesFile, tableName: string, rowCount: number, at: string): DataTablesFile {
  return { ...file, tables: file.tables.map((t) => (sameName(t.name, tableName) ? { ...t, rowCount, rowCountAt: at } : t)) };
}

/** Replaces the columns of one table with what CPQ returned for it. */
export function withColumns(file: DataTablesFile, tableName: string, rawFields: readonly unknown[], at: string): DataTablesFile {
  return { ...file, tables: file.tables.map((t) => (sameName(t.name, tableName) ? { ...t, columns: parseColumns(rawFields), columnsAt: at } : t)) };
}

/** Keeps the saved row counts of `previous` on the matching tables of a fresh fetch. */
export function carryRowCounts(previous: DataTablesFile, next: DataTablesFile): DataTablesFile {
  const tables = next.tables.map((t) => {
    const old = previous.tables.find((p) => sameName(p.name, t.name));
    return old?.rowCount === undefined ? t : { ...t, rowCount: old.rowCount, rowCountAt: old.rowCountAt };
  });
  return { ...next, tables };
}

/** Takes over each record count of `counted` that is newer than the one in `file`. */
export function withNewerRowCounts(file: DataTablesFile, counted: DataTablesFile): DataTablesFile {
  const tables = file.tables.map((t) => {
    const other = counted.tables.find((c) => sameName(c.name, t.name));
    const isNewer = other?.rowCount !== undefined && (t.rowCount === undefined || (other.rowCountAt ?? "") > (t.rowCountAt ?? ""));
    return isNewer ? { ...t, rowCount: other.rowCount, rowCountAt: other.rowCountAt } : t;
  });
  return { ...file, tables };
}

function parseStoredDataTable(raw: unknown): ParsedDataTable | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || raw.name.trim() === "") return null;
  const folder = typeof raw.folder === "string"
    ? optionalString(raw.folder)
    : isRecord(raw.folder) && typeof raw.folder.variableName === "string"
      ? optionalString(raw.folder.variableName)
      : null;
  const columns = Array.isArray(raw.columns)
    ? raw.columns.map(parseDataTableFieldItem).filter((c): c is ParsedDataTableColumn => c !== null)
    : [];
  const table: ParsedDataTable = {
    name: raw.name.trim(),
    description: typeof raw.description === "string" ? raw.description : "",
    isLive: Boolean(raw.isLive),
    folder,
    columns,
  };
  if (typeof raw.hasUndeployedChanges === "boolean") table.hasUndeployedChanges = raw.hasUndeployedChanges;
  const deployedDate = optionalString(raw.deployedDate);
  if (deployedDate !== null || raw.deployedDate === null) table.deployedDate = deployedDate;
  const dateModified = optionalString(raw.dateModified);
  if (dateModified !== null || raw.dateModified === null) table.dateModified = dateModified;
  const dateCreated = optionalString(raw.dateCreated);
  if (dateCreated !== null || raw.dateCreated === null) table.dateCreated = dateCreated;
  if (typeof raw.columnsAt === "string") table.columnsAt = raw.columnsAt;
  if (typeof raw.rowCount === "number" && Number.isFinite(raw.rowCount)) table.rowCount = raw.rowCount;
  if (typeof raw.rowCountAt === "string") table.rowCountAt = raw.rowCountAt;
  return table;
}

export function parseDataTablesJson(text: string): DataTablesFile | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.tables)) return null;
    const tables = parsed.tables
      .map(parseStoredDataTable)
      .filter((t): t is ParsedDataTable => t !== null);
    return {
      fetchedAt: typeof parsed.fetchedAt === "string" ? parsed.fetchedAt : "",
      environment: typeof parsed.environment === "string" ? parsed.environment : "",
      tables,
    };
  } catch {
    return null;
  }
}
