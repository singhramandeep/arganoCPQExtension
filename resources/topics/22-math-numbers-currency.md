# Numbers, rounding and currency
tags: math number round ceil fabs fmod modulo % remainder integer division integer() conversion percent margin discount divide by zero currency formatascurrency getcurrencyvalue money pow sqrt tolerance

| Function | Returns | Use |
|---|---|---|
| `round(x, decimals)` | Float | money and percentages: `round(price, 2)` |
| `ceil(x)` | Float | round **up** to a whole number |
| `integer(x)` | Integer | **drops** the decimals (14.9 → 14); for positive numbers this rounds down |
| `fabs(x)` | Float | absolute value |
| `x % y` | Integer | remainder of Integer division |
| `fmod(x, y)` | Float | remainder for Floats |
| `pow(x, y)`, `sqrt(x)` | Float | powers, roots |
| `max(array)`, `min(array)` | number or Date | take an Integer, Float or Date **array** |
| `formatascurrency(x [, currencyCode])` | String | display text, e.g. `"€32,15"` |
| `getcurrencyvalue(text [, currencyCode])` | Float | `"€32,15"` → 32.15 |

There is **no** `float()` and **no** `floor()` in BML.

## Integer and Float
- Integer / Integer is Integer division: `7 / 2` is `3`. For decimals make one side a Float: `qty / 2.0`, `(qty * 1.0) / packSize`.
- Integer mixed with Float gives a Float.
- `ceil` and `round` return Floats: wrap with `integer(...)` for an Integer attribute or an index: `integer(ceil(qty / 12.0))`.
- Round to the nearest whole number as an Integer: `integer(round(x, 0))`, never `integer(x)` alone.

## Money
- Keep full precision while calculating; round each value when you write it: `string(round(netPrice, 2))`.
- Decide once per process whether a total is the sum of rounded line values or the rounded sum, and use the same rule in every script.
- Prices are never negative but can be 0: guard every division.
- `formatascurrency` (transaction currency in commerce, user currency otherwise, or the code passed) is for **display only**: messages, HTML, document JSON. Never write it to a numeric attribute or send it to another system as a number.
- Floats are not exact: compare with a tolerance, not `==`.

## Examples
```bml
// Packs needed and remainder
PACK_SIZE = 12;
qty = line.requestedQuantity_l;
packsNeeded = integer(ceil(qty / (PACK_SIZE * 1.0)));            // 25 → 3
leftover = qty % PACK_SIZE;                                       // 25 → 1

// Net price, margin with a zero guard
netPrice = line._price_list_price_each * (1 - line.discountPercent_l / 100.0);
marginPct = 0.0;
if (netPrice > 0) {
	marginPct = (netPrice - line.unitCost_l) / netPrice * 100;
}
sbappend(result, line._document_number, "~netPrice_l~", string(round(netPrice, 2)), "|");
sbappend(result, line._document_number, "~marginPercent_l~", string(round(marginPct, 2)), "|");

// Tolerance compare
TOLERANCE = 0.005;
isTotalMatching = fabs(calculatedTotal - _transaction_transaction_total) < TOLERANCE;

// Months between dates, rounded up
termMonths = integer(ceil(getdiffindays(startDate, endDate) / 30.4375));

// Display text
amountText = formatascurrency(line.netAmount_l);                  // e.g. "$1,250.00"
eurText = formatascurrency(1250.5, "EUR");                        // e.g. "€1.250,50"
```

## Share of total per line
Two passes: total first, then each line.
```bml
quoteTotal = 0.0;
for line in transactionLine {
	quoteTotal = quoteTotal + line.netAmount_l;
}
result = stringbuilder();
for line in transactionLine {
	sharePct = 0.0;
	if (quoteTotal > 0) {
		sharePct = line.netAmount_l / quoteTotal * 100;
	}
	sbappend(result, line._document_number, "~shareOfTotal_l~", string(round(sharePct, 2)), "|");
}
return sbtostring(result);
```
Text ↔ number conversions: `21-strings-split-join.md`.
