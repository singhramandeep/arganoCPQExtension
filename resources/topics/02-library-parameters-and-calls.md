# Library parameters, calling other libraries, pass-by-reference
tags: parameter commerce library util library call return type anytype dictionary json pass by reference mutate dummy null helper split large script reuse recursion multiple return values

## Who can call whom
| Caller | `util.x()` | `commerce.x()` |
|---|---|---|
| Util library | yes | **no** |
| Commerce library | yes | yes (same process) |
| Commerce rule / action BML | yes | yes |

Every library called must be listed in the caller's `libraryFunctions` metadata (`03-meta-json.md`).

## Parameters
- Common types: String, Integer, Boolean, Float, Date, String[], String Dictionary, Anytype Dictionary, Json, JsonArray.
- A commerce library with parameters still reads quote attributes directly; parameters carry values that change per call.
- Prefer a few typed parameters over one delimited String the callee must split again.

```bml
// commerce.setLineStatus_c(docNumList String[], newStatus String) returns String
result = stringbuilder();
for line in transactionLine {
	if (findinarray(docNumList, line._document_number) > -1) {
		sbappend(result, line._document_number, "~lineStatus_l~", newStatus, "|");
	}
}
return sbtostring(result);
```
Caller (a line action):
```bml
selectedDocNumList = split(_system_selected_document_number, "~");
return commerce.setLineStatus_c(selectedDocNumList, "ON_HOLD");
```

## Dictionaries and JSON are passed by reference
A `dict(...)`, `json()` or `jsonarray()` passed to a library is the **same object** in the library. Its `put`, `jsonput`, `jsonarrayappend` and `jsonremove` changes are visible to the caller after the call. Oracle's calculation framework relies on this (`27-reference-app-calculation-hooks.md`).
```bml
// Caller
errorJson = json();
responseText = util.callOrderService(payloadText, errorJson);      // the util fills errorJson on failure
if (jsonpathcheck(errorJson, "$.error")) {
	throwerror(jsonget(errorJson, "error", "string", "Order service failed."));
}
```
```bml
// util.callOrderService(payloadText String, errorJson Json) returns String
response = urldata(url, "POST", headers, payloadText);
if (get(response, "Status-Code") <> "200") {
	jsonput(errorJson, "error", "Order service returned " + get(response, "Status-Code"));
	return "";
}
return get(response, "Message-Body");
```
- Use it on purpose (an error object, a counter dictionary) and say so in the header: `errorJson (Json, filled on error)`.
- To protect the caller's object, pass a copy: `jsoncopy(obj)`, `jsonarraycopy(arr)`.
- Strings, numbers, Booleans and Dates are not changed in the caller by reassigning a parameter: return the new value. Do not rely on by-reference behaviour for arrays either: return the array.

## Returning several values
1. **Anytype dictionary** (preferred): `put(resultDict, "isValid", true);` read back with `get(resultDict, "isValid", "boolean")`.
2. **JSON object**, when the result will be sent on or stored as text.
3. **Delimited String** (`"S|Order created|12345"`) only for tiny results; it breaks when a value contains the delimiter.

Build the value with the declared return type: `dict("anytype")` for Anytype Dictionary, `dict("string")` for String Dictionary.

## Ignoring a return value
Assign it to `dummy` (also seen: `null =`):
```bml
dummy = commerce.logStep_c("Pricing", "start");
```

## Splitting a large script
Split when a block can be named and tested alone:
- lookup helpers (util): `getIntegrationSettings(systemName)` returns String Dictionary
- calculation helpers (util): values in, value out
- update builders (commerce): return an update string; the main library appends them

## Recursion (not supported)
Util and Commerce library functions **cannot self-reference** — calling the same library directly or indirectly anywhere in the call chain fails with a compilation error (and a library cannot import itself in `libraryFunctions`).
- To traverse a hierarchy (such as parent → children lines), use an iterative loop over a fixed depth bound (`for level in range(MAX_DEPTH)`) with a queue/frontier array and a parent → children dictionary (`06-line-items.md`).
- Note on sub-doc calls: importing a main-document Commerce library that reads sub-doc attributes into a sub-doc script forces a loop over all line items.
