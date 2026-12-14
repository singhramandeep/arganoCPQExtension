# Integration Center connections, settings tables and the _parts table
tags: bmql integration.genericIntegration integration center generic integration username password requestUrl credentials endpoint settings table environment instance _system_company_name _parts part_number custom_field description template location

Endpoints and credentials are **never hard-coded**. Read them from Integration Center or from a settings data table.

## 1. Integration Center: `integration.genericIntegration`
Integrations of type "Generic" set up in Integration Center are readable with bmql. This is the preferred source, especially for Oracle-to-Oracle integrations (Fusion, OIC, Commerce Cloud).

| Column | Holds |
|---|---|
| `name` | the integration's name (filter on it) |
| `requestUrl` | base URL of the target system |
| `username`, `password` | integration user credentials |

```bml
// util.getGenericIntegration(integrationName String) returns String Dictionary (url, username, password; empty when not found)
connectionDict = dict("string");                                  // Key: setting name, Value: setting value
connectionRecords = bmql("SELECT username, password, requestUrl FROM integration.genericIntegration WHERE name = $integrationName");
if (haserror(connectionRecords)) {
	return connectionDict;
}
for connectionRecord in connectionRecords {
	put(connectionDict, "url", get(connectionRecord, "requestUrl"));
	put(connectionDict, "username", get(connectionRecord, "username"));
	put(connectionDict, "password", get(connectionRecord, "password"));
}
return connectionDict;
```
Caller:
```bml
connectionDict = util.getGenericIntegration("Fusion Account Integration");
if (not(containskey(connectionDict, "url")) or get(connectionDict, "url") == "") {
	throwerror("Integration 'Fusion Account Integration' is not set up.", true);
}
authHeader = "Basic " + encodebase64(get(connectionDict, "username") + ":" + get(connectionDict, "password"));
```
Never print, log or store the password, nor put it in an error message.

## 2. Settings data table, one row per environment
Without Integration Center, keep a settings table (for example `IntegrationSettings`, or Oracle's `INT_SYSTEM_DETAILS`) with a row per system **and** per CPQ environment. Filter on `_system_company_name` so dev, test and production each pick their own row:
```bml
url = "";
username = "";
password = "";
settingRecords = bmql("SELECT Url, Username, Password FROM IntegrationSettings WHERE Instance = $_system_company_name AND System = 'ERP'");
for settingRecord in settingRecords {
	url = get(settingRecord, "Url");
	username = get(settingRecord, "Username");
	password = get(settingRecord, "Password");
}
if (url == "") {
	throwerror("No ERP settings for this environment.", true);
}
```
A key/value layout (`SettingName`, `SettingValue`) read into a String Dictionary works the same way. Use the site's actual table and column names from `dataTables.json`.

SOAP/XML template locations live in the same kind of table (Oracle's `INT_SYSTEM_TEMPLATES`: System, Operation → Template), see `14-soap-xml-templates.md`.

## 3. The parts table: `_parts`
Columns: `part_number`, `description`, `custom_field1` … `custom_fieldN`.
```bml
packSizeDict = dict("string");                                    // Key: part number, Value: custom_field5
partRecords = bmql("SELECT part_number, custom_field5 FROM _parts WHERE part_number IN $partNumList");
for partRecord in partRecords {
	put(packSizeDict, get(partRecord, "part_number"), get(partRecord, "custom_field5"));
}
```
- For parts already on the quote, read the line directly (`line._part_custom_field5`, `line._part_desc`). Query `_parts` for parts not on the quote.
- A `_parts` query returns at most 500 parts from a non-default price book.
- Translated descriptions: pass a language in `contextOverride` (`11-data-tables-bmql.md`).

## 4. Oracle internal tables
`Oracle_BomItemDef` and `Oracle_aboPart2Model` are used by Oracle's BOM and asset-based-ordering libraries. Do not query them in custom code unless the user asks for BOM or ABO work.

## Rules
- Read settings **once** per script and pass them to helpers; never inside a line loop.
- Initialise variables before the read loop; check them after.
- List columns instead of `SELECT *`.
