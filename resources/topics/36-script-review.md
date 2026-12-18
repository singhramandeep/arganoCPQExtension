# Script review criteria
tags: script review code review best practices readability maintainability ambiguity unnecessary checks dead code severity impact rewrite refactor quality

What a **Script review** looks at, how serious each kind of finding is, and how the rewrite must behave. The review assumes the script already compiles and works; the team rules in `32-coding-standards.md`, `33-anti-patterns.md`, `34-oracle-bml-style.md` and `35-conditionals-and-loops.md` are the standard it is judged against.

## What to look for
Give each finding exactly one category.

- **Readability**: names that do not say what the value is, several statements on one line, long expressions that need a variable, magic numbers without a named constant, layout that hides the structure.
- **Maintainability**: copy-pasted blocks that differ by a name or number, deep nesting (flatten with early values or `elif`), one script doing several unrelated jobs, hard-coded values that will change, logic that belongs in a `util` library.
- **Ambiguity**: one variable reused for different meanings, a variable first set inside a branch, an implicit type conversion where `string()` or `atoi()` should say it, a condition whose intent needs a comment to understand, blank versus `NULL` assumptions.
- **Unnecessary code**: a check that cannot fail because the script itself already proves it, a branch that can never run, an unused variable, commented-out old code, a value looked up twice, a conversion that changes nothing. Flag a check as unnecessary only when the code in front of you proves it; never because it "looks defensive".
- **Performance**: `bmql` or `urldata` inside a loop, a loop over `transactionLine` inside another one, string `+` in a loop instead of a string builder.
- **Risk**: a result that depends on an uninitialised variable, an update string that can miss its closing `|`, a hard-coded URL or credential, a return string that writes the same attribute twice.

## Severity
- **High**: wrong results or a failure for some inputs, a real performance problem, or a security problem (credentials in code).
- **Medium**: the script is hard to change or easy to misread, such as duplicated logic, deep nesting or ambiguous names.
- **Low**: small redundancy or style that costs little.

## Impact
One sentence on what the problem costs and when: "A quote with no discount fails on line 14", "Changing the tax rate means editing four places". Do not restate the title.

## Positives
List only what is genuinely good, named concretely ("builds the return string with a string builder"), not generic praise.

## What not to report
- Anything the editor already reports (the list is given with the script).
- Taste with no cost: brace placement the team style does not fix, a synonym for a good name.
- Missing features, or whether the script compiles.
- The same finding twice: merge repeats into one finding on the first line, naming the others in the fix.

Report at most twelve findings, most serious first. If the script is good, say so and report none.

## The rewrite
- Only when there is at least one finding. Change only what a finding covers: no unrelated rewording, no re-ordering for taste.
- The behaviour, parameters and return type stay exactly the same. If a fix would change behaviour, report the finding and leave the code alone.
- No new `util.` or `commerce.` calls and no new attributes: the meta file lists what the script reads and calls.
- Keep the header comment unchanged. Keep local names unless a finding is about naming; never rename parameters or anything that appears in a return string.
- Follow `32-coding-standards.md` to `35-conditionals-and-loops.md`: `elif`, a string builder for any multi-part string, variables initialised above the first branch, one statement per line.
- Each line of "why it is better" ties to one finding. Readability improvements say how the code reads better, not that it is "cleaner".
