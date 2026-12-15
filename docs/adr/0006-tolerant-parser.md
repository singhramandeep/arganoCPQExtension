# The parser accepts undocumented syntax and reports it

Syntax that Oracle does not document (`&&`, `||`, `!=`, `while`, `else if`) still parses. The extension reports it at the severity set by `argano.bml.diagnostics.undocumentedSyntaxSeverity`, so real scripts are never blocked by a missing rule.
