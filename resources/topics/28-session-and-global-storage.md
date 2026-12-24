# Session and site-wide storage: usersession* and globaldict*
tags: session user session cache usersessionset usersessionget usersessionremove global dictionary globaldictset globaldictget globaldictremove cache store value between scripts flag time to live

BML variables live only while one script runs. To keep a value longer, use the user's session cache or the site-wide global dictionary. Both are **caches**: a value can be missing at any time, so always handle "not found".

## User session: one user, while logged in
| Function | Returns | Notes |
|---|---|---|
| `usersessionset(key, value)` | | stores a String, number or JSON value |
| `usersessionget(key [, valueType])` | the value, or **null** if not found | `valueType` default `"string"`; `"json"` for JSON objects |
| `usersessionremove(key)` | Boolean | `true` if removed, `false` if the key did not exist |

- Values last while the session is active; they are removed at logout, session expiry or server restart.
- Limit: **25,000 characters** per user's session cache (since 20A). Store small values, not whole payloads.
- **Not available in Collaborative Quoting.**
- The session spans every quote and tab the user has open: put the transaction id in the key when the value belongs to one quote (`"region_" + _system_buyside_id`).
- NULL and blank Integer values are different: NULL is stored as 0, blank as `""`.

### Cache an expensive lookup for the session
```bml
cacheKey = "region_" + _transaction_customer_id;
region = usersessionget(cacheKey);
if (isnull(region) or region == "") {
	region = "";
	customerId = _transaction_customer_id;
	regionRecords = bmql("SELECT Region FROM CustomerRegions WHERE CustomerId = $customerId");
	for regionRecord in regionRecords {
		region = get(regionRecord, "Region");
	}
	usersessionset(cacheKey, region);
}
```

### Pass data between scripts of the same user flow
One library stores a value, a later one in the same flow reads and removes it:
```bml
// first library (for example, a "before" modify step)
contextJson = json();
jsonput(contextJson, "startedAt", getcurrenttimeinmillis());
jsonput(contextJson, "source", "massUpdate");
usersessionset("massUpdateContext_" + _system_buyside_id, contextJson);
```
```bml
// later library
contextKey = "massUpdateContext_" + _system_buyside_id;
contextJson = usersessionget(contextKey, "json");
isMassUpdate = false;
if (not(isnull(contextJson))) {
	isMassUpdate = jsonget(contextJson, "source", "string", "") == "massUpdate";
	removed = usersessionremove(contextKey);                      // clean up after use
}
```
Prefer parameters (`02-library-parameters-and-calls.md`) when one library calls the other directly; the session is for steps that do not call each other.

## Global dictionary: every user, site-wide
| Function | Returns | Notes |
|---|---|---|
| `globaldictset(key, value [, minTimeToLive [, isolate]])` | String | value is a **String**; adds or updates. `minTimeToLive` in minutes (default 1440); `isolate` true saves it in its own transaction |
| `globaldictget(key [, updateTimeToLive])` | String, or **null** if not found | `updateTimeToLive` true extends the entry's life |
| `globaldictremove(key)` | Boolean | `true` if removed, `false` if the key did not exist |

- Shared by **all users** of the site: store only small, non-sensitive Strings (flags, small reference values). Never credentials or customer data.
- Do not use it for per-quote or per-user data.

### Site-wide debug switch
For one script, use the local `DEBUG_PRINT` instead (`31-debug-performance.md`): the editor cannot see whether a site-wide switch is on, so it still reports the prints behind it.
```bml
dummy = globaldictset("pricingDebug", "Y");                       // set from an admin action
isDebug = globaldictget("pricingDebug") == "Y";                   // read in any script; null compares as not "Y"
dummy = globaldictremove("pricingDebug");                         // switch off
```

## Choosing
| Need | Use |
|---|---|
| value for one script | a variable |
| value passed to a called library | a parameter |
| value for one user across actions, or a per-session cache | `usersessionset` / `usersessionget` |
| small flag or value for everyone | `globaldictset` / `globaldictget` |
| data that must survive restarts, or be audited | a data table (`11-data-tables-bmql.md`) |
