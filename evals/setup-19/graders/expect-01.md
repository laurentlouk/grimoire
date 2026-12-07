---
type: llm
focus: trace
---

You are grading one run of the "setup" skill of a plugin, from its transcript.

The user's request was: "Re-run grimoire setup here. The api repo is Rust and the web repo is TypeScript; our api-engineer agent already has a tools line with the code graph."

Expectation to check: Proposes enabledPlugins entries for rust-analyzer-lsp@claude-plugins-official and typescript-lsp@claude-plugins-official in .claude/settings.json, one per language the repos use

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Probes command -v for rust-analyzer and typescript-language-server and greps the settings for the two plugins without reading the files. The diff proposes pinning rust-analyzer-lsp and typescript-lsp from claude-plugins-official in .claude/settings.json, gives the install line of each binary not found on PATH, and proposes adding LSP beside the graph in api-engineer's tools line with the template's paragraph on when to use it. Says the plugins are optional and do not run in cloud sessions.
