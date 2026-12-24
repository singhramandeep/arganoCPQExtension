# Corrections applied to the Oracle function catalog

`resources/catalog.json` is generated from Oracle's public BML function pages by `scripts/catalog/build.ts`.
The published pages contain a few mistakes. Each one is corrected in `scripts/catalog/corrections.ts`; please review this list.

## Misspelled names in the function index

| Published | Used in the catalog |
|---|---|
| `asín` | `asin` |
| `getsystemattrvaIues` (capital I) | `getsystemattrvalues` |

## Detail pages that use a different name from the index

The index spelling is treated as the real name (real scripts call `getconfigbom`).

| Page spelling | Index name |
|---|---|
| `getconfigurationbom` | `getconfigbom` |
| `getarraystr` | `getarrayattrstring` |

## Wrong descriptions

The published text for these three did not match what the functions do, so the description is replaced.

| Function | Description used |
|---|---|
| `startswith` | Checks whether a string starts with a particular sub-string. |
| `endswith` | Checks whether a string ends with a particular sub-string. |
| `upper` | Converts all characters in the text into all uppercase letters. |

## Argument counts

The documented syntax is incomplete for some functions (optional parameters, overloads). `resources/arity-observed.json`
records the argument counts seen in the 959 bundled example scripts, and the extension accepts the union of the documented
and the observed counts. Regenerate it with `node scripts/catalog/arity.ts`; a test fails if it goes out of date.

## Merge with the CPQ function API (0.1.93)

`scripts/catalog/build.ts` merges the help pages with CPQ's function API (`GET /rest/v19/bml/common/functions`, read once on
2026-12-24). Function signatures are in `scripts/catalog/api-syntax.json`; rules, examples and warnings, in our own words, are in
`scripts/catalog/api-additions.ts`. The API wins on syntax and types. Texts that only we have, or that are longer, stay.
`category` is now the name of the Explorer folder.

`configureabo` and `getcoveragesupportdict` come from the API only. `invoke` and `dict<anytype>` are not in the API and are kept.

## Help page texts left out

These contradict the API, so the merge drops them (`wrongTexts` in `api-additions.ts`). The backup in
`backups/built-in-functions-0.1.92/` still has them.

| Entry | What the help page says | What the API says |
|---|---|---|
| `generatehmacmessage` | The example prints an MD5 value for SHA256; message and key are optional | The value belongs to MD5; both are required |
| `join`, `formatascurrency` | Return type Boolean | String |
| `print`, `importtransactiondata` | Return type Boolean | No return type |
| `join` | The delimiter is optional | Required, may be empty |
| `round` | The number of decimals is optional | Required |
| `max`, `min` | Integer or Float only | Date too |
| `sort` | Returns a String array | An array of the same type as the input |

## Oracle text that may be wrong

These follow Oracle's version, and the hover and the function page show a "Check this" note.

| Entry | What Oracle says | Why it may be wrong |
|---|---|---|
| `strtodate` | `10/10/2008` gives October 10, 2010 | The text passed in has the year 2008 |
| `globaldictset` | Example passes `true` as the 3rd argument | Its syntax has `minTimeToLive` (Integer) 3rd and `isolate` 4th |
| `datetostr` | 03:22:55 in GMT-8 is 01:22:55 in GMT-6 | GMT-6 is two hours ahead, so 05:22:55 is expected |
| `getdiffindays` | Same whole number whichever date comes first | Our guide says a signed Float with the time included; not confirmed on a site |
| `bmql` | An array declared as `int[]` | The BML type is `integer[]` |
| `gettabledata` | Example passes an Integer array of values | Its syntax says `String[]` |
| `urldatabypostasync` | One example leaves out `callbackActionVarName` | Its syntax requires it |
| `BM_UNCHANGED_DATE` | Example declares the array as `String[]` | The values are dates |
