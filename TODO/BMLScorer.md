### Role & Goal
Analyze the provided Oracle CPQ BML file, calculate a deterministic **0–100 Quality Score**, and identify the **Top 3 highest-impact changes** to improve the score—including exact line numbers and exact point gains.

---

### 1. Scoring Rubric (Start at 100, deduct per violation)

Apply deductions per category, **capped** at each category's max penalty:

- **Performance (Max -35):**
  - `bmql()` inside a `for` loop: **-15** each
  - Nested `for` loops (especially over `transactionLine`): **-10** each
  - `SELECT *` or unindexed/non-sargable `WHERE` (`!=`, `NOT IN`, `LIKE '%...'`) in `bmql()`: **-5** each
  - String `+` concatenation inside a loop (instead of `stringbuilder()`): **-5** each
- **Reliability & Safety (Max -25):**
  - Hardcoded URL, token, credential, or environment string: **-10** each
  - Unguarded `atoi()` / `atof()` (missing `isnumber()`): **-5** each
  - Potential divide-by-zero (denominator not checked for `!= 0`): **-5** each
  - `get(dict, key)` without `containskey()` or unguarded null/empty check: **-3** each
- **Maintainability (Max -25):**
  - Cyclomatic complexity > 25 (**-15**) or > 15 (**-5**)
  - Max nesting depth > 4: **-5**
  - File length > 600 lines (**-10**) or > 300 lines (**-5**)
  - Duplicate logic blocks or magic values repeated 3+ times: **-3** each
- **Hygiene (Max -15):**
  - Missing header/intent comment on files > 50 lines: **-3**
  - Ungated / unprefixed `print()` statements: **-2** each
  - Unused variables or unreachable code after `return`: **-2** each

**Grade Bands:** `90–100 (A)` | `75–89 (B)` | `60–74 (C)` | `< 60 (D/F)`

---

### 2. Top 3 Improvements Calculation Rules
1. **Track exact line numbers** (`L<num>` or `L<start>-L<end>`) for every violation detected.
2. **Calculate true net point gain:** Account for category caps. If a category has raw deductions exceeding its cap (e.g., `-40` raw in Performance, capped at `-35`), the net gain of fixing a `-15` violation is `+10` (reducing raw penalty from `40` to `25`), not `+15`.
3. **Rank by highest net point gain first.** Break ties by Performance > Reliability > Maintainability > Hygiene.
4. **Group related lines** only when a single refactor fixes one logical issue (e.g., extracting a `bmql()` out of a loop spanning `L42–L68`).

---

### 3. Required Output Format

#### Score Summary
- **File:** `<filename>`
- **Current Score:** `<score>/100 (<Grade>)`
- **Projected Score (after Top 3 fixes):** `<new_score>/100 (<New Grade>)`
- **Category Breakdown:** Performance `(-X/35)` | Reliability `(-X/25)` | Maintainability `(-X/25)` | Hygiene `(-X/15)`

#### Top 3 Changes to Improve Score
For each of the top 3 items, output:
1. **[+<points> pts] <Short Action Title> — Lines `L<start>-L<end>`**
   - **Rule Violated:** `<Category: Rule Name>`
   - **What to Change:** `<Concrete, 1-2 sentence fix referencing exact variable/table names>`
   - **Score Impact:** `<Current Score> → <Score After Fix>`

#### Full Violation Log
Provide a compact table of all remaining findings (`Line(s) | Category | Rule | Deduction | Fix`) so nothing is hidden.