# Agent instructions

These rules apply to every AI coding agent working in this repository. Read
[CONTRIBUTING.md](CONTRIBUTING.md) for the project layout and conventions.

## Review every change rigorously before calling it done

A change is not finished when the tests pass. Before you report work as done,
commit it, push it, or open a pull request, review your own diff the way a
careful maintainer reviewing someone else's pull request would, and fix what
you find. Do this every time, for every change, without being asked. A
skipped review is the most common way a fix ships with a new bug in it.

Run the review against the whole branch (`git diff origin/main...HEAD`, plus
any uncommitted changes), not only the last edit. Use the `/code-review` skill
at `high` effort when it is available; otherwise work through the list below
yourself. Either way, cover:

- **Every changed line.** For each hunk, and the whole function around it, ask
  what input, state, timing, or platform makes it wrong: inverted conditions,
  missing `await`, falsy-zero checks, swallowed errors, `undefined` reaching a
  caller that does not expect it.
- **Removed behavior.** For every deleted or replaced line, name the guard,
  error path, or validation it enforced, and find where the new code enforces
  it again.
- **Callers and callees.** Grep for each changed symbol. Check that every call
  site still holds: new preconditions, changed return shapes, new exceptions,
  ordering assumptions.
- **Concurrency and process state.** Module-level or `globalThis` state,
  memoized promises, `AsyncLocalStorage` scopes, and anything shared between
  renders that run at once or between repeated runs in one process.
- **Cross-platform behavior.** Windows paths and drives, case-insensitive
  filesystems, path separators in anything written to disk.
- **What gets published.** Anything written into a manifest, report, HTML
  page, or the npm package: no absolute local paths, usernames, or secrets.
- **Error messages.** They name the problem and the fix, and building them
  cannot itself throw (for example `JSON.stringify` on a `BigInt`).
- **Docs and tests.** Public behavior changes are documented in `README.md` and
  the relevant `docs/` guide, `CHANGELOG.md` has an entry, and new behavior has
  tests, including the failure cases the review turned up.

Report what the review found and what you did about each finding: fixed,
deliberately left (with the reason), or not a problem. Do not present unreviewed
work as complete, and do not skip the review because a change looks small.

## Checks

Run these before committing; all must pass:

```bash
npm run lint
npm run check:duplicates
npm run typecheck
npm run typecheck:examples
npm test
npm run build
```

`npm run check` runs the full set, including the supply-chain and release
checks CI runs. Read the output, not just the exit code: a build warning, such
as the declaration bundler reporting a type that public types reference but no
entry exports, is a failure to fix before committing.

## Commits

Stage only the files you changed, by name. Never use `git add .` or
`git add -A`, and never commit `dist/`, coverage, logs, or package archives.
