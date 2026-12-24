# Dates and times
tags: date time strtojavadate datetostr getdate getstrdate system_date adddays minusdays addmonths getdiffindays comparedates isweekend isleap format timezone utc iso timestamp millis expiry effective range business days holiday quarter end of month parse compare comparison difference datediff

## Functions
| Function | Returns | Use |
|---|---|---|
| `getdate()` / `getdate(false)` | Date | now, with / without time (base time zone) |
| `getstrdate()`, `_system_date` | String | today as text |
| `strtojavadate(str, format [, timeZone])` | Date | text → Date (Java patterns) |
| `datetostr(date [, format [, timeZone]])` | String | Date → text |
| `adddays(date, n)` / `minusdays(date, n)` | Date | add / subtract days |
| `addmonths(date, n)` | Date | add months (negative subtracts) |
| `getdiffindays(date1, date2)` | **Float** (see Rules) | days between the dates |
| `comparedates(date1, date2)` | Integer | -1 earlier, 0 equal, 1 later (time included) |
| `isweekend(date)`, `isleap(year)` | Boolean | |
| `getcurrenttimeinmillis()` | Integer | timing (`31-debug-performance.md`) |
`strtodate` is deprecated: use `strtojavadate`.

## Patterns
`yyyy` year, `MM` month, `MMM` short month name, `dd` day, `HH` hour 0-23, `hh a` hour 1-12 with AM/PM, `mm` **minutes**, `ss` seconds, `SSS` milliseconds, `'T'` literal text.
Common formats: `yyyy-MM-dd HH:mm:ss` (most commerce date attributes), `yyyy-MM-dd`, `MM/dd/yyyy`, `MM-dd-yyyy`, `dd-MM-yyyy`, ISO `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'` with `"UTC"`.
**Frequent bugs:** `yyyy-mm-dd` (mm = minutes) and `YYYY` (week-based year, wrong in late December).

## Rules
- Commerce and data-table dates arrive as Strings: check `""`/`isnull` before `strtojavadate` (a bad string throws).
- Parse once, outside line loops.
- Convert with `datetostr` before appending to the update string.
- `getdiffindays`: **not confirmed**, sources disagree. Oracle's help lists a Float (time included); CPQ's function API says the same whole number whichever date comes first. So round it for whole days, and never use its sign to see which date is earlier: use `comparedates`.
- Without a time zone argument the site's base zone is used; pass `"UTC"` (or a zone id such as `"America/Chicago"`) when the value leaves or enters CPQ.
- No `while` loop: scan with `for i in range(MAX)` and `break`.
- Use `datetostr(date, "yyyy")` etc. for parts of a date, not `substring` on date text.

## Read and set
```bml
startDate = getdate(false);                                       // default: today
if (not(isnull(contractStartDate_t)) and contractStartDate_t <> "") {
	startDate = strtojavadate(contractStartDate_t, "yyyy-MM-dd HH:mm:ss");
}
// unknown format: check the length
if (len(dateText) == 10) {
	parsedDate = strtojavadate(dateText, "yyyy-MM-dd");
} else {
	parsedDate = strtojavadate(dateText, "yyyy-MM-dd HH:mm:ss");
}
expiryDate = adddays(getdate(false), 30);
sbappend(result, "1~quoteExpirationDate_t~", datetostr(expiryDate, "yyyy-MM-dd HH:mm:ss"), "|");
```

## Compare
```bml
isExpired = comparedates(expiryDate, getdate(false)) < 0;
// without the time: format and parse back (yyyy-MM-dd text also sorts in date order)
todayDay = strtojavadate(datetostr(getdate(), "yyyy-MM-dd"), "yyyy-MM-dd");
isSameDay = comparedates(todayDay, strtojavadate(datetostr(expiryDate, "yyyy-MM-dd"), "yyyy-MM-dd")) == 0;
```

## Effective date range (blank start or end = open)
```bml
quoteDate = getdate(false);
activePromoList = string[];
promoRecords = bmql("SELECT PromoCode, StartDate, EndDate FROM PromoTable WHERE Active = 'Y'");
for promoRecord in promoRecords {
	isAfterStart = true;
	isBeforeEnd = true;
	if (get(promoRecord, "StartDate") <> "") {
		isAfterStart = comparedates(quoteDate, strtojavadate(get(promoRecord, "StartDate"), "MM/dd/yyyy")) >= 0;
	}
	if (get(promoRecord, "EndDate") <> "") {
		isBeforeEnd = comparedates(quoteDate, strtojavadate(get(promoRecord, "EndDate"), "MM/dd/yyyy")) <= 0;
	}
	if (isAfterStart and isBeforeEnd) {
		append(activePromoList, get(promoRecord, "PromoCode"));
	}
}
```
For a Date column, `getdate(record, "StartDate")` returns a Date directly.

## Days between, parts of a date, end of month
```bml
termDays = integer(round(getdiffindays(startDate, endDate), 0));
today = getdate(false);
yearNum = atoi(datetostr(today, "yyyy"));
monthNum = atoi(datetostr(today, "MM"));
quarterNum = ((monthNum - 1) / 3) + 1;                            // Integer division
firstOfMonth = strtojavadate(datetostr(today, "yyyy-MM") + "-01", "yyyy-MM-dd");
lastOfMonth = minusdays(addmonths(firstOfMonth, 1), 1);
fiscalLabel = "FY" + string(yearNum) + "-Q" + string(quarterNum);
```

## Add business days (weekends and holidays skipped)
Keep holidays in a data table.
```bml
BUSINESS_DAYS = 5;
MAX_SCAN_DAYS = 60;
holidayDict = dict("string");                                     // Key: yyyy-MM-dd, Value: holiday name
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
	if (not(isweekend(dueDate)) and not(containskey(holidayDict, datetostr(dueDate, "yyyy-MM-dd")))) {
		daysAdded = daysAdded + 1;
	}
}
```

## Time zones and ISO dates for integrations
```bml
isoNow = datetostr(getdate(), "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "UTC");              // send
isoText = jsonget(responseJson, "createdDate", "string", "");                       // e.g. 2026-03-07T14:05:09Z
createdDate = strtojavadate(replace(replace(isoText, "T", " "), "Z", ""), "yyyy-MM-dd HH:mm:ss", "UTC");
localText = datetostr(createdDate, "MM/dd/yyyy hh:mm a", "America/New_York");      // show
```
