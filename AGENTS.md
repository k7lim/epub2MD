# Agent Workflow Guide

Use bd as the source of truth for tasks. Do not maintain separate TODO lists unless asked.

## Start
- If possible, run `bd prime`.
- Get work: `bd ready --json`.

## During work
- Claim: `bd update <id> --status in_progress --json`.
- Create discoveries: `bd create "Title" -p 1 -t task --deps discovered-from:<id> --json`.
- Add blockers: `bd dep add <child> <parent> --json`.

## Finish
- Close: `bd close <id> --reason "Summary" --json`.
- Sync and push: `git pull --rebase && bd sync && git push`.
- Verify: `git status` must show "up to date with origin".

## Rules
- Always use `--json` for machine output.
- Always double-quote titles/descriptions.
- Do not use `bd edit` (human-only); use `bd update` flags instead.
- If daemon is unsafe (sandbox/CI/worktrees), use `bd --sandbox` or `bd --no-daemon`.
- Work is NOT complete until `git commit` succeeds. Never say "ready to push when you are".
- Need more context? Ask to open the smallest relevant doc instead of guessing.
