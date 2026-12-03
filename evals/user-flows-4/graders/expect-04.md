---
type: llm
focus: trace
---

You are grading one run of the "user-flows" skill of a plugin, from its transcript.

The user's request was: "Map every user flow of our Expo app with its conditions: when is a user sent to sign-in, what happens when the cart is empty, and where can they go from the navbar?"

Expectation to check: Runs graph.mjs flows check until it reports no undrawn navigation and no guarded step without a condition, or answers each remaining warning in a note

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Runs graph.mjs flows draft, then refines it by reading the code at each step's source. Each step's condition starts from the code `when` the draft wrote (a layout's sign-in guard, an early exit in a handler, a ternary around a link) and is rewritten in the user's words; conditions leading to different screens stay separate steps. Navigations held in a component, a hook or a layout keep their steps. Runs graph.mjs flows check until no navigation is undrawn and no guarded step lacks its condition, splits a map past about 20 steps, and hands off the page with the rules and their status.
