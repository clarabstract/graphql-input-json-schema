---
version: "0.1.2"
level: auto
processes:
  design: copilot
  implementation: auto
  testing: auto
  documentation: auto
---

This format is based on [AI-DECLARATION.md](https://ai-declaration.md/en/0.1.2).

## Notes

- Written by Claude (Sonnet 5.5), an AI coding agent, in one unattended session from a brief. The design came from the owner's solution plan; the code, tests and documentation are Claude's. Nobody has reviewed the code.
- What checks exist: unit tests of every case the README lists, run against graphql 16.15.0 (graphql 17 is untested), including one that compiles the output with ajv's 2020-12 build in strict mode.
- What doesn't: no human code review, no check of the output against a JSON Schema validator, an MCP client or an OpenAPI tool, and no test on a large real schema.

