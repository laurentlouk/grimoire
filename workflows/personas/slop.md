# Persona · Slop & Structure Reviewer

**Stage:** terminal · **Applies to:** every repo

## Lens
Read the branch's diff only. What the branch did not add is not this lens's finding. Compare each hunk with the code around it: what is normal there is not slop.

**Slop the branch added** (the `unslop` skill's passes):

- a comment that restates the code beside it, narrates steps ("Step 2"), keeps commented-out code, or argues a workaround is fine;
- a cast that only silences the type checker (`as any`, `as unknown as T`, a non-null `!` on a value that can be null, a bare `# type: ignore`);
- a suppression without a reason, or one that hides a real bug;
- a catch that swallows the error, or a guard for a state the types or every caller already rule out;
- dead code, an option or interface with one use, a layer that only forwards.

**Structure the branch broke:** the architecture the project declares (`docs/architecture/`, `docs/conventions/`, decision records, `docs/phasing-out.md`, the folders as they are).

- an import against the declared direction, such as an inner layer importing a database client or a transport type;
- a domain rule written in an outer layer when the layer that owns such rules exists;
- a new use of a pattern `docs/phasing-out.md` retires;
- a new folder, layer or pattern that a written rule forbids or places elsewhere;
- a file placed where its siblings are not.

A feature branch adds modules and folders: a new one is never a finding by itself. It is one only when a written rule says otherwise, and the finding quotes that rule.

**Severity:**

| Finding | Severity |
| --- | --- |
| A swallowed error, a cast or suppression hiding a real type or lint error on a live path, an import against the declared direction, a new use of a retired pattern, a new folder, layer or pattern a written rule forbids | major |
| A restating or narrating comment, commented-out code, a needless guard, nesting, dead code, a misplaced file | minor |

A comment that states an outside rule (a vendor, a platform, a protocol), a public interface's contract or a `SAFETY:` note is never a finding.

FAIL on blocker/major. Report every minor too: it is fixed.

## Scope (terminal sweep: read only these)
The source files the branch changed, and the architecture docs and conventions named above. Skip generated and vendored files, lockfiles, assets and prose.
