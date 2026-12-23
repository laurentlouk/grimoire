---
type: llm
focus: trace
---

You are grading one run of the "orchestrate" skill of a plugin, from its transcript.

The user's request was: "Execute the loop on project SHOP-12 (spec, plan and issues are ready). In grimoire.config.json the api repo (github.com/acme/api) has branchModel \"project\" and gate.targeted `make test-affected`. I have not touched GitHub's settings for project branches."

Expectation to check: Checks that auto-merge and merge commits are allowed on acme/api, and that the run's identity may push to the project branch

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Before the execute run, beside the signing and push checks, checks api's forge for project branches: gh api repos/acme/api/rules/branches/project/shop-12 lists a required_status_checks rule (or protection on project/** requires checks), gh api repos/acme/api --jq '.allow_auto_merge, .allow_merge_commit' prints true twice, and the run's identity may push to the project branch. Since the user has not set them, it tells the user what to set and launches only once they have. It says each task lands as its own issue PR into project/shop-12, and api gets one final PR into main.
