# CodeComms

A small desktop app for GitHub pull request conversations, laid out like a mail client. Every thread has a derived state saying whose turn it is, and the inbox, grouping and notifications all follow from that state.

- **Three panes:** smart folders and PRs, then threads, then the thread itself.
- **States:** Needs you, Waiting, Addressed?, Resolved and Quiet. Each one says why it applies.
- **Stacks:** detected from base branches, so they work for Graphite, other tools and hand-made stacks.
- **Replying:** a markdown editor with GitHub's own preview, @-mentions and suggestion blocks. You can also resolve threads, or mark them done locally.
- **Drafts:** saved as you type, sent now or after your next push, with `{commit}` filled in.

Built with Tauri, Nuxt, Vue 3, TypeScript, Nuxt UI and CodeMirror 6. `docs/SPEC.md` is the product spec, and `docs/ARCHITECTURE.md` explains how it works.

## Requirements

| Tool | Needed for | Setup |
| --- | --- | --- |
| [`gh`](https://cli.github.com) | Everything. The app has no login of its own. | `brew install gh`, then `gh auth login` |
| [`gt`](https://graphite.com/docs/command-line) | Optional. Lists your unsubmitted branches. | Without it, stacks still work. |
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

The app isn't signed, so on another Mac you may need to right-click it and choose **Open** the first time.

## Use

Add a repo with **File > Add Repo…** (`Cmd/Ctrl+N`). A big repo takes a few minutes the first time: 470 open PRs took about three minutes. Your own PRs come first, and the app is usable while it runs.

| Key | Action |
| --- | --- |
| `j` / `k` | Next or previous thread |
| `n` | Next thread that needs you |
| `r` | Reply |
| `e` | Resolve or unresolve |
| `d` | Mark done locally, or undo it |
| `o` | Open on GitHub |
| `Cmd/Ctrl+Enter` | Send |
| `Cmd/Ctrl+Shift+Enter` | Send after the next push |
| `Esc` | Leave the editor |

Drag the lines between panes to resize them, and double-click one to reset it. The sizes are remembered.

To open a thread's file in VS Code, choose **Set local checkout…** from a repo's `…` menu.

## Test

```sh
pnpm test         # domain, sync and adapter logic. No UI, no network.
pnpm lint         # includes the layer boundaries
pnpm typecheck
```

The end-to-end tests talk to real GitHub and only write to a private test repo:

```sh
pnpm sandbox:seed                  # creates and seeds pabueco/codecomms-sandbox
pnpm test:e2e
CODECOMMS_E2E_REPO=owner/name pnpm test:e2e    # adds read-only checks on a real repo
```

To change which repo that is, edit `tests/e2e/guard.ts` and the two sandbox scripts.

## Data

Everything stays on this machine, in `~/Library/Application Support/dev.pabueco.codecomms/codecomms.db`. Your GitHub token stays with `gh`, and the app only holds it in memory on the Rust side. Removing a repo deletes its cached data.
