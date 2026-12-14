# File attachments: reading uploads and sending files
tags: attachment file upload getattachmentdata filename filecontent mimetype base64 decodebase64 encodebase64 csv import bytearray send file integration

`getattachmentdata(attachmentId [, asBytes])` reads a File Attachment attribute:
```bml
fileDict = getattachmentdata(attachment_t);                       // Dict<anytype>
fileName = get(fileDict, "filename", "string");
fileBase64 = get(fileDict, "filecontent", "string");              // Base64 text (default)
mimeType = get(fileDict, "mimetype", "string");
```
- Pass the attachment attribute itself (`attachment_t`, `line.attachment_l_c`); list it in the metadata.
- `asBytes`: `false` (default) = Base64 String; `true` = byte array.
- The result is an anytype dictionary: use the typed `get(dict, key, "string")`.
- Check the attribute is not blank before reading.

## Send a file to another system
Most APIs accept Base64 in JSON. `filecontent` is already Base64: do **not** `encodebase64` it again.
```bml
attachmentArray = jsonarray();
if (not(isnull(attachment_t)) and attachment_t <> "") {
	fileDict = getattachmentdata(attachment_t);
	attachmentJson = json();
	jsonput(attachmentJson, "DatatypeCode", "FILE");
	jsonput(attachmentJson, "FileName", get(fileDict, "filename", "string"));
	jsonput(attachmentJson, "Title", "Order Header File");
	jsonput(attachmentJson, "FileContents", get(fileDict, "filecontent", "string"));
	jsonarrayappend(attachmentArray, attachmentJson);
}
jsonput(orderPayload, "attachments", attachmentArray);
```
Line attachments work the same way inside the line loop.

## Read an uploaded CSV
Decode, split into rows and cells, and map cells by the header row's names:
```bml
// returns the rows as JSON array text; importFile_t has a header row, e.g. partNumber,quantity
rows = jsonarray();
if (isnull(importFile_t) or importFile_t == "") {
	return jsonarraytostr(rows);
}
fileText = decodebase64(get(getattachmentdata(importFile_t), "filecontent", "string"));
fileText = replace(fileText, "\r", "");                           // Windows line ends
lineList = split(trim(fileText), "\n");
headerList = string[];
for rowIndex in range(sizeofarray(lineList)) {
	cellList = split(lineList[rowIndex], ",");
	if (rowIndex == 0) {
		headerList = cellList;
	} elif (trim(lineList[rowIndex]) <> "") {
		row = json();
		for colIndex in range(sizeofarray(headerList)) {
			cellValue = "";
			if (colIndex < sizeofarray(cellList)) {
				cellValue = cellList[colIndex];
			}
			jsonput(row, headerList[colIndex], cellValue);
		}
		jsonarrayappend(rows, row);
	}
}
return jsonarraytostr(rows);
```
Then add the rows as lines with `addpartstotransaction` (`08-adding-and-removing-lines.md`).
- Simple splitting does not handle commas inside quoted values; ask for `;` or tab delimiters if values can contain commas.
- `.xlsx` files are binary archives: decoding them gives garbage. Ask for CSV.
- Validate every value (`isnumber` before `atoi`) and report bad rows instead of failing on the first.

## Store name and content in attributes
Possible (Base64 has no `~` or `|`), but text attributes have size limits; send large files to the target system directly. When repeating a block per attachment attribute, check each block uses its own variables.

Never `print` file content in production code.
