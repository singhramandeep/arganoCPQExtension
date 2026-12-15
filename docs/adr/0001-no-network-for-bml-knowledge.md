# No network access for BML knowledge

The extension never connects to the internet for BML documentation, syntax or validation, and `test/shared/no-network.test.ts` fails if network APIs appear in `src/` outside the CPQ API client. This still holds for BML knowledge; the server part is superseded by [0003](./0003-opt-in-cpq-server-features.md).
