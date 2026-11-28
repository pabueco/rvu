# CodeComms

CodeComms is a macOS app for the conversations on your GitHub pull requests. It lays them out like a mail client, and for every thread it tells you whose turn it is.

<!-- screenshot: main window -->

## Why

GitHub organizes review comments around the diff. Notifications arrive without their context, and once you have a few PRs open, some of them stacked, nothing tells you which threads are waiting on you, which are waiting on someone else, and which nobody needs to answer.

CodeComms makes the thread the unit of work, not the file or the PR. Each thread gets a state, worked out from who wrote last and what your role on the PR is. The inbox, the sidebar's counts, the notifications and the menu bar all follow from that state, so an empty inbox means you've answered everyone who is waiting on you.

It's made for one developer working in a team across a handful of repos. There is no server and no account: it talks to GitHub with your `gh` login and keeps its cache on your Mac.

## Install

CodeComms needs the [GitHub CLI](https://cli.github.com), logged in:

```sh
brew install gh
gh auth login
```

Then download the `.dmg` from the [latest release](https://github.com/pabueco/codecomms/releases/latest) and drag CodeComms into Applications. Release builds are for Apple Silicon.

The app is ad-hoc signed but not notarized, so macOS blocks it the first time you open it. Close the warning, go to System Settings > Privacy & Security, and choose **Open Anyway**. This is needed once, and macOS won't ask again for updates.

CodeComms looks for an update at launch and every six hours, and offers it in a notice where you choose Install or Later. **CodeComms > Check for Updates…** looks right away. On an Intel Mac, build it from source (see [Development](#development)).

Two other tools are optional:

| Tool | What it adds | Without it |
| --- | --- | --- |
| [`gt`](https://graphite.com/docs/command-line) | Lists your branches that have no PR yet, and helps detect that a repo uses Graphite. | Stacks still work. They're found from base branches. |
| [`apfel`](https://apfel.franzai.com) | Names your stacks with the model built into macOS. Needs macOS 26, Apple Silicon and Apple Intelligence turned on. Install with `brew install apfel`. | Stacks are called "Stack #2" and so on. |

## Getting started

Add a repo with **File > Add Repo…** (`Cmd+N`). CodeComms loads the threads of every PR you're involved in straight away: the ones you wrote, were asked to review, commented on, were mentioned in or are assigned to. Every other open PR is listed under Other open and loads when you open it, so a repo with hundreds of open PRs only fetches threads for the ones you're in.

The window has three panes. On the left are the smart folders (Overview, Inbox, Waiting, Drafts, Actions and Worktrees) and your repos, with their PRs grouped as Mine, Reviewing, Involved and Other open. The middle pane lists threads, and the right one shows the thread you picked.

Some features work with the repo on your machine: opening a file in your editor, comparing a PR with your local branch, listing worktrees and running actions. For those, choose **Set local checkout…** in the repo's `⋯` menu.

Press `?` for the keyboard shortcuts. Nearly everything has one, and `Cmd+K` opens a command bar that finds PRs, people and commands. Settings is `Cmd+,`. The help button in the sidebar explains the setup and what each state means.

## Features

- An inbox of every thread waiting on you, across all your repos, and a Waiting folder for the ones waiting on others.
- A state on every thread saying whose turn it is, with the reason on hover.
- Replies in a Markdown editor with GitHub's own preview, @-mentions, suggestion blocks and image and video uploads.
- Reviews started, added to and submitted from the app, sharing the pending review with github.com.
- Drafts saved as you type, sent now or after your next push.
- Stacked PRs, found from base branches, and an Overview of whose move each stack and PR is.
- A Files tab with a PR's diff as GitHub has it, as your local branch has it, or the difference between the two.
- Every worktree of your repos, which PR each one holds, and which are free to reuse.
- PR actions: shell commands of your own, run on a PR from its header.
- A PR header with its review, checks, conflicts and labels, and where it's checked out.
- A PR's title edited in place from its header, and its description written or edited from the keyboard with `e t` and `e d`.
- Links that tools post as comments, collected above a PR's threads. Linear issues show without setup. For other links, such as previews or test reports, choose **Add to PR links…** on the bot's comment, and Settings > PR links lists them.
- PR titles split into type, scope and description, using conventional commits by default. Settings > Appearance changes the format, and a title that doesn't match shows in full.
- A menu bar icon with the inbox count, and desktop notifications.
- Graphite as a repo's provider: links open on Graphite, and the copied checkout command uses `gt get`. The provider is detected, or set in Settings > Repos.

## Thread states

A thread is anything you can answer: a review thread on code, a review with text, or the PR's main conversation. Each one is in one of six states, worked out again whenever something changes:

| State | Meaning |
| --- | --- |
| Needs you | Your turn. Someone wrote to you after your last message, or your review was requested. |
| Waiting | You've had your say, and it's someone else's turn. |
| Addressed? | The code under the thread changed and nobody has written since, so it may be handled. |
| Done | You marked it done here. It stays open on GitHub, and a new message brings it back. |
| Resolved | Resolved on GitHub. |
| Quiet | You aren't part of it, or there's nothing left to answer. |

The Inbox holds every Needs you thread. Your own approved PR lands there too, as one item, when it's ready to merge or held up by failing checks or conflicts, since either way it's your move.

Done is for a thread you're finished with that stays open on GitHub, for the reviewer to resolve or for you to resolve later. In a PR, the Done and Addressed? sections can resolve all of their open threads at once. `d` marks a thread done and `Shift+D` resolves it.

Inbox and Waiting can show all threads, only those on your PRs, or only those on PRs you're reviewing. The filter changes the list and nothing else: the badge, the menu bar and notifications always count the whole inbox.

Settings > People & bots decides who counts as a person. You can list bots whose comments should count like a person's, bots whose reviews count toward approval, and logins to ignore. "Wait for every reviewer", on by default, holds your PR back from Approved until everyone who reviewed or was asked has answered. Turned off, the host's verdict is enough.

## Replying and reviewing

The reply box is a Markdown editor. Its preview is rendered by GitHub's own Markdown endpoint, so it looks the way it will on GitHub. @-mentions complete from the repo's people, and on a code thread you can insert a suggestion block filled with the lines under the thread. Pasting or dropping an image or video uploads it, as on github.com. The reply box sits below the thread or beside it (`Cmd+\`).

On your own PR, a reply goes out now (`Cmd+Enter`) or after your next push (`Cmd+Shift+Enter`). Replies held for a push wait in Drafts, and when CodeComms sees the PR's head commit change, it offers to send them. `{commit}` in a reply becomes a link to the newest commit when it's sent, so "Fixed in {commit}" points at the right one.

Drafts are saved as you type and survive a restart. A reply that fails to send stays a draft and shows the error.

On someone else's PR, a reply on code can start a review or be added to the one you have pending, as on GitHub. The pending review lives on GitHub, so a review started in the browser and one started here are the same review. Pending comments show in their threads, on the header's Review button and in the sidebar, so a review you haven't submitted doesn't get forgotten. The Review button submits it as a comment, an approval or a request for changes.

## Stacks and the Overview

A stack is a chain of PRs where each one is based on another's branch. CodeComms finds stacks from base branches alone, so they work for Graphite, other stacking tools, stacks made by hand and other people's stacks. When Graphite restacks a parent without its child and moves the child's base to `graphite-base/<number>`, the child stays where it was in the stack. With `gt` set up in the checkout, your branches that don't have a PR yet show up as well.

Each PR in a stack has a turn, from your side: Your move, Ready to merge, Waiting or Draft. A stack goes by the most pressing turn among its PRs, so a draft on top doesn't hide feedback further down, and a ready PR waits while one under it isn't ready.

A PR in a stack gets a Stack tab with every PR of the stack, everyone's, and whose move each one is. The Overview lists every stack and PR you're part of, in one repo or all of them, grouped by turn and sorted by how long each has waited. On both you can select PRs (`x`) and mark them ready for review, convert them to drafts, ask someone to review, or add labels to all of them at once.

Stacks are named from their PR titles by the model built into macOS, through `apfel`. Only the titles are sent, and they stay on your Mac. Settings > General picks the model or turns naming off, and can change how the names should read.

## Files

The Files tab shows a PR's changed files as a tree, with each file's diff. When your local branch differs from GitHub's, a switch picks what you're looking at:

- Remote is the PR as GitHub has it, and works without a checkout.
- Local is your local branch of the same name, committed changes only, pushed or not.
- Difference is how Local differs from Remote: what you're about to push, or whether your copy of someone's PR is current.

Marking a file seen (`v`) sets GitHub's Viewed checkbox, so it matches the browser, and a file that changes after you've seen it says so. `n` goes to the next file you haven't seen. Lockfiles and other generated files start folded.

Review threads show in the diff at their lines, as whole threads you can reply in and resolve, with a bar beside the lines they're about. Each card leads with the thread's state, and folds to one row once it's resolved or marked done. Resolve closes a thread on GitHub for everyone; Mark done only hides it from you until someone writes again. Settings > Code > Comments puts them beside the diff, in a column you can drag wider, or inline. A "+" on the line numbers, or dragged over a range, starts a new comment, and "Comment on file" comments on the whole file. New comments are drafts until sent, on their own or into your review. The Comments menu above the files narrows them to files with comments, or to one person's, and the view menu hides seen files and resolved threads. Local shows comments only on files that match GitHub's version, as only then do the line numbers match.

To show Local, CodeComms may fetch the PR's newest commit into your checkout. That only adds objects, and never changes a branch, a tag or your working tree.

## Worktrees and PR actions

CodeComms reads every worktree of each repo with a local checkout, and finds where each PR is checked out. The PR header shows that folder, how many changes aren't committed there, and how it stands against GitHub. The Worktrees folder lists them all and marks a worktree free to reuse once its PR is merged or closed and nothing in it would be lost. CodeComms only reads worktrees, and never creates, switches or removes one.

Files and folders open in your editor: VS Code, Cursor, Windsurf, Zed or VSCodium, picked in Settings > Code. Any other editor works through a custom command, which gets `CODECOMMS_FOLDER`, `CODECOMMS_FILE` and `CODECOMMS_LINE`.

A PR action is a shell command you define once in Settings > Actions and run on a PR from the Run menu in its header, or from the command bar. For example, an action can check the PR out and run its tests, or start a coding agent on it. An action runs in the worktree that has the PR checked out, or else in the repo's checkout, with your login shell's environment, and gets the PR as variables:

| Variable | Value |
| --- | --- |
| `CODECOMMS_REPO` | The repo, `owner/name` |
| `CODECOMMS_PR_NUMBER` | The PR's number |
| `CODECOMMS_PR_URL` | The PR on GitHub |
| `CODECOMMS_BRANCH` | The head branch |
| `CODECOMMS_BASE_BRANCH` | The base branch |
| `CODECOMMS_HEAD_SHA` | The head commit |

```sh
gh pr checkout "$CODECOMMS_PR_NUMBER" && pnpm test
```

The command runs exactly as you wrote it. The PR's details only ever arrive as variables, so a branch name can't turn into part of the command.

A background action runs in a read-only terminal and notifies you when it's done. An interactive one opens a terminal you type into. The runs of the PR on screen are in a panel on the right (`Cmd+J`), and the Actions folder lists every run. Closing the window doesn't stop them. Quitting asks first.

## Menu bar and notifications

The menu bar icon shows the inbox count and opens the inbox over whatever app you're in. Click a thread to open it in CodeComms, `Cmd`-click it to open it in the browser, or right-click it to mark it read or done without leaving the panel.

Desktop notifications come when a thread starts needing you, someone asks for your review, your PR is approved, or an action finishes. Your own messages never notify. Each kind can be turned off in Settings > Notifications. Settings > General can hide the menu bar icon, or open CodeComms at login, in the background, so the menu bar icon and notifications work before you open the window.

## Privacy and data

CodeComms has no server of its own. It calls the GitHub API directly with the token from `gh auth token`, which only the app's Rust side holds, in memory. The web view that renders comments never sees it.

Everything it caches, along with your drafts, read markers and settings, is in one SQLite database at `~/Library/Application Support/dev.pabueco.codecomms/codecomms.db`. Removing a repo deletes its cached data.

Stack naming is the only feature that uses a language model, and the model runs on your Mac. Only PR titles are sent to it.

## Status and limits

CodeComms is at version 0.1. Expect changes between releases, including to the state rules. Current limits:

- It runs on macOS only, and release builds are for Apple Silicon. On macOS 13 and earlier, syncing may slow down while the window is hidden. CI runs the checks and unit tests on Linux, but the app itself is only built and used on macOS.
- It works with GitHub only. Graphite works on top of GitHub, and GitLab and Bitbucket aren't supported.
- It's one person's view. There are no shared or team views.
- It isn't notarized, hence the Open Anyway step.
- Uploads take images and videos. For other files, "Continue on GitHub" copies your reply and opens the thread in the browser, where you can attach them.

## Development

[mise](https://mise.jdx.dev) installs the pinned toolchain from `mise.toml`: Rust 1.99, Node 26 and pnpm 12. Without mise, install those yourself, plus the Xcode Command Line Tools. Running the app also needs `gh`, logged in.

```sh
mise install
pnpm install
pnpm dev          # the app, with hot reload
pnpm build        # src-tauri/target/release/bundle/macos/CodeComms.app
```

| Command | What it does |
| --- | --- |
| `pnpm check` | Everything below except `test:e2e`, in order. Run it before a commit. |
| `pnpm format:check` | Prettier and rustfmt. `pnpm format` fixes it. |
| `pnpm lint` | ESLint with type information, including the layer boundaries. `pnpm lint:fix` fixes what it can. |
| `pnpm lint:rust` | Clippy, failing on warnings. |
| `pnpm typecheck` | The app, core, adapters and all tests. |
| `pnpm test` | The TypeScript unit tests. |
| `pnpm test:rust` | The Rust tests. |
| `pnpm test:e2e` | End-to-end tests against real GitHub. See `docs/TESTING.md`. |

CI runs `pnpm check` on Linux for every PR and every push to `main`.

The app is built with Tauri, Nuxt, Vue 3, TypeScript, Nuxt UI and CodeMirror 6. Most of it is TypeScript. `core/` holds the logic (states, stacks, drafts, views) as pure code with no I/O, `adapters/` talk to GitHub, Graphite, SQLite and the model, `app/` is the UI, and `src-tauri/` is a thin Rust layer for the token, HTTP, processes, terminals and the OS.

More in `docs/`:

- [`ARCHITECTURE.md`](docs/ARCHITECTURE.md): how it works, and why
- [`SPEC.md`](docs/SPEC.md): how the app behaves, in detail
- [`TESTING.md`](docs/TESTING.md): the unit tests and the end-to-end suite
- [`RELEASING.md`](docs/RELEASING.md): cutting a release, and the signing key

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
