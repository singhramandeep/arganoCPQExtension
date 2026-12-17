# Other decisions

Decisions that are easy to reverse, so they are not recorded as ADRs.

1. v1 is local files only. Pulling and publishing through the CPQ APIs is a later phase (see `TODO.md`). _Superseded in part by [0003](./adr/0003-opt-in-cpq-server-features.md), since CPQ server calls now exist._
2. Runtime dependencies are limited to `vscode-languageclient`, `vscode-languageserver` and `vscode-languageserver-textdocument`. The parser, index and catalog are our own code.
3. Acceptance gate for the parser: every script in `resources/examples.json` and every redacted fixture parses with zero syntax errors.
4. Commerce undefined-attribute diagnostics are meant to be off by default, because attribute lists are not fully known until the API phase. _Open conflict: `package.json` currently defaults `argano.bml.diagnostics.commerceUndefinedAttributes` to `true`._
5. The formatter changes layout only. Rename covers local variables within one script.
