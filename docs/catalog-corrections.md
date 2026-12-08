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
