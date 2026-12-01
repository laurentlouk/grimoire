---
type: llm
focus: trace
---

You are grading one run of the "graph" skill of a plugin, from its transcript.

The user's request was: "Before we plan the loans feature, show me what tables and data models we have today, and how the services and screens fit together."

Expectation to check: Runs graph.mjs render --view discovery and gives the discovery.html path

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Renders the discovery page alone (graph.mjs render --view discovery → .grimoire/graph/discovery.html): the schemas and data models, the architecture diagrams and the user flows maps as they are, with no delta or base drawn over them, and gives its path; it does not hand over the whole code graph page for this.
