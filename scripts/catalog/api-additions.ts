// What CPQ's own function API (GET /rest/v19/bml/common/functions) adds to Oracle's help pages, in our own words.
// Signatures live in api-syntax.json. Examples here are ours, except the ones a caution marks as Oracle's.

export interface Addition {
  /** Facts from the API: limits, edge cases, defaults. */
  rules?: string[];
  /** Short examples, shown before the ones from the help pages. */
  examples?: string[];
  /** Where Oracle's documentation may be wrong, and why. */
  cautions?: string[];
  /** Replaces the help page's description (only for entries it does not have or gets wrong). */
  description?: string;
  /** Parameter descriptions, by parameter name. */
  parameters?: Record<string, string>;
  /** For statements, which the API describes without a call syntax. */
  syntax?: string;
  /** Help page notes and examples with one of these texts contradict the API and are left out. Listed in docs/catalog-corrections.md. */
  wrongTexts?: string[];
}

const LOOPBACK = "Only for calls to the same site. True (the default) keeps the call inside the site; false sends it out through the internet and back.";
const TIMEOUT = "Time limit in milliseconds. Overrides the site option 'BML URL Function Timeout'.";
const HEADERS = "HTTP headers as a String dictionary.";
const PRICING = 'When the new lines are priced: "beforeInsert", "afterInsert" or "none". Left out or empty: before and after.';
const JSON_LOOP = "A JSON array cannot be looped over directly: use for i in range(jsonarraysize(items)) and read each item with jsonarrayget(items, i, \"json\").";
const JSON_LOOP_EXAMPLE = 'items = jsonarray("[{\\"sku\\":\\"P1\\"},{\\"sku\\":\\"P2\\"}]");\nfor i in range(jsonarraysize(items)) {\n\titem = jsonarrayget(items, i, "json");\n\tprint(jsonget(item, "sku")); // P1, P2\n}';
const SYSTEM_DEBUG = "To debug it in Configuration, set the context parameters to a real transaction and root line, for example bsId=123456,documentNumber=2.";

function arrayRules(type: string): string[] {
  return [`A negative size, for example ${type}[-9], throws an error.`, "The size jNaN gives an array of size 0."];
}

export const ADDITIONS: Readonly<Record<string, Addition>> = {
  // String
  atof: { rules: ['atof("") throws an error. Check with isnumber first.'], examples: ['priceText = "12.50";\nprice = 0.0;\nif (isnumber(priceText)) {\n\tprice = atof(priceText);\n}\nprint(price); // 12.5'] },
  atoi: { rules: ['atoi("") throws an error. Check with isnumber first.'], examples: ['qty = atoi("25");\nprint(qty + 5); // 30'] },
  decodebase64: { rules: ["Turns Base64 text back into plain text."], examples: ['encoded = encodebase64("abc");\nprint(decodebase64(encoded)); // abc'] },
  encodebase64: { examples: ['credentials = encodebase64("user:secret");\nauthHeader = "Basic " + credentials;'] },
  endswith: { rules: ["Case-sensitive."], examples: ['print(endswith("PUMP-100-EU", "-EU")); // true\nprint(endswith("PUMP-100-EU", "-eu")); // false'] },
  startswith: { rules: ["Case-sensitive."], examples: ['print(startswith("PUMP-100", "PUMP")); // true\nprint(startswith("PUMP-100", "pump")); // false'] },
  formatascurrency: { rules: ["Without a currency code it uses the transaction's currency in Commerce, and the user's currency elsewhere."], examples: ['label = formatascurrency(32.15, "EUR");\nprint(label); // €32,15'] },
  getcurrencyvalue: { rules: ["Without a currency code it uses the transaction's currency in Commerce, and the user's currency elsewhere."], examples: ['amount = getcurrencyvalue("€32,15", "EUR");\nprint(amount); // 32.15'] },
  find: {
    rules: ["Case-sensitive.", "start defaults to 0 and end to the length of the text.", 'find("", "") returns 0.', "Returns -1 when start is past the end of the text."],
    examples: ['partNumber = "PUMP-100-EU";\npos = find(partNumber, "-");\nprint(pos); // 4\nprint(find(partNumber, "-", pos + 1)); // 8\nprint(find(partNumber, "xyz")); // -1'],
  },
  html: { rules: ["An empty string returns an empty string."], examples: ['safeText = html("<b>Tom & Co</b>");\nprint(safeText); // &lt;b&gt;Tom &amp; Co&lt;/b&gt;'] },
  isnumber: { rules: ["An empty string returns false."], examples: ['print(isnumber("12.5")); // true\nprint(isnumber("12a")); // false\nprint(isnumber("")); // false'] },
  join: { wrongTexts: ["Specifies where to put a space between the strings"], parameters: { delimiter: "The text to put between the values. An empty string is allowed." }, rules: ["An empty array returns an empty string.", "An empty delimiter puts the values together with nothing between them."], examples: ['parts = string[]{"P1", "P2", "P3"};\nprint(join(parts, ",")); // P1,P2,P3\nprint(join(parts, "")); // P1P2P3'] },
  len: { rules: ["Spaces count.", "An empty string returns 0."], examples: ['print(len("PUMP 100")); // 8\nprint(len("")); // 0'] },
  lower: { examples: ['if (lower("Yes") == "yes") {\n\tprint("same text, whatever the case");\n}'] },
  upper: { examples: ['print(upper("pump-100")); // PUMP-100'] },
  replace: {
    rules: ["Case-sensitive.", 'An empty old text throws an error, for example replace("abc", "", "1").'],
    examples: ['print(replace("a-b-c", "-", "/")); // a/b/c\nprint(replace("a-b-c", "-", "/", 1)); // a/b-c'],
  },
  split: {
    rules: ["An empty text returns an array with one empty element.", "An empty separator splits every character."],
    examples: ['parts = split("P1~P2~P3", "~");\nprint(sizeofarray(parts)); // 3\nprint(parts[0]); // P1'],
  },
  string: { rules: ["Passing a String is a compile error."], examples: ['text = "Qty: " + string(4);\nprint(text); // Qty: 4'] },
  substring: {
    rules: ["end defaults to the length of the text.", "A negative start or end counts from the end of the text."],
    examples: ['code = "PUMP-100";\nprint(substring(code, 0, 4)); // PUMP\nprint(substring(code, 5)); // 100\nprint(substring(code, -3)); // 100'],
  },
  trim: { rules: ["An empty string returns an empty string."], examples: ['print(trim("  PUMP-100  ")); // PUMP-100'] },

  // Math. In BML, NaN is the number -999999 and jNaN is the real "not a number".
  acos: { rules: ["Returns NaN for a value above 1."], examples: ["angle = acos(1.0);\nprint(angle); // 0.0"] },
  asin: { rules: ["Returns NaN for a value above 1."], examples: ["angle = asin(0.0);\nprint(angle); // 0.0"] },
  atan: { examples: ["angle = atan(0.0);\nprint(angle); // 0.0"] },
  ceil: { rules: ["A value between -1 and 0 returns negative zero."], examples: ["boxes = integer(ceil(25 / 12.0));\nprint(boxes); // 3"] },
  cos: { examples: ["print(cos(0.0)); // 1.0"] },
  cosh: { examples: ["print(cosh(0.0)); // 1.0"] },
  exp: { examples: ["print(exp(1.0)); // 2.718281828459045"] },
  fabs: { examples: ["difference = fabs(10.0 - 12.5);\nprint(difference); // 2.5"] },
  fmod: { rules: ["fmod(0, 0) returns NaN."], examples: ["print(fmod(17.0, 3.0)); // 2.0"] },
  hypot: { rules: ["Negative numbers are allowed."], examples: ["print(hypot(3.0, 4.0)); // 5.0"] },
  integer: { examples: ["print(integer(14.9)); // 14\nprint(integer(round(14.9, 0))); // 15"] },
  ln: { rules: ["ln(0) is negative infinity."], examples: ["print(ln(1.0)); // 0.0"] },
  log: { examples: ["print(log(1000.0)); // 3.0"] },
  pow: { examples: ["print(pow(2.0, 3.0)); // 8.0"] },
  round: { wrongTexts: ["Optional: Specifies the number of decimal places"], rules: ["Give the number of decimals: the API lists it as required."], examples: ["price = round(12.345, 1);\nprint(price); // 12.3\nqty = integer(round(2.7, 0));\nprint(qty); // 3"], parameters: { y: "The number of decimal places to round to." } },
  sin: { examples: ["print(sin(0.0)); // 0.0"] },
  sinh: { examples: ["print(sinh(0.0)); // 0.0"] },
  sqrt: { rules: ["A negative number returns NaN."], examples: ["print(sqrt(16.0)); // 4.0"] },
  tan: { examples: ["print(tan(0.0)); // 0.0"] },
  tanh: { examples: ["print(tanh(0.0)); // 0.0"] },
  NaN: { rules: ["Use jNaN instead: NaN is the ordinary number -999999."] },
  jNaN: { rules: ["Stands for a value that is not a number."] },

  // Date
  adddays: { rules: ["A negative number of days goes back in time."], examples: ['startDate = strtojavadate("2026-01-30", "yyyy-MM-dd");\nendDate = adddays(startDate, 3);\nprint(datetostr(endDate, "yyyy-MM-dd")); // 2026-02-02'] },
  minusdays: { rules: ["A negative number of days goes forward in time."], examples: ['dueDate = strtojavadate("2026-02-02", "yyyy-MM-dd");\nprint(datetostr(minusdays(dueDate, 3), "yyyy-MM-dd")); // 2026-01-30'] },
  addmonths: { examples: ['startDate = strtojavadate("2026-01-15", "yyyy-MM-dd");\nprint(datetostr(addmonths(startDate, 2), "yyyy-MM-dd")); // 2026-03-15'] },
  comparedates: {
    rules: ["The time of day counts too."],
    examples: ['first = strtojavadate("2026-01-01", "yyyy-MM-dd");\nsecond = strtojavadate("2026-02-01", "yyyy-MM-dd");\nprint(comparedates(first, second)); // -1\nprint(comparedates(second, first)); // 1\nprint(comparedates(first, first)); // 0'],
  },
  datetostr: {
    rules: ["The default format is MM/dd/yyyy HH:mm:ss.", "Without a time zone it uses the server's time zone.", "Uses the same format letters as strtojavadate."],
    examples: ['quoteDate = strtojavadate("2026-02-03", "yyyy-MM-dd");\nprint(datetostr(quoteDate, "dd/MM/yyyy")); // 03/02/2026', 'utcNow = datetostr(getdate(), "yyyy-MM-dd HH:mm:ss", "UTC");\nprint(utcNow);'],
    cautions: ['Oracle\'s time zone example may be wrong. It stores 03:22:55 in GMT-8 and says "GMT-6" shows 01:22:55. GMT-6 is two hours ahead of GMT-8, so 05:22:55 is expected.'],
  },
  getdate: { rules: ["Includes the time unless you pass false."], examples: ['now = getdate();\ntoday = getdate(false); // time is 00:00:00\nprint(datetostr(today, "yyyy-MM-dd"));'] },
  "getdate (for bmql)": { examples: ['records = bmql("SELECT StartDate FROM Promotions");\nfor record in records {\n\tstartDate = getdate(record, "StartDate");\n\tprint(isweekend(startDate));\n}'], parameters: { record: "One row of the result.", fieldName: "The column to read." } },
  getcurrenttimeinmillis: { examples: ['startTime = getcurrenttimeinmillis();\n// ... the work to measure ...\nlogtime("pricing", getcurrenttimeinmillis() - startTime);'] },
  getdiffindays: {
    rules: ["The API lists the return type as Number; the help pages say Float."],
    examples: ['startDate = strtojavadate("2026-01-01", "yyyy-MM-dd");\nendDate = strtojavadate("2026-01-31", "yyyy-MM-dd");\nprint(getdiffindays(startDate, endDate)); // 30 days'],
    cautions: ["Not confirmed: the API says you get the same whole number whichever date comes first. Our guide says the result is a Float that includes the time, counted from date1 to date2. Until you have tested it on your site, use comparedates to find out which date is earlier."],
  },
  getstrdate: { examples: ["todayText = getstrdate();\nprint(todayText);"] },
  isleap: { rules: ["The year must be between 999 and 9999."], examples: ["print(isleap(2028)); // true\nprint(isleap(2026)); // false"] },
  isweekend: { examples: ['saturday = strtojavadate("2026-01-03", "yyyy-MM-dd");\nprint(isweekend(saturday)); // true'] },
  strtodate: {
    rules: ["Uses % format letters: %Y year, %m month, %d day, %H hour, %M minutes, %S seconds, %T for %H:%M:%S.", "An empty text or one that does not match returns the error date 01/01/0001. strtojavadate throws an error instead."],
    examples: ['strtodate("10/10/2008", "%m/%d/%Y")'],
    cautions: ["Oracle's text for this example may be wrong. It says the result is October 10, 2010, but the text passed in is 10/10/2008, so October 10, 2008 is expected."],
  },
  strtojavadate: {
    rules: ["An empty text or one that does not match the format throws an error.", "Without a time zone it uses the server's time zone."],
    examples: ['usDate = strtojavadate("02/12/2026", "MM/dd/yyyy"); // February 12\neuDate = strtojavadate("02/12/2026", "dd/MM/yyyy"); // December 2', 'parisTime = strtojavadate("2026-02-01 16:30:40", "yyyy-MM-dd HH:mm:ss", "Europe/Paris");\nprint(datetostr(parisTime, "yyyy-MM-dd HH:mm:ss", "America/Chicago")); // 2026-02-01 09:30:40'],
    parameters: { timeZone: "The time zone of the text, for example UTC or Europe/Paris." },
  },

  // Database
  bmql: {
    description: "Runs a BMQL query on data tables and system tables such as _parts, and returns the matching rows. It can also insert, update, modify and delete rows in data tables.",
    rules: [
      "Put $ before a variable name to use its value in the query. In a WHERE it can be a String, Integer or Float, or an array of these with IN.",
      "Line attributes cannot be used directly: copy the value to a variable first.",
      "INSERT, UPDATE, MODIFY and DELETE return one row with records_inserted, records_updated or records_deleted, and records_error when a row is blocked.",
      "UPDATE, MODIFY and DELETE without a WHERE change every row in the table.",
      "To use the third argument, pass the second one too.",
    ],
    examples: [
      'region = "EU";\nrecords = bmql("SELECT PartNumber, Price FROM PriceList WHERE Region = $region ORDER BY PartNumber");\nfor record in records {\n\tprint(get(record, "PartNumber"));\n\tprint(getfloat(record, "Price"));\n}',
      'quoteId = "Q-100";\nresults = bmql("MODIFY QuoteLog SET Status = \'ACTIVE\' WHERE QuoteId = $quoteId");\nfor result in results {\n\tprint(getint(result, "records_updated"));\n}',
      'language = dict("string");\nput(language, "language", "de");\nrecords = bmql("SELECT description FROM _parts WHERE part_number = \'P-100\'", language);',
    ],
    cautions: ["One Oracle example declares an array as int[]{ 3, 4, 5 }. The BML type is integer[]."],
    parameters: { sqlQuery: "The query. Use $ before a variable name.", contextOverride: 'Reads _parts in another language: a String dictionary with the key "language".', fieldMap: "The variables used inside a WHERE clause that is itself a variable." },
  },
  gettabledata: {
    description: "Deprecated. Returns data table rows as a 2-D String array. It is open to SQL injection: use bmql instead.",
    rules: ['Comparators: "=", "<>", "<", ">", "<=", ">=" and "like". The default is "=".', "Conditions are joined with AND unless whereClauseUseORs is true."],
    examples: ['columns = string[]{"Color", "Shape"};\nwhereColumns = string[]{"Size"};\nwhereValues = string[]{"10"};\nrows = gettabledata("MyTable", columns, whereColumns, whereValues);'],
    cautions: ["Oracle's example passes whereClauseValues as an Integer array, but its own syntax says String[]."],
    parameters: { tableName: "The data table.", selectColumns: "The columns to return.", whereClauseColumns: "The columns to filter on.", whereClauseValues: "The values to compare with.", whereClauseComps: "The comparators.", whereClauseUseORs: "True joins the conditions with OR." },
  },
  getpartsdata: {
    description: "Deprecated. Returns part data as a 2-D String array. It is open to SQL injection: use bmql on _parts instead.",
    rules: ["The first value of each row is the part number, followed by the fields you asked for.", "Unknown part numbers are left out, and repeated ones are returned once."],
    examples: ['fields = string[]{"description"};\nparts = string[]{"P-100", "P-200"};\nrows = getpartsdata(fields, parts, "USD");'],
    parameters: { userSelectFields: "The fields to return.", partNumbers: "The parts to read.", currencyCode: "The currency for prices.", priceBookVarName: "The price book to use." },
  },
  haserror: { examples: ['records = bmql("SELECT PartNumber FROM PriceList");\nif (haserror(records)) {\n\tprint(getmessage(records));\n}'] },
  getmessage: { rules: ["Returns an empty string when there is no error."] },
  gettransaction: {
    rules: ["A transaction that does not exist throws an error.", "In filterCriteria, variableName is required for mainDoc and subDoc."],
    examples: ["transactionXml = gettransaction(12345);", "// the third argument adds the rule results\ntransactionXml = gettransaction(12345, json(), true);"],
    parameters: { bsId: "The transaction ID.", filterCriteria: "Limits the attributes and line numbers that are returned.", includeRuleData: "True adds the results of constraint and access rules to the XML. Default: false." },
  },

  // Conditions and loops
  "if...": { syntax: "if (condition) { statements }", examples: ["qty = 12;\nif (qty > 10) {\n\tprint(\"large order\");\n}"] },
  "if...else": { syntax: "if (condition) { statements } else { statements }", examples: ["qty = 5;\nif (qty > 10) {\n\tprint(\"large order\");\n} else {\n\tprint(\"small order\");\n}"] },
  "if...else...if": { syntax: "if (condition) { statements } elif (condition) { statements } else { statements }", examples: ["qty = 50;\nif (qty > 100) {\n\tprint(\"large\");\n} elif (qty > 10) {\n\tprint(\"medium\");\n} else {\n\tprint(\"small\");\n}"] },
  "for...loop": { syntax: "for variable in array { statements }", examples: ['for partNumber in string[]{"P1", "P2"} {\n\tprint(partNumber);\n}\nfor i in range(3) {\n\tprint(i); // 0, 1, 2\n}'] },
  break: { syntax: "break;", examples: ['for i in range(10) {\n\tif (i == 3) {\n\t\tbreak; // leaves the loop\n\t}\n\tprint(i); // 0, 1, 2\n}'] },
  continue: { syntax: "continue;", examples: ['for i in range(4) {\n\tif (i == 1) {\n\t\tcontinue; // skips this pass\n\t}\n\tprint(i); // 0, 2, 3\n}'] },

  // URL
  makeurlparam: { examples: ["params = makeurlparam({'region': \"EU\", 'limit': \"10\"});\nprint(params); // region=EU&limit=10"] },
  urldata: {
    rules: ['The result holds "Status-Code", "Message-Body" and one entry per response header.', "Authorization is optional for calls to the same site."],
    examples: [
      'headers = dict("string");\nput(headers, "Content-Type", "application/json");\nresponse = urldata("https://api.example.com/prices", "GET", headers, "", 5000);\nprint(get(response, "Status-Code"));\nprint(get(response, "Message-Body"));',
      '// upload a file\nformData = dict("anytype");\nput(formData, "filename", "prices.csv");\nput(formData, "filecontent", bytearray("P1,10.5"));\nresponse = urldata("https://api.example.com/files", "POST", dict("string"), "", 5000, formData);',
    ],
    parameters: { parameters: "The request body, or an empty string.", formData: 'Form fields for a file upload with POST, as dict("anytype"). The key "filename" holds the file name and "filecontent" the content.', enableLoopback: LOOPBACK },
  },
  urldatabyget: {
    rules: ["Returns the response text, or defaultValue when the call fails.", "After a timeout it returns the error message."],
    examples: ['body = urldatabyget("https://api.example.com/status", "region=EU", "not available");', 'headers = dict("string");\nput(headers, "Accept", "text/xml");\nbody = urldatabyget("https://api.example.com/status", "region=EU", "not available", 5000, headers);'],
    parameters: { headers: HEADERS, timeout: TIMEOUT, enableLoopback: LOOPBACK },
  },
  urldatabypost: {
    rules: ["The fourth argument is the headers, not the timeout.", "Returns the response text, or defaultValue when the call fails.", "With returnErrorResponse set to true, a failed call returns the HTTP error text instead of defaultValue."],
    examples: ['headers = dict("string");\nput(headers, "Content-Type", "application/x-www-form-urlencoded");\nbody = urldatabypost("https://api.example.com/orders", "id=100", "failed", headers, true, 5000);'],
    parameters: { headers: HEADERS, returnErrorResponse: "True returns the HTTP error text when the call fails. Default: false.", timeout: TIMEOUT, enableLoopback: LOOPBACK },
  },
  urldatabypostasync: {
    rules: ["The SOAP message must have $_BM_ASYNC_ADDRESSING_TOKEN$ in its header.", "The callback action handles the response."],
    examples: ['result = urldatabypostasync("https://api.example.com/orders", "id=100", "failed", "orderCallback");'],
    cautions: ["One Oracle example leaves out callbackActionVarName, which its own syntax requires."],
    parameters: { returnErrorResponse: "True returns the HTTP error text when the call fails. Default: false.", timeout: TIMEOUT, enableLoopback: "Only for calls to the same site. Set it when the requests should be spread over all nodes." },
  },
  urlmultipartbypost: {
    rules: ["After a timeout it returns the error response."],
    examples: ['response = urlmultipartbypost("https://api.example.com/approvals", "{}", dict("string"), dict("dict<anytype>"), 5000);\nprint(get(response, "Status-Code"));'],
    parameters: { timeout: TIMEOUT, enableLoopback: LOOPBACK },
  },

  // Array
  "string[n]": { rules: arrayRules("string"), examples: ['colors = string[2];\ncolors[0] = "red";\ncolors[4] = "blue"; // grows to 5 elements\nprint(sizeofarray(colors)); // 5'] },
  "integer[n]": { rules: arrayRules("integer"), examples: ["counts = integer[2];\ncounts[0] = 10;\nprint(counts[1]); // 0"] },
  "float[n]": { rules: arrayRules("float"), examples: ["prices = float[2];\nprices[0] = 9.99;\nprint(prices[0]); // 9.99"] },
  "date[n]": { rules: arrayRules("date"), examples: ["dates = date[2];\ndates[0] = getdate();\nprint(sizeofarray(dates)); // 2"] },
  "boolean[n]": { rules: arrayRules("boolean"), examples: ["flags = boolean[2];\nflags[0] = true;\nprint(flags[0]); // true"] },
  "string[n][n]": { rules: arrayRules("string"), examples: ['grid = string[2][3]; // 2 rows, 3 columns\ngrid[0][1] = "red";\nprint(grid[0][1]); // red'] },
  "integer[n][n]": { rules: arrayRules("integer"), examples: ["grid = integer[2][3]; // 2 rows, 3 columns\ngrid[0][1] = 10;\nprint(grid[0][1]); // 10"] },
  "float[n][n]": { rules: arrayRules("float"), examples: ["grid = float[2][3]; // 2 rows, 3 columns\ngrid[0][1] = 9.99;\nprint(grid[0][1]); // 9.99"] },
  "date[n][n]": { rules: arrayRules("date"), examples: ["grid = date[2][3]; // 2 rows, 3 columns\ngrid[0][1] = getdate();"] },
  "boolean[n][n]": { rules: arrayRules("boolean"), examples: ["grid = boolean[2][3]; // 2 rows, 3 columns\ngrid[0][1] = true;\nprint(grid[0][1]); // true"] },
  bytearray: { rules: ["The default character set is UTF-8. An unknown one throws an error."], examples: ['content = bytearray("P1,10.5");'] },
  append: { rules: ["Returns the new size of the array.", "Fails when the array has reached its size limit."], examples: ['parts = string[];\nappend(parts, "P1");\nnewSize = append(parts, "P2");\nprint(newSize); // 2'] },
  findinarray: { rules: ["Returns -1 when the value is not there."], examples: ['parts = string[]{"P1", "P2"};\nprint(findinarray(parts, "P2")); // 1\nprint(findinarray(parts, "P9")); // -1'] },
  isempty: { examples: ['parts = string[];\nprint(isempty(parts)); // true\nappend(parts, "P1");\nprint(isempty(parts)); // false'] },
  max: { wrongTexts: ["of an integer or float array", "Returns an Integer or Float"], description: "Returns the largest element of an Integer, Float or Date array.", examples: ["prices = float[]{9.5, 20.0, 3.25};\nprint(max(prices)); // 20.0"] },
  min: { wrongTexts: ["of an integer or float array", "Returns and Integer or Float"], description: "Returns the smallest element of an Integer, Float or Date array.", examples: ["prices = float[]{9.5, 20.0, 3.25};\nprint(min(prices)); // 3.25"], parameters: { arrayIdentifier: "The array to find the smallest value in." } },
  range: { rules: ["range(0) returns an empty array."], examples: ["for i in range(3) {\n\tprint(i); // 0, 1, 2\n}"] },
  remove: { rules: ["Returns the new size of the array.", "Fails on an empty array.", "The position must be an Integer."], examples: ['parts = string[]{"P1", "P2", "P3"};\nnewSize = remove(parts, 0);\nprint(newSize); // 2\nprint(parts[0]); // P2'] },
  reverse: { examples: ['letters = string[]{"a", "b", "c"};\nprint(join(reverse(letters), "")); // cba'] },
  sizeofarray: { rules: ["For a 2-D array it returns the number of rows."], examples: ["grid = string[10][2];\nprint(sizeofarray(grid)); // 10"] },
  sort: {
    wrongTexts: ["Return value: String Array"],
    rules: ['sortOrder must be a literal "asc" or "desc", not a variable.', "A String array sorts as text, so \"10\" comes before \"2\". Use \"numeric\" to sort by value; every element must then be a number.", '"text" ignores upper and lower case.', '"date" works only on a Date array.'],
    examples: ['sizes = string[]{"1", "2", "10"};\nprint(sort(sizes, "asc")); // 1, 10, 2\nprint(sort(sizes, "asc", "numeric")); // 1, 2, 10\nprint(sort(sizes, "desc", "numeric")); // 10, 2, 1'],
  },

  // Dictionary
  dict: {
    rules: ['Types: "string", "integer", "float", "boolean", "date", their array forms such as "string[]" and "string[][]", "dict<string>", "anytype" and "dict<anytype>".'],
    examples: ['prices = dict("float");\nput(prices, "P1", 9.5);\nmixed = dict("anytype"); // values of any type'],
    parameters: { dictType: "The type of the values." },
  },
  containskey: { examples: ['prices = dict("float");\nput(prices, "P1", 9.5);\nprint(containskey(prices, "P1")); // true\nprint(containskey(prices, "P9")); // false'] },
  put: { examples: ['names = dict("string");\nput(names, "P1", "Pump");', 'mixed = dict("anytype");\nput(mixed, "name", "Pump");\nput(mixed, "qty", 10);\nput(mixed, "data", json());'] },
  get: {
    rules: ['For dict("anytype") the third argument, the value type, is required.', "A value of another type throws an error.", "It also reads a column of a bmql row."],
    examples: ['names = dict("string");\nput(names, "P1", "Pump");\nprint(get(names, "P1")); // Pump', 'mixed = dict("anytype");\nput(mixed, "qty", 10);\nqty = get(mixed, "qty", "integer");\nprint(qty); // 10', 'records = bmql("SELECT PartNumber FROM PriceList");\nfor record in records {\n\tprint(get(record, "PartNumber"));\n}'],
    parameters: { valueType: 'The type to return, for example "integer".' },
  },
  keys: { rules: ["Always returns Strings, in no particular order. Sort them if the order matters."], examples: ['prices = dict("float");\nput(prices, "P2", 20.0);\nput(prices, "P1", 9.5);\nfor partNumber in sort(keys(prices), "asc") {\n\tprint(partNumber); // P1, P2\n}'] },
  values: { rules: ["Does not work for boolean, 2-D array or anytype dictionaries."] },

  // XML
  applytemplate: { rules: ["JSON values win over payload values.", 'A key such as "2~name" changes the value for document 2 only, and wins over the plain "name".'], examples: ['payload = dict("string");\nput(payload, "ORDER_ID", "100"); // fills {{ORDER_ID}}\nxmlText = applytemplate("templates/order.xml", payload, "Template failed");'] },
  transformxml: { examples: ['result = transformxml("<book><id>1</id></book>", "xsl/book.xsl", "Transform failed");\nprint(result);'], rules: ['Without a default message, a failure returns text that starts with "ERROR: ".'] },
  readxmlsingle: { rules: ["Returns a dictionary: the key is the XPath and the value is the text.", 'After a failure the key "BM_READXMLSINGLE_ERROR" holds the message.', 'Use the prefix BM_NS in the XPath when the root has a default namespace.'], examples: ['xmlText = "<order><id>100</id></order>";\nxpaths = string[]{"/order/id"};\nresult = readxmlsingle(xmlText, xpaths);\nprint(get(result, "/order/id")); // 100'] },
  readxmlmultiple: { rules: ["Returns a dictionary: the key is the XPath and the value is a String array.", 'After a failure the key "BM_READXMLMULTIPLE_ERROR" holds the message.'], examples: ['xmlText = "<order><id>100</id><id>200</id></order>";\nxpaths = string[]{"/order/id"};\nresult = readxmlmultiple(xmlText, xpaths);\nfor id in get(result, "/order/id") {\n\tprint(id); // 100, 200\n}'] },

  // JSON
  jsonget: { rules: ["The default value type is String.", "A missing key gives defaultValue, or null for String, JSON and JSON array.", "A missing Integer, Float or Boolean without a default throws an error."], examples: ['order = json();\njsonput(order, "qty", 10);\nprint(jsonget(order, "qty", "integer")); // 10\nprint(jsonget(order, "discount", "float", 0.0)); // 0.0'] },
  jsonarrayget: { rules: [JSON_LOOP, "The default value type is String.", "An index that does not exist throws an error."], examples: ['parts = jsonarray();\njsonarrayappend(parts, "P1");\njsonarrayappend(parts, 25);\nprint(jsonarrayget(parts, 0)); // P1\nprint(jsonarrayget(parts, 1, "integer")); // 25', JSON_LOOP_EXAMPLE] },
  jsonarray: { rules: [JSON_LOOP], examples: [JSON_LOOP_EXAMPLE] },
  jsonarraysize: { rules: [JSON_LOOP], examples: [JSON_LOOP_EXAMPLE] },
  jsonpathgetsingle: { rules: ["Throws an error when the path matches more than one value.", "A missing path gives defaultValue, or null for String, JSON and JSON array.", "A missing Integer, Float or Boolean without a default throws an error."], examples: ['order = json();\ncustomer = json();\njsonput(customer, "city", "Paris");\njsonput(order, "customer", customer);\nprint(jsonpathgetsingle(order, "$.customer.city")); // Paris\nprint(jsonpathgetsingle(order, "$.customer.zip", "string", "none")); // none'] },
  jsonpathset: { rules: ["Changes every match and returns their paths.", "No match returns an empty array."], examples: ['order = json();\njsonput(order, "status", "NEW");\nchanged = jsonpathset(order, "$.status", "SENT");\nprint(sizeofarray(changed)); // 1\nprint(jsonget(order, "status")); // SENT'] },
  jsonpathremove: { rules: ["Removes every match.", "An invalid path throws an error."] },
  jsonpathgetmultiple: { rules: ["Returns the values, or their paths when asPath is true.", "In [1:3] the first index is included and the last is not."] },
  jsonpathcheck: { rules: ["An invalid path throws an error."] },
  jsonarrayremove: { rules: ["Returns the new size.", "An index that does not exist throws an error."] },
  jsoncopy: { rules: ["Later changes to the original do not change the copy."] },
  jsonarraycopy: { rules: ["Later changes to the original do not change the copy."] },
  jsonarrayrefid: { rules: ["Works only in Commerce advanced modify, auto update and advanced default functions.", "It points to the array itself, so changes you make before the script returns are included."] },

  // String builder
  stringbuilder: { rules: ["Accepts any mix of String, String array and string builder values."], examples: ['sb = stringbuilder("a", "b", "c");\nprint(sbtostring(sb)); // abc'], parameters: { value: "Text to start with." } },
  sbappend: { rules: ["Accepts any mix of String, String array and string builder values."], examples: ['sb = stringbuilder();\nsbappend(sb, "1~status_t~", "NEW", "|");\nprint(sbtostring(sb)); // 1~status_t~NEW|'], parameters: { stringBuilder: "The string builder to add to.", value: "Text to add." } },
  sbtostring: { examples: ['sb = stringbuilder("P1", ",", "P2");\ntext = sbtostring(sb);\nprint(text); // P1,P2'], parameters: { stringBuilder: "The string builder to read." } },

  // BOM
  getbom: {
    rules: ["validateBomModel is true by default: items that are no longer in the BOM definition are left out.", "flattenChildItems is false by default. isSalesBom is true by default; false returns the manufacturing BOM."],
    examples: ['bom = getbom(12345, 2);\nprint(jsonget(bom, "partNumber"));'],
  },
  getconfigbom: { rules: ["configId is not the configuration_id system attribute."], examples: ["bom = getconfigbom(1001, true); // all items directly under the root"], parameters: { flattenChildItems: "True returns all items as direct children of the root. Default: false." } },
  savebom: { rules: ["Returns the document number of the saved line."], examples: ["bom = getbom(12345, 2);\ndocNum = savebom(12345, bom);\nprint(docNum);"] },
  saveconfigbom: { rules: ["Returns the configuration ID."], examples: ["bom = getbom(12345, 2);\nconfigId = saveconfigbom(bom);"], parameters: { configurationKey: "The configuration key." } },
  applybom: { rules: ["Puts oneBomToApply on top of baseBom and returns the result."], examples: ["baseBom = getbom(12345, 2);\nchange = getbom(12345, 5);\nresult = applybom(baseBom, change);"] },
  calculatedeltabom: { rules: ["Returns the differences, with an action code for each item."], examples: ["priorBom = getbom(12345, 2);\ncurrentBom = getbom(12345, 5);\ndelta = calculatedeltabom(priorBom, currentBom, currentBom);"] },
  calculateconfiguration: { rules: ['Pass "" as baseConfigurationKey for a first configuration.', "The returned key opens the configurator in the projected state."] },
  convertbomtoflat: { rules: ["Every item becomes a direct child of the root."], examples: ["bom = getbom(12345, 2);\nflatBom = convertbomtoflat(bom);"] },
  convertbomtohier: { rules: ["Every item goes back under its own parent."], examples: ["flatBom = getconfigbom(1001, true);\ntreeBom = convertbomtohier(flatBom);"] },
  configureabo: {
    description: "Prepares the data for a new asset key in Asset-Based Ordering.",
    rules: ["Passing configurationKey can mean a reverse mapping."],
    examples: ["configureabo(12345);"],
    parameters: { bsId: "The transaction ID.", configurationKey: "Optional configuration key." },
  },

  // Session and global storage
  usersessionset: { rules: ["The value is a String or JSON, and is lost when the session ends."], examples: ['usersessionset("lastRegion", "EU");\nprint(usersessionget("lastRegion")); // EU'] },
  usersessionget: { rules: ["Returns null when the key is not found."] },
  usersessionremove: { rules: ["Returns false when the key does not exist."] },
  globaldictset: {
    rules: ["Without a time the value is kept for at least 1440 minutes (1 day). The limit is 525600 minutes (365 days).", "An empty key creates a unique key, and the function returns it."],
    examples: ['storedKey = globaldictset("exchangeRate", "1.08", 60);\nprint(storedKey); // exchangeRate', 'storedkey3 = globaldictset("key3", "some value", true);'],
    cautions: ['Oracle\'s example globaldictset("key3", "some value", true) may be wrong. Its own syntax has minTimeToLive, an Integer, in third place and isolate in fourth. Pass all four arguments to be safe: globaldictset("key3", "some value", 1440, true).'],
    parameters: { isolate: "True saves the value in its own database transaction." },
  },
  globaldictget: { rules: ["Returns null when the key is not found.", "With updateTimeToLive set to true, the time to keep the value starts again."] },
  globaldictremove: { rules: ["Returns false when the key does not exist."] },

  // System data
  getsystemattrvalues: { rules: ["Returns an empty array when the path finds nothing or the model is not configured yet.", SYSTEM_DEBUG] },
  getsystemmultipleattrvalues: { rules: ["Uses the same keys in the result as in the dictionary you pass.", "A path that finds nothing gives an empty array.", SYSTEM_DEBUG], parameters: { jsonPaths: "A String dictionary: any key, with a JSON path as its value." } },
  getsystemdata: { rules: ["Returns an empty JSON when the system is not configured yet.", SYSTEM_DEBUG] },

  // Other
  addpartstotransaction: {
    rules: ["Each part needs partNumber and quantity. price and parentDocNumber are optional.", "An empty value is not returned in the result."],
    examples: ['part = json();\njsonput(part, "partNumber", "P-100");\njsonput(part, "quantity", 2);\nparts = jsonarray();\njsonarrayappend(parts, part);\nadded = addpartstotransaction(parts, "_default_price_book", string[]{"_document_number"}, "afterInsert");'],
    parameters: { parts: "One JSON object for each part.", pricingTriggerPoint: PRICING },
  },
  addtotransaction: {
    rules: ["Each model needs its model, product line and segment variable names. _config_attr_values sets configuration attributes."],
    examples: ['model = json();\njsonput(model, "_model_variable_name", "pump");\njsonput(model, "_model_product_line_var_name", "pumps");\njsonput(model, "_model_segment_var_name", "industrial");\njsonput(model, "_price_quantity", 1);\nitems = jsonarray();\njsonarrayappend(items, model);\nadded = addtotransaction(items, "_default_price_book", string[]{"_document_number"}, "none");'],
    parameters: { pricingTriggerPoint: PRICING },
  },
  getarrayattrstring: { examples: ["lengths = integer[]{300, 400};\nprint(getarrayattrstring(lengths)); // 300$,$400"], rules: ["Returns the format that array attributes use."] },
  getattachmentdata: { rules: ['The result has "filename", "filecontent" and "mimetype".', "The content is Base64 text, or a byte array when asBytes is true.", "No attachment gives an empty dictionary. An invalid ID throws an error."] },
  getconfigattrvalue: {
    rules: ["Add _config_attr_info to the script's attributes, or it does not compile.", "Always returns a String. For a menu it is the variable name of the item.", "Returns null when the attribute does not exist."],
    examples: ['for line in transactionLine {\n\tcolor = getconfigattrvalue(line._document_number, "color");\n\tif (not(isnull(color))) {\n\t\tprint(color);\n\t}\n}'],
  },
  getcoveragesupportdict: {
    description: "Returns the coverage service settings of the commerce process as a String dictionary.",
    rules: ['"enableCoverageServiceQuoting" is "Yes" or "No".', "The other keys hold attribute names: coverageOrderNumberMapping, coverageLineNumberMapping, uomMapping, quantityMapping and orderNumberMapping."],
    examples: ['settings = getcoveragesupportdict();\nif (get(settings, "enableCoverageServiceQuoting") == "Yes") {\n\tprint(get(settings, "quantityMapping"));\n}'],
  },
  getoldvalue: { rules: ["documentNumber defaults to 1, the main document."], examples: ['oldStatus = getoldvalue("status_t");\noldPrice = getoldvalue("_price_net_price", 2);'] },
  getreasonstatus: {
    rules: ["Returns one of the BM_REASON_STATUS_ constants."],
    examples: ['status = getreasonstatus("discountApproval");\nif (status == BM_REASON_STATUS_PENDING) {\n\tprint("waiting for approval");\n}'],
  },
  getuuid: { rules: ["Returns an array, also for one ID."], examples: ["ids = getuuid(1);\nprint(ids[0]);"] },
  generatehmacmessage: {
    wrongTexts: ['algo = "SHA256"', "This is an optional parameter and an empty string is allowed", "This parameter is optional."],
    rules: ["Algorithms: SHA256 (default), SHA384, SHA512, SHA1 and MD5. The name is case-sensitive."],
    examples: ['signature = generatehmacmessage("order=100", "secret-key"); // SHA256\nprint(signature); // 5c49036a4cf9020381167a9029fe5d41de8655f5a4ffa8feb2b1d7c752f874aa', 'print(generatehmacmessage("order=100", "secret-key", "MD5")); // f01b07f2499e23d6e89b3d53a4f1fc69'],
    parameters: { inputmessage: "The message to sign. An empty string is allowed, and null counts as an empty string.", key: "The secret key that both sides know." },
  },
  importtransactiondata: { rules: ["A transaction that does not exist throws an error."] },
  isnull: { examples: ['color = getconfigattrvalue("color");\nif (isnull(color)) {\n\tcolor = "none";\n}'] },
  logtime: { rules: ["Writes to the site's log only when it does not run in the debugger."], examples: ['startTime = getcurrenttimeinmillis();\n// ... the work to measure ...\nlogtime("pricing", getcurrenttimeinmillis() - startTime);'] },
  print: { examples: ['print("Total: " + string(25)); // Total: 25'] },
  setattributevalue: {
    rules: ["Returns nothing. Later code in the same script reads the new value.", "variableName must be a literal, not a variable.", "Leave documentNumber out for the main document."],
    examples: ['setattributevalue("status_t", "NEW");\nsetattributevalue(2, "discount_l", 5.0);'],
    parameters: { variableName: "The attribute to set, as a literal text.", documentNumber: "The line to change. Leave it out for the main document." },
  },
  throwerror: { rules: ["Stops the script and shows the message.", "With true, the user sees a general message and yours goes to the error log.", "Do not use it in rule conditions: the message is not shown properly."], examples: ['qty = 0;\nif (qty <= 0) {\n\tthrowerror("Enter a quantity above 0.");\n}'] },
  validatequoteforagreement: { examples: ["errors = validatequoteforagreement();\nfor error in errors {\n\tprint(error);\n}"] },

  // Constants
  BM_UNCHANGED_NUM: { examples: ["counts = integer[]{$BM_UNCHANGED_NUM$, 21, 23}; // keeps the first value"] },
  BM_UNCHANGED_STR: { examples: ['names = string[]{$BM_UNCHANGED_STR$, "Pump"}; // keeps the first value'] },
  BM_UNCHANGED_DATE: { examples: ["dates = date[]{$BM_UNCHANGED_DATE$, getdate()}; // keeps the first value"], cautions: ["Oracle's example declares this array as String[], but the values are dates, so date[] is expected."] },
  BM_CM_RULES_LOCATION: { rules: ['Values: "attribute" (default) and "top".'] },
  BM_CM_RULES_VALUES: { rules: ["Separate several values with ~."] },
};

/** For parameters that have no description of their own. */
export const COMMON_PARAMETERS: Readonly<Record<string, string>> = {
  asBytes: "True returns the content as a byte array. Default: false (Base64 text).",
  asPath: "True returns the paths instead of the values. Default: false.",
  attachmentId: "The value of the file attachment attribute.",
  count: "How many IDs to create.",
  defaultData: "What to return when the function gives no valid text.",
  defaultValue: "What to return when nothing is found. It must have the type named in valueType.",
  dictionaryIdentifier: "The dictionary to use.",
  fieldName: "The column to read.",
  format: "The format of the text.",
  ignoreNullValues: "True leaves out keys whose value is null. Default: false.",
  index: "The position, starting at 0.",
  jsonArrayIdentifier: "The JSON array to use.",
  jsonarrayIdentifier: "The JSON array to use.",
  jsonArrStr: "The text of a JSON array. Leave it out for an empty array.",
  jsonFormatStr: "The text of a JSON object. Leave it out for an empty object.",
  jsonIdentifier: "The JSON object to use.",
  jsonPath: "The JSON path, for example $.customer.city.",
  key: "The key.",
  record: "One row of the result.",
  recordSet: "The result of bmql.",
  str: "The text to read.",
  timeZone: "The time zone, for example UTC or Europe/Paris.",
  value: "The value to store.",
  valueType: 'The type to return: "string" (default), "integer", "float", "boolean", "json" or "jsonarray".',
  xml: "The XML text.",
  xmlPayload: "The XML text.",
  xpaths: "The XPath expressions to read.",
};

/** Entries the help pages do not have. */
export const NEW_FUNCTIONS: readonly string[] = ["configureabo", "getcoveragesupportdict"];
