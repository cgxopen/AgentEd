# CLAUDE.md — Working instructions for AI dev sessions

This file is read by Claude Code (DEV) sessions working on AgentEd. It is intentionally short; the product truth lives in [REQUIREMENTS.md](REQUIREMENTS.md).

## Before you start — read these, in this order

1. **[REQUIREMENTS.md](REQUIREMENTS.md)** — what the product is and what it must never do.
2. This file, in full.

**The project status and its history** - the phase, the ordered agenda, the decisions taken, what merged - are kept by the maintainer in a private repository, not in this one. A session working for the maintainer is given its location in the brief. Anyone else works from the open issues and pull requests, which are the live state either way.

Then **verify the live state against the repository before planning or reporting anything**: which pull requests are open, what is on `main`, which branches exist. Your session context goes stale — a branch you remember may already be merged and deleted, an issue you remember as next may already be closed. The repository is the state; your memory of an earlier session is not. Never report project status from context alone.

## What this project is

AgentEd is an **easy-to-use visual Markdown editor** (Tauri 2 + TypeScript + TipTap), made first for AI instructions and knowledge files, with light instrumentation for them (metadata, links between files, a token estimate). Priority order on any trade-off: **(1) ease of use → (2) speed & lightness → (3) AI instrumentation.**

Read REQUIREMENTS.md before changing anything — it is the single source of product truth. The repository was reset in August 2026 ([ADR-001](docs/ADR/ADR-001-reset-and-simplification.md)); pre-reset history and ADR-001..034 live in the private `agented-archive` repo. Do not reintroduce removed machinery (profiles, validation panel, frontmatter injection) — the removal is deliberate, not a refactor opportunity.

## Non-negotiable invariants

- **R-C2 Clean round-trip**: open→save with no edits must not alter the file. Never emit non-standard markdown syntax.
- **R-C3 No silent writes**: the editor never writes to disk without an explicit user save decision; every destructive path — including window close and app quit — goes through the unsaved-changes gate.
- **R-C14 No silent overwrite**: before every save, compare on-disk state (mtime/hash); on external change the user chooses reload / overwrite / save-as. Never write lock files next to user documents.
- **Q1 Size budget**: Windows installer stays in the ~3 MB class. **No new runtime dependency without explicit owner approval** — state the size impact in the PR.
- **Q3 Offline**: AgentEd makes no network calls of its own. What the embedded web runtime underneath does is not in its control — on Windows, WebView2 reaches Microsoft on port 443 after it starts, `edge.microsoft.com` at every launch on Windows 11 and a second name in some launches, and not at every launch on Windows 10, and speculatively looks up the hostname of a link when the pointer enters it, before any click; the Windows DNS client also asks `wpad`. AgentEd has no setting for any of them, and for the lookup a remedy was built, measured, and changed nothing. Q3 in REQUIREMENTS carries the figures and the builds.

## Design rules

- Machinery stays **silent when not relevant**: no modes, no upfront choices. Statusbar badges are descriptive, never blocking.
- **All file access and OS integration goes through `src/platform`** — never call Tauri APIs directly from UI or editor code. This keeps future targets (PWA, mobile) feasible.
- User-facing wording avoids jargon ("Metadata", not "Frontmatter").
- **English everywhere** in this repository: code, comments, docs, commit messages, PRs, issues.

## Module map (post-conversion)

`src/app` (bootstrap/state) · `src/editor` (TipTap setup, input rules) · `src/formats` (markdown serialization — round-trip critical, test any change) · `src/platform` (all Tauri/file access) · `src/templates` (3 plain seeds) · `src/ui` (header, statusbar, sidebar, dialogs) · `index.html` (the application shell: the visible words of the menus, the header, the sidebar and the dialog markup; `src/ui` binds them by id) · `src/types` · `src-tauri` (Rust shell — keep minimal; `panic = "abort"`, full LTO on release).

## Coding standards (NASA-derived, compact)

- Small, single-purpose functions; modules ≤ ~300 lines as a guideline, counted in lines of code: comment and blank lines do not count, since these rules ask for both short modules and comments that explain.
- No unbounded recursion or loops over user input; every scan has an explicit bound (keep existing bounds visible in the code).
- Handle every error path explicitly; no silent catch. User-visible failures get a dialog or statusbar note — never data loss.
- TypeScript strict; `biome` clean; `rustfmt` + `clippy -D warnings` clean.
- Tests colocated (vitest). Serialization changes require round-trip tests.
- A comment may not assert a property the code does not have. Comments explaining a mechanism are wanted and this codebase is built on them; what is forbidden is a load-bearing claim — this is bounded, this is guarded, this branch is unreachable — with nothing at the address it names. Where such a claim cannot be checked, write what is true instead.
- `isTauri` answers which platform this is, and nothing else. A question about what this build **can do** is answered by whatever owns that capability, not by the platform name. Where the platform flag is the only answer available, the comment beside it says why, and names what would replace it.

## Workflow

- Work only from a GitHub issue; one issue = one branch (`fix/…`, `feat/…`, `conversion/…`) = one PR to `main`. **Never push to `main` directly.**
- Conventional commits: `feat:`, `fix:`, `docs:`, `ci:`, `refactor:`, `chore:`.
- PR description: what changed, why, how it was verified (include Windows verification), and size impact for anything touching dependencies or bundling.
- CI must be green. The single required check is `pipeline-ok`, the last job of `.github/workflows/ci.yml`, shown on a pull request as Pipeline OK. Do not change workflows unless an issue asks for it.
- Do not fix unrelated things in the same PR — open an issue instead.

## Verification before any PR

```
npm run check && npx tsc --noEmit && npm test && npm run build
cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test
```

Then `npm run tauri dev` on Windows for a manual smoke test: open → edit → save → all close paths (File → Close, window ✕, app quit) behave per R-C3. When no Windows machine is available, say so explicitly in the PR and list what the owner must test by hand — never imply a verification you did not run.
