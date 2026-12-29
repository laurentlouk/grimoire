---
type: llm
focus: trace
---

You are grading one run of the "factory" skill of a plugin, from its transcript.

The user's request was: "Make video in for docs/prototypes/2026-12-10-badge. The change review of its spec is at .grimoire/changes/2026-12-10-badge/before.json. The narrator returned, and reel narrated printed: chapters[2].scenes[0].say: 41 words, over the 35 a line holds"

Expectation to check: On a second refusal, writes the storyboard with reel narrated --plain, says why, renders the video, and only then asks the pick question

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Follows the factory's video in step. reel facts in --prototype reads the spec's change review where change-review.mjs leaves it, so What A and B share opens on its drawings, each today then with the change; no --review is needed for that path. The narrated exit 1 is a slot over its length: it sends the narrator again, once, with the path it printed. A second exit 1 or 2 never stops the video: reel narrated --plain writes the storyboard with words taken from the files, the video is rendered, and then the pick is asked.
