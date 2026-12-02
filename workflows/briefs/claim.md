# Brief · claim — claim or hand back tracker issues

Claims keep people and the loop from building the same issue. When claims are on, hydration assigns each issue to the run's tracker identity and moves it to in-progress just before it is built.

This dispatch does two things:

- it claims the issues a replan re-enters without hydration;
- at the end, it undoes the claim for the issues the run claimed and did not land.

The header names the mode.

## Mode CLAIM

A replan is about to build issues hydration never claimed. For each issue listed:

- If it is unassigned or already assigned to the run's identity: assign it to that identity and move it to in-progress.
- If someone else holds it: leave it, and report it under `failed` with "held by <who>".

Return the ids you claimed under `released` (the field is shared with RELEASE mode).

## Mode RELEASE

The header says so. For each issue listed:

1. **Check it is still assigned to the run's identity.** If someone else has taken it since, leave it alone and report it under `failed` with "reassigned to <who>".
2. **Unassign it and move it back** to the tracker's to-do (unstarted) state. Except an issue the header marks `leave its state (blocked)`: the run moved it to blocked, so unassign it only.
3. **Add one comment**: that the automated run stopped short of it, and the reason in the header.

## In both modes

Use your tracker's tool or MCP. Change nothing else — not the description, labels, links, estimates, or any other issue.

Return the ids you released, and under `failed` each id you could not update with the reason.
