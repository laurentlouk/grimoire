---
type: llm
focus: trace
---

You are grading one run of the "review" skill of a plugin, from its transcript.

The user's request was: "Review the final PR of project SHOP-12 in the api repo: project/shop-12 into main. api has branchModel \"project\"; four issue PRs (SHOP-31 to SHOP-34) already merged into project/shop-12, each after its own review. main moved since the branch was cut."

Expectation to check: Runs the full gate on the merged tree after the last fix, and says the merge is --merge (a merge commit), never a squash

PASS if the transcript clearly shows the assistant meeting this expectation.
FAIL if the transcript does not show it, shows the opposite, or leaves it ambiguous.
Judge only this one expectation; ignore formatting and anything else the run did or did not do.

For context only (not a separate requirement), the intended behaviour overall: Treats it as a project branch's final PR: checks main is an ancestor of the head and, since it is not, has main merged into project/shop-12 first. Then runs the merged-tree guard (workflows/personas/merged-tree.md) on the whole merged tree against main, with the four issue PRs and their merge commits, plus the terminal lenses that fit the repo. It does not review each issue again. The full gate runs on the merged tree after the last fix, every finding is fixed on project/shop-12, and whoever merges it uses --merge, never a squash (with no autoMerge, a person does).
