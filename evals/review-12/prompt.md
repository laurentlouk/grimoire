---
# GENERATED from skills/review/evals/evals.json (id 12) by scripts/build-evals.mjs. Do not edit.
description: "review #12 (edge)"
tags: [review, edge]
plugins: ["../.."]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
expected_outcome: "The data-integrity lens lists every writer of the wallet record, not only the guarded spend path: the sync job and the profile endpoint read the whole record and write it back, so either can restore a stale counter and defeat the conditional update, a major until they become field-level or conditional writes. The lost-condition path is replayed as if the first write landed (an SDK re-send, a timeout after the commit): deciding again on the fresh record can spend twice, which is at least a major because the user's balance is debited silently, so the handler must recognise its own landed write, for example by an attempt id on the record. Adversarial QA lists the legitimate inputs that reach the new guard's failing branch, such as a deletion-only or binary-only change that scans zero commits, and flags it as a major until they are excluded."
---

Review the PR for WALLET-31 under strict. It adds an attempt counter to a user's wallet record and makes the spend handler write it with a conditional update; on a lost condition the handler re-reads the record, decides again and retries once. The sync job and the profile endpoint still read the whole wallet record and write it back. The same PR adds a CI guard that fails the build when the secret scanner reports zero commits scanned.
