# CodeComms

A small desktop app for GitHub pull request conversations, laid out like a mail client. Every thread has a derived state saying whose turn it is, and the inbox, grouping and notifications all follow from that state.

- **Three panes:** smart folders and PRs, then threads, then the thread itself.
- **States:** Needs you, Waiting, Addressed?, Done, Resolved and Quiet. Done is yours alone, and Resolved means GitHub says so. Hover over one to see why it applies. A PR's Done and Addressed? sections mark the threads still open on GitHub, and can resolve them all at once.
- **PR header:** branch, size, author, PR state, review, checks and conflicts, and which folder the PR is checked out in, with menus for opening and copying. You can switch a PR between draft, open and closed, and hovering over the checks lists them all, failing first with what went wrong, each linking to its run.
- **Provider:** GitHub or Graphite per repo, detected or set by hand. With Graphite, links lead there and the checkout command uses `gt get`.
- **Stacks:** detected from base branches, so they work for Graphite, other tools and hand-made stacks. Named from their PR titles by the model built into macOS, when it's available. A PR in a stack has a Stack tab with all of the stack's PRs, everyone's, and whose move each one is. The Overview lists the stacks and PRs you're part of, in one repo or all of them, grouped by whose move it is. On both you can select PRs and mark them ready, make them drafts or ask someone to review all of them at once.
- **Replying:** a markdown editor with GitHub's own preview, @-mentions and suggestion blocks. You can also resolve threads, or mark them done locally.
- **Reviewing:** on someone else's PR, replies on code can start a review or be added to it, as on GitHub. Pending comments show in their threads, on the header's Review button, and in the sidebar, so a review you haven't submitted doesn't go stale.
- **Drafts:** saved as you type, sent now or after your next push, with `{commit}` filled in.
- **Filter:** Inbox and Waiting can show all threads, those on your PRs, or those on PRs you're reviewing.
- **PR overview:** above a PR's threads, its description and the links that tools posted as comments. Linear issues show without setup, and others, such as previews or test reports, are added from a bot's comment.
- **Files:** a PR's changed files and their diffs, in a tab beside the conversation. Switch between Remote (the PR on GitHub), Local (your local branch, pushed or not) and Difference (how the two differ). Marking a file seen is GitHub's Viewed checkbox, and says when a file changed since. Lockfiles start folded.
- **Worktrees:** every folder your repos are checked out in, with what's checked out, what isn't committed and which ones are free to reuse because their PR is done. PRs show where they're checked out in the sidebar and on the Overview, and open there in your editor: VS Code, Cursor, Windsurf, Zed, VSCodium or a command of your own.
- **PR actions:** shell commands you define once in Settings and run on a PR from its header, such as checking it out in a worktree, running its tests or opening an agent on it. They run in the worktree that has the PR checked out, or else the repo's checkout, with your terminal's environment, and get the PR's number, branch and so on as `CODECOMMS_*` variables. A background run tells you when it's done, and an interactive one opens a terminal you type into. A panel on the right shows the PR's runs, and the Actions folder lists them all.
- **Menu bar:** an icon with the inbox count, opening the inbox from any app. Click a thread to open it here, `Cmd`-click to open it in the browser, and right-click to mark it read or done. Settings can turn it off, or open the app in the background at login.

Built with Tauri, Nuxt, Vue 3, TypeScript, Nuxt UI and CodeMirror 6. `docs/SPEC.md` is the product spec, and `docs/ARCHITECTURE.md` explains how it works.

## Requirements

| Tool | Needed for | Setup |
| --- | --- | --- |
| [`gh`](https://cli.github.com) | Everything. The app has no login of its own. | `brew install gh`, then `gh auth login` |
| [`gt`](https://graphite.com/docs/command-line) | Optional. Lists your unsubmitted branches, and helps detect Graphite. | Without it, stacks still work. |
| [`apfel`](https://apfel.franzai.com) | Optional. Names your stacks with the model built into macOS, on this Mac. | `brew install apfel`, then turn on Apple Intelligence in System Settings. Needs macOS 26 on Apple Silicon. Without it, stacks are called "Stack #2". |
| [`mise`](https://mise.jdx.dev) | Building. Installs the pinned Rust, Node and pnpm. | `mise install` in this folder |

Without `mise`, you need Rust, Node 26 and pnpm 12, plus Xcode Command Line Tools on macOS. It's built and tested on macOS only.

## Develop

```sh
mise install
pnpm install
pnpm dev          # the app, with hot reload
```

## Build

```sh
pnpm build        # src-tauri/target/release/bundle/macos/CodeComms.app
```

The app is only ad-hoc signed, not notarized, so another Mac blocks it the first time. Open it once, then choose **Open Anyway** in System Settings > Privacy & Security. Updates install without asking again.

## Release

Bump `version` in `src-tauri/tauri.conf.json`, merge to main, then publish a GitHub release tagged `vX.Y.Z`. The workflow fails if the two don't match. The Release workflow builds the app for Apple Silicon and attaches it as a `.dmg`, along with the update and its `latest.json`. Running copies offer it within a few hours, or straight away from **CodeComms > Check for Updates…**.

Updates are signed. The private key lives outside the repo, in `~/.tauri/codecomms.key`, with its password in `~/.tauri/codecomms.key.password`. The workflow reads them from the repo secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and only its build makes the signed update, through `src-tauri/tauri.release.conf.json`, so `pnpm build` works without them. Losing the key means running copies can't update anymore, because they only trust the public key in `tauri.conf.json`.

CI runs `pnpm check` on Linux for every PR and every push to main.

## Use

Add a repo with **File > Add Repo…** (`Cmd/Ctrl+N`). Only PRs you're involved in load their threads up front, so even a repo with hundreds of open PRs is ready quickly. Every other open PR is listed under Other open, and loads when you open it.

| Key | Action |
| --- | --- |
| `j` / `k` | Next or previous item in the list: thread, draft, run, file in the Files tab, PR in the Stack tab, or row on the Overview or Worktrees |
| `n` | Next thread that needs you, file you haven't seen, run you haven't read, or PR in the stack or row on the Overview that's your move |
| `Enter` | Open the highlighted row on the Overview: a PR opens, a stack opens or closes, and while selecting the PR is picked |
| `v` | Mark the file seen, or not |
| `Cmd/Ctrl+←` / `Cmd/Ctrl+→`, or `Cmd/Ctrl+[` / `Cmd/Ctrl+]` | Go back or forward, as in a browser. The mouse's back and forward buttons do the same. `j`, `k` and `n` don't add steps of their own |
| `g i` / `g w` / `g d` / `g a` / `g o` / `g t` | Go to Inbox, Waiting, Drafts, Actions, the Overview or Worktrees |
| `g m` | Go to the PR's main thread |
| `g p` | Open the thread in PR view |
| `g c` / `g f` / `g s` | Show the PR's conversation, its changed files, or its stack |
| `f a` / `f m` / `f r` | Show all threads, runs or Overview items, those on your PRs, or those on PRs you're reviewing |
| `x` | Select PRs in the Stack tab or on the Overview, to change their status or ask for reviews on all of them at once |
| `r r` | Reply |
| `r c` / `r a` / `r x` | Review the PR with a comment, an approval, or requested changes |
| `e` | Resolve or unresolve |
| `d` | Mark done locally, or undo it |
| `Cmd/Ctrl+\` | Move the reply section below or next to the thread |
| `Cmd/Ctrl+Shift+P` | Show or hide the preview next to the editor |
| `o p` | Open PR in the browser, on the repo's provider |
| `o t` | Open thread in the browser |
| `o g` | Open PR on GitHub |
| `o e` | Open file in editor |
| `o w` | Open the folder the PR is checked out in, in the editor |
| `c b` | Copy branch name |
| `c c` | Copy checkout command |
| `c l` | Copy link to PR |
| `c g` | Copy link to GitHub |
| `c t` | Copy title |
| `Cmd/Ctrl+K` | Open the command bar |
| `?` | Show keyboard shortcuts |
| `Cmd/Ctrl+,` | Open settings |
| `Cmd/Ctrl+B` | Show or hide the sidebar |
| `Cmd/Ctrl+J` | Show or hide the runs of the PR on screen |
| `Cmd/Ctrl+R` | Refresh the PR on screen, or everything when none is open |
| `Cmd/Ctrl+Shift+R` | Reload: fetch everything now, keeping what you're typing |
| `Cmd/Ctrl+N` | Add a repo |
| `Cmd/Ctrl+=` / `Cmd/Ctrl+-` / `Cmd/Ctrl+0` | Zoom the whole window in or out, or reset it |
| `Cmd/Ctrl+Shift+=` / `Cmd/Ctrl+Shift+-` | Make thread text and the editor larger or smaller, leaving the rest of the app alone |
| `Cmd/Ctrl+Enter` | Send, or add to your pending review |
| `Cmd/Ctrl+Shift+Enter` | The other way: after the next push on your PR, or start a review on someone else's |
| `Esc` | Leave the editor |

Single keys are off while you're typing. In a terminal, every key goes to the program.

Drag the lines between panes to resize them, and double-click one to reset it. The sizes are remembered.

The reply section can sit below the thread or to its right, where the editor is taller. The editor shows Write, Split or Preview. Split shows the live preview beside the editor when the reply is below the thread, and under it when the reply is on the right.

To open a thread's file in your editor, see a PR's local branch in the Files tab or list the repo's worktrees, choose **Set local checkout…** from a repo's `…` menu. Pick the editor in **Settings › Code**.

Settings (the gear at the bottom left) has:

- **PR list:** two-line cards, or compact one-line rows.
- **PR title format:** how titles split into type, scope and description. The default is conventional commits, `<type>[(<scope>)][!]: <description>`. Square brackets mark an optional part, and a backslash makes the next character literal. Titles that don't match are shown in full.
- **AI provider:** Apple on-device or Off. Only PR titles are sent to the model, and they stay on this Mac.

## Test

```sh
pnpm check        # everything below, in order. Run it before a commit.

pnpm format:check # Prettier and rustfmt. `pnpm format` fixes it.
pnpm lint         # ESLint with type information, including the layer boundaries. `pnpm lint:fix` fixes what it can.
pnpm lint:rust    # clippy, failing on warnings
pnpm typecheck    # the app, core, adapters and all tests
pnpm test         # domain, sync, adapter and app logic. No rendered UI, no network.
pnpm test:rust
```

The end-to-end tests talk to real GitHub and only write to a private test repo:

```sh
pnpm sandbox:seed                  # creates and seeds pabueco/codecomms-sandbox
node scripts/sandbox-push.mjs seed/plain   # once after seeding: the Files test expects a pushed change
pnpm test:e2e
CODECOMMS_E2E_REPO=owner/name pnpm test:e2e    # adds read-only checks on a real repo
```

To change which repo that is, edit `tests/e2e/guard.ts`, the two sandbox scripts, and the repo and login written out in `tests/e2e/audit.e2e.ts` and `tests/e2e/sandbox.e2e.ts`.

## Data

Everything stays on this machine, in `~/Library/Application Support/dev.pabueco.codecomms/codecomms.db`. Your GitHub token stays with `gh`, and the app only holds it in memory on the Rust side. Removing a repo deletes its cached data and stack names.
