# Showing custom content on the quote with HTML attributes
tags: html attribute display read-only text html table status bar progress warning banner message css class style inline escape html() xss stringbuilder layout

A commerce attribute that the layout renders as HTML can show warning banners, a status bar, or a table of results. The BML only builds an **HTML String**. Which attribute type and layout setting render it is configured in CPQ admin; if the site's choice is not in the workspace metadata, ask the user.

## Two ways to fill it
| Pattern | BML |
|---|---|
| **A. Write it with the update string** | a modify library returns `"1~warningsHtml_t~" + html + "|"`. Use when the HTML depends on an action (save, integration call). |
| **B. Return the HTML only** | a String library returns the HTML, without the `1~...~` wrapper; used as the attribute's default BML or called by another library that writes it. Use when the HTML is recalculated from current values (status bar, warnings). |

## Rules
1. Escape every value that comes from users or other systems with `html(value)`: it neutralises `<`, `>` and `&` (Oracle's XSS advice). Markup you write yourself is not escaped.
2. Pattern A: the HTML must not contain `|` or `~`. Clean values first: `replace(replace(value, "|", "/"), "~", "-")`.
3. Build with `stringbuilder()`.
4. Prefer inline `style='...'`. CSS classes work only if the site stylesheet defines them.
5. Return `""` (or clear the attribute) when there is nothing to show.
6. Single quotes inside HTML (`<div style='color:red'>`) avoid escaping double quotes in BML.
7. Keep it small: large tables slow the page.

## Example 1: warning banner (pattern A)
```bml
BOX_STYLE = "border:1px solid #E0A800;background:#FFF8E1;padding:8px;margin:4px 0;";
warningList = string[];
result = stringbuilder();
htmlSb = stringbuilder();

for line in transactionLine {
	if (line._parent_doc_number == "" and line._price_unit_price_each == 0) {
		append(warningList, "Line " + string(line._group_sequence_number) + " (" + line._part_number + ") has no price.");
	}
}
if (_transaction_customer_id == "") {
	append(warningList, "No customer selected.");
}
if (isempty(warningList)) {
	sbappend(result, "1~quoteWarningsHtml_t~|");                 // clear
	return sbtostring(result);
}

sbappend(htmlSb, "<div style='", BOX_STYLE, "'><b>&#9888; Please check:</b>");
for warningText in warningList {
	safeText = html(replace(replace(warningText, "|", "/"), "~", "-"));
	sbappend(htmlSb, "<div>", safeText, "</div>");
}
sbappend(htmlSb, "</div>");
sbappend(result, "1~quoteWarningsHtml_t~", sbtostring(htmlSb), "|");
return sbtostring(result);
```

## Example 2: status progress bar (pattern B)
Keep the steps in arrays, not one variable per step:
```bml
STEP_CODES = string[]{"created", "in progress", "approved", "sent to customer", "order placed"};
STEP_LABELS = string[]{"Created", "In Progress", "Approved", "Sent", "Ordered"};
DONE_COLOR = "#BCEB3C";
CURRENT_COLOR = "#BFECFF";
TODO_COLOR = "#E0E0E0";
REJECTED_COLOR = "#FF6B6B";

currentStatus = lower(trim(status_t));
isRejected = currentStatus == "rejected";
currentIndex = findinarray(STEP_CODES, currentStatus);
if (currentIndex == -1) {
	currentIndex = 0;
}
htmlSb = stringbuilder();
sbappend(htmlSb, "<div style='display:flex;gap:6px;font-size:12px;'>");
for i in range(sizeofarray(STEP_CODES)) {
	color = TODO_COLOR;
	if (i < currentIndex) {
		color = DONE_COLOR;
	} elif (i == currentIndex) {
		color = CURRENT_COLOR;
		if (isRejected) {
			color = REJECTED_COLOR;
		}
	}
	sbappend(htmlSb, "<div style='flex:1;text-align:center;padding:6px;border-radius:12px;background:", color, ";'>", STEP_LABELS[i], "</div>");
}
sbappend(htmlSb, "</div>");
return sbtostring(htmlSb);
```
Where a "rejected" quote sits on the bar is a business decision; here the first step turns red when the status is not one of the steps.

## Example 3: reusable table util
Pass rows as a JSON array, not as `"a##b$$c##d"` text, so values can hold any character.
```bml
// util.rowsToHtmlTable(columnLabels String[], columnKeys String[], rows JsonArray) returns String
CELL_STYLE = "border:1px solid #999;padding:4px;";
htmlSb = stringbuilder();
sbappend(htmlSb, "<table style='border-collapse:collapse;'><tr>");
for label in columnLabels {
	sbappend(htmlSb, "<th style='", CELL_STYLE, "background:#EEE;'>", html(label), "</th>");
}
sbappend(htmlSb, "</tr>");
rowCount = jsonarraysize(rows);
for i in range(rowCount) {
	row = jsonarrayget(rows, i, "json");
	sbappend(htmlSb, "<tr>");
	for key in columnKeys {
		sbappend(htmlSb, "<td style='", CELL_STYLE, "'>", html(jsonget(row, key, "string", "")), "</td>");
	}
	sbappend(htmlSb, "</tr>");
}
if (rowCount == 0) {
	sbappend(htmlSb, "<tr><td colspan='", string(sizeofarray(columnKeys)), "' style='", CELL_STYLE, "'>No data</td></tr>");
}
sbappend(htmlSb, "</table>");
return sbtostring(htmlSb);
```
Caller: `sbappend(result, "1~availabilityHtml_t~", replace(replace(util.rowsToHtmlTable(labels, keys, rows), "|", "/"), "~", "-"), "|");`
