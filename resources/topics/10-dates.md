# Dates and times
tags: date time strtojavadate datetostr getdate getstrdate system_date adddays minusdays addmonths getdiffindays comparedates isweekend isleap format timezone utc iso timestamp millis expiry expiration valid until effective date range business days working days holiday weekend age days between year month day quarter

## The functions
| Function | Returns | Use |
|---|---|---|
| `getdate()` / `getdate(false)` | Date | Now, with / without time (base time zone) |
| `getstrdate()` | String | Today as a string |
| `_system_date` | String | Today as a string (system variable) |
| `strtojavadate(str, format [, timeZone])` | Date | String → Date (Java patterns) |
| `datetostr(date [, format [, timeZone]])` | String | Date → String |
| `adddays(date, n)` / `minusdays(date, n)` | Date | Add / subtract days |
| `addmonths(date, n)` | Date | Add months (negative subtracts) |
| `getdiffindays(date1, date2)` | **Float** | Days from date1 to date2 (includes the time part) |
| `comparedates(date1, date2)` | Integer | **-1** if date1 is earlier, **0** if equal, **1** if later (time included) |
| `isweekend(date)` | Boolean | Saturday or Sunday |
| `isleap(year)` | Boolean | Leap year |
| `getcurrenttimeinmillis()` | Integer | For timing code |

`strtodate` is deprecated: use `strtojavadate`.

## Format patterns
| Pattern | Meaning | Example |
|---|---|---|
| `yyyy` | year | 2026 |
| `MM` / `MMM` | month number / short name | 03 / Mar |
| `dd` | day of month | 07 |
| `HH` / `hh a` | hour 0-23 / 1-12 with AM/PM | 14 / 02 PM |
| `mm` | **minutes** | 05 |
| `ss` / `SSS` | seconds / milliseconds | 09 / 120 |
| `'T'` | literal text in quotes | `yyyy-MM-dd'T'HH:mm:ss` |

Formats used most in the team's code: `yyyy-MM-dd HH:mm:ss`, `yyyy-MM-dd`, `MM-dd-yyyy`, `MM/dd/yyyy HH:mm:ss`, `MM/dd/yyyy`, `dd-MM-yyyy`, and ISO `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'` with `"UTC"`.

**Common bugs found in the samples:** `yyyy-mm-dd` (mm = minutes, so the month is wrong) and `YYYY` (week-based year: wrong in the last days of December). Always write `yyyy-MM-dd`.

## Example 1: read a date attribute safely
Commerce and data-table dates come in as Strings. Check for blank before parsing.
```bml
startDate = getdate(false);                                   // default: today
if (not(isnull(contractStartDate_t)) and contractStartDate_t <> "") {
	startDate = strtojavadate(contractStartDate_t, "yyyy-MM-dd HH:mm:ss");
}
```
If you are not sure which format the string uses, check its length first:
```bml
if (len(dateText) == 10) {
	parsedDate = strtojavadate(dateText, "yyyy-MM-dd");
} else {
	parsedDate = strtojavadate(dateText, "yyyy-MM-dd HH:mm:ss");
}
```

## Example 2: set a date attribute (return string)
Convert the Date to a String first (Rule 1 of "Setting attributes").
```bml
expiryDate = adddays(getdate(false), 30);
result = stringbuilder();
sbappend(result, "1~quoteExpirationDate_t~", datetostr(expiryDate, "yyyy-MM-dd HH:mm:ss"), "|");
return sbtostring(result);
```
Use the format the site's date attributes expect; the team's code mostly uses `yyyy-MM-dd HH:mm:ss`.

## Example 3: compare dates and check expiry
`comparedates` returns -1 / 0 / 1. Compare with `<`, `==`, `>` against 0, which reads clearly.
```bml
today = getdate(false);
expiryDate = strtojavadate(quoteExpirationDate_t, "yyyy-MM-dd HH:mm:ss");
isExpired = comparedates(expiryDate, today) < 0;              // expiry before today
```
To compare dates **without the time**, format both to `yyyy-MM-dd` and parse them back (or compare the strings: `yyyy-MM-dd` strings sort in date order):
```bml
todayDay = strtojavadate(datetostr(getdate(), "yyyy-MM-dd"), "yyyy-MM-dd");
expiryDay = strtojavadate(datetostr(expiryDate, "yyyy-MM-dd"), "yyyy-MM-dd");
isSameDay = comparedates(todayDay, expiryDay) == 0;
```

## Example 4: is a date inside an effective range (data table rows)
A common pattern: price or promo rows with optional start and end dates.
```bml
quoteDate = getdate(false);
promoRecords = bmql("SELECT PromoCode, StartDate, EndDate FROM PromoTable WHERE Active = 'Y'");
activePromoList = string[];
for promoRecord in promoRecords {
	startText = get(promoRecord, "StartDate");
	endText = get(promoRecord, "EndDate");
	isAfterStart = true;                                      // blank start = no lower limit
	isBeforeEnd = true;                                       // blank end = no upper limit
	if (startText <> "") {
		isAfterStart = comparedates(quoteDate, strtojavadate(startText, "MM/dd/yyyy")) >= 0;
	}
	if (endText <> "") {
		isBeforeEnd = comparedates(quoteDate, strtojavadate(endText, "MM/dd/yyyy")) <= 0;
	}
	if (isAfterStart and isBeforeEnd) {
		append(activePromoList, get(promoRecord, "PromoCode"));
	}
}
```
For a Date column, `getdate(promoRecord, "StartDate")` returns a Date directly.

## Example 5: days between two dates
`getdiffindays` returns a Float and counts the time part, so round it for whole days.
```bml
startDate = strtojavadate(contractStartDate_t, "yyyy-MM-dd HH:mm:ss");
endDate = strtojavadate(contractEndDate_t, "yyyy-MM-dd HH:mm:ss");
termDays = integer(round(getdiffindays(startDate, endDate), 0));
termMonths = integer(round(termDays / 30.4375, 0));           // approximate months
result = stringbuilder();
sbappend(result, "1~termDays_t~", string(termDays), "|");
return sbtostring(result);
```

## Example 6: add business days (skip weekends and holidays)
BML has no while loop: loop over a fixed range and stop when done. Keep holidays in a data table, not in the code.
```bml
BUSINESS_DAYS = 5;
MAX_SCAN_DAYS = 60;
holidayDict = dict("string");                                 // Key: yyyy-MM-dd, Value: holiday name
holidayRecords = bmql("SELECT HolidayDate, HolidayName FROM HolidayCalendar");
for holidayRecord in holidayRecords {
	put(holidayDict, get(holidayRecord, "HolidayDate"), get(holidayRecord, "HolidayName"));
}

dueDate = getdate(false);
daysAdded = 0;
for i in range(MAX_SCAN_DAYS) {
	if (daysAdded >= BUSINESS_DAYS) {
		break;
	}
	dueDate = adddays(dueDate, 1);
	isHoliday = containskey(holidayDict, datetostr(dueDate, "yyyy-MM-dd"));
	if (not(isweekend(dueDate)) and not(isHoliday)) {
		daysAdded = daysAdded + 1;
	}
}
dueDateText = datetostr(dueDate, "yyyy-MM-dd HH:mm:ss");
```

## Example 7: parts of a date (year, month, quarter, end of month)
Use `datetostr` with a single pattern, then convert; avoid `substring` on date strings (it breaks when the format changes).
```bml
today = getdate(false);
yearNum = atoi(datetostr(today, "yyyy"));
monthNum = atoi(datetostr(today, "MM"));
dayNum = atoi(datetostr(today, "dd"));
quarterNum = ((monthNum - 1) / 3) + 1;                        // Integer division
firstOfMonth = strtojavadate(datetostr(today, "yyyy-MM") + "-01", "yyyy-MM-dd");
lastOfMonth = minusdays(addmonths(firstOfMonth, 1), 1);
fiscalLabel = "FY" + string(yearNum) + "-Q" + string(quarterNum);
```

## Example 8: time zones and ISO dates for integrations
```bml
// Out: send UTC ISO-8601 to an external system
isoNow = datetostr(getdate(), "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "UTC");

// In: parse an ISO date from a JSON response
isoText = jsonget(responseJson, "createdDate", "string");          // e.g. 2026-03-07T14:05:09Z
createdDate = strtojavadate(replace(replace(isoText, "T", " "), "Z", ""), "yyyy-MM-dd HH:mm:ss", "UTC");

// Show it in a user's zone
localText = datetostr(createdDate, "MM/dd/yyyy hh:mm a", "America/New_York");
```
Without a time zone argument, functions use the site's base time zone; pass `"UTC"` (or a zone id like `"America/Chicago"`) whenever the value leaves or enters CPQ.

## Example 9: age of a quote / timestamp in a log
```bml
createdDate = strtojavadate(createdDate_t, "yyyy-MM-dd HH:mm:ss");
ageDays = getdiffindays(createdDate, getdate());
isStale = ageDays > 90.0;
stamp = datetostr(getdate(), "yyyy-MM-dd HH:mm:ss");
```

## Rules
- Check for `""` / `isnull` before `strtojavadate`; a bad string throws an error.
- Parse once, outside line loops; keep the Date in a variable.
- `MM` month, `mm` minutes; `yyyy`, not `YYYY`.
- Convert Dates with `datetostr` before appending them or returning them in a set-attribute string.
- `getdiffindays` is a Float; round before showing whole days.
- Timing code: `startMs = getcurrenttimeinmillis(); … logtime("tag", getcurrenttimeinmillis() - startMs);` (see "Debugging and performance").
