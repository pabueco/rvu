# <img src="src-tauri/icons/128x128@2x.png" width="48" align="absmiddle" alt=""> rvu

rvu is a macOS app for reviewing GitHub pull requests. It shows which threads need your response and which are waiting on someone else. You can read diffs, reply to comments, and submit reviews from the app.

<!-- screenshot: main window -->

## Install

Install the GitHub CLI and sign in.

```sh
brew install gh
gh auth login
```

Download the `.dmg` from the [latest release](https://github.com/pabueco/rvu/releases/latest). Open it and drag **rvu** into **Applications**. Release builds are for Apple Silicon. On Intel Macs, [build from source](#development).

Release builds use ad-hoc signing and ship without notarization. If macOS blocks the app on first launch, use Terminal to remove the download quarantine attribute and open the app.

```sh
xattr -dr com.apple.quarantine /Applications/rvu.app
open /Applications/rvu.app
```

If you copied `rvu.app` to another writable folder, use its path in both commands.

You can also dismiss the warning and choose **Open Anyway** in **System Settings > Privacy & Security**. Updates install without repeating this step.

rvu checks for updates at launch and every six hours. To check manually, choose **rvu > Check for Updates…**.

## Getting started

1. Choose **File > Add Repo…** (`Cmd+N`) and add a GitHub repo.
2. Open **Inbox** for threads that need your attention, or **Waiting** for threads that need a response from someone else.
3. To use local diffs, worktrees, your editor, or PR actions, choose **Set local checkout…** from the repo menu.

The sidebar lists your folders and repos. The middle pane lists threads, and the right pane shows the selected thread. Each repo shows all its open PRs under **Mine**, **Reviewing**, **Involved**, and **Other open**. rvu loads threads for PRs you're involved in right away and loads **Other open** threads when you select a PR.

Press `?` for keyboard shortcuts, `Cmd+K` to find PRs, people, and commands, or `Cmd+,` for Settings.

## Features

- **Inbox across repos.** See which threads need you and which are waiting on someone else.
- **Activity.** Read what happened on your PRs by day, with what people said shown in place.
- **GitHub reviews.** Write Markdown replies with code suggestions, save drafts for your next push, and submit reviews from rvu.
- **PR management.** Check review and CI status, edit PRs, request reviews, and collect links from tools like Linear.
- **Stacked PRs.** See what needs attention across manual and Graphite stacks, and update several PRs at once.
- **Local and GitHub diffs.** Compare committed changes, comment on lines, and sync viewed files with GitHub.
- **Worktrees and PR actions.** Check a PR out or find where it is, open files in your editor, and run your own prompts and shell commands on it.
- **Agents.** Have Claude Code, Codex, or another agent review or explain a PR, answer its report point by point, and ask it about comments and lines.
- **Keyboard navigation.** Jump between threads, files, and stacks, or find a PR by pasting its link into the command bar.
- **Find on the page.** `Cmd+F` finds text in the window, code in diffs included, and highlights every match.
- **Menu bar inbox.** Read threads and mark them done from the menu bar, with configurable desktop notifications.

## Thread states

rvu tracks the main PR conversation, submitted reviews, and individual code threads. It uses your role, recent replies, and PR activity to pick a state. Hover over a state badge to see the reason.

| Thread state | Meaning |
| --- | --- |
| Needs you | Someone replied or mentioned you, your review was requested, or your PR needs you to act. |
| Waiting | Someone else needs to respond. |
| Addressed? | The code under the comment changed, or the author asked you to review again. |
| Done for you | You marked the thread done locally. A new reply brings it back. |
| Resolved | The code thread is resolved on GitHub. |
| Quiet | No response is expected from you. |

The **Inbox** shows **Needs you** threads from all your repos. It also shows your approved PRs when they're ready to merge or need you to deal with checks or conflicts. **Waiting** shows conversations where someone else has the next step. Both folders can show all threads, just your PRs, or just the PRs you're reviewing. The menu bar, Dock badge, and notifications cover the full inbox.

Press `d` to mark a thread done on your Mac. Press `Shift+D` to resolve or unresolve a code thread on GitHub. In a PR's **Done** and **Addressed?** sections, you can resolve all eligible threads in the section at once.

Use **Settings > People & bots** to ignore accounts, count a bot's comments as a person's, or allow a bot's reviews to count. **Wait for every reviewer** is on by default. With it on, rvu waits for approval from everyone who reviewed or was asked. With it off, rvu uses GitHub's review decision, or a single approval when GitHub doesn't require reviews.

## Replying and reviewing

The Markdown editor can show the preview beside the text. GitHub renders the preview, and mention suggestions come from the repo. In a code thread, you can insert a suggestion block with the lines under review. Press `Cmd+\` to move the reply box below or beside the thread.

You can quote a comment in a reply, react with emoji, and edit or delete your own comments.

Paste or drop an image or video to upload it. Uploading requires write access to the repo. For other file types, or if you lack write access, **Continue on GitHub** copies your draft and opens the thread in the browser.

Drafts save as you type and survive a restart. On your own PR, press `Cmd+Enter` to send a reply now or `Cmd+Shift+Enter` to queue it for the next push. When the PR's head commit changes, rvu asks whether to send queued drafts. You can enable automatic sending in **Settings > Replying**. Detected restacks still ask first. At send time, `{commit}` becomes a link to the latest commit on the PR. If sending fails, the reply stays in **Drafts**.

On someone else's PR, a code comment can start a pending review or go into an existing one. GitHub stores the pending review, so you can start it in the browser and continue in rvu. The PR's **Review** button lists pending comments and submits the review as a comment, approval, or request for changes.

## Managing pull requests

Use the PR header to see who has reviewed, which checks are failing, and whether the branch has conflicts. The checks menu shows failed GitHub Actions steps when available. Edit the title in place with `e t` or edit the description with `e d`. Use the header to change labels or, on your own PR, request reviews, change draft status, close it, or reopen it.

rvu can show the type and scope of a conventional commit title separately, as in `fix(sync): retry failed requests`. Change the format in **Settings > Appearance**. Titles that don't match appear in full.

Linear issue links appear automatically. To collect other links above the PR conversation, choose **Add to PR links…** on a bot comment. Manage those rules in **Settings > PR links**.

## Stacks and the Overview

rvu detects a stack when one open PR uses another PR's branch as its base. This works for stacks created by hand or with a stacking tool. The **Stack** tab shows the order of the PRs, including branches off the main chain, and who needs to act on each PR. A PR is shown as ready to merge once it and the PRs below it are ready.

The **Overview** shows the stacks and standalone PRs you're involved in, across one repo or all of them. It groups them into **Your move**, **Ready to merge**, **Waiting on others**, and **Drafts**. Sort by **Longest waiting** or **Newest activity**. Press `x` in the Overview or Stack tab to select PRs and change draft status, request reviews, or add labels in bulk. Bulk review requests and labels apply to selections within one repo.

With `gt` set up in a local checkout, rvu also shows your stacked branches that don't have PRs yet. rvu can detect Graphite, or you can choose it in **Settings > Repos**. With Graphite selected, PRs open in Graphite by default and the copied checkout command uses `gt get`. When both PRs are loaded, rvu can keep a child PR in its stack if a partial restack moves its base to `graphite-base/<number>`. [Graphite CLI](https://graphite.com/docs/command-line)

You can install `apfel` with `brew install apfel` to name stacks from their PR titles. This requires macOS 26 or later, Apple Silicon, and Apple Intelligence. The model runs on your Mac and receives only PR titles. Choose the provider, customize the naming instructions, or turn naming off in **Settings > General**. [apfel](https://apfel.franzai.com)

## Inspect

**Inspect**, in the strip above a PR's description, has one agent read the PR by behavior, look for problems, and have another agent check every point. **Behavior** goes first and maps what the PR does. **Problems** follows and links what it finds to that map. Then **Check** tries to disprove each item and responds to it: it agrees, or it disagrees and says why. A disagreement shows in an orange box and needs your answer. The inspection is a group at the top of the **Agent** tab, and rvu notifies once when it ends. Pick the steps and the check in **Settings > Inspection**. Inspect needs only one agent in **Settings > Agents**. rvu checks nothing the agents say, so it shows both sides. [Inspection reference](docs/SPEC.md#inspection)

## Activity

**Activity** (`g h`) shows what happened on your PRs by day, newest first: comments with their text, reviews, review requests, pushes, and PRs opened, merged, or closed. Activity on one PR or stack with nothing else in between reads as one entry. The page opens on today and the last day before it with activity. A button below the last day, such as **Show Thursday**, adds the day before it, up to two weeks back.

Filter by repo, by your role on the PR with `f a`, `f m`, and `f r`, by person with **People**, and by kind with **What**. Click a line to open its thread in PR view at that message, or press `j`, `k`, and `Enter` to open an entry's PR or stack. Merged and closed PRs open on GitHub.

A blue **You were here** line marks where you last read the page. It moves to now when you leave the page or switch to another app, never while you're reading.

To see how one PR or stack got where it is, hover its entry and choose **Show only this PR** or **Show only this stack**. The page then goes back to the day it was opened. Press `Esc` or go back to see everything again.

## Files

The **Files** tab shows a tree of changed files and their diffs. If you have a local checkout and the PR branch differs from GitHub, you can switch views.

- **Remote** shows the PR diff on GitHub. It works without a local checkout.
- **Local** shows the diff for the committed changes on your local PR branch, including commits you haven't pushed.
- **Difference** shows how your local version of each file differs from GitHub's.

Press `v` to mark a file seen and `n` to go to the next unseen file. Press `→` or `l` to move into the diff and scroll it with the arrow keys, and `←` or `h` to go back to the list. The seen marker for GitHub's version of the file syncs with GitHub's **Viewed** checkbox. A local version GitHub doesn't have is marked on your Mac. rvu highlights files that changed since you viewed them and folds generated files such as lockfiles by default.

Use **+** on a line number, drag across a range, or choose **Comment on file** to start a comment. You can reply to and resolve existing threads from the diff. Filter by file path, or use the **Comments** menu to filter by commenter or show only files with comments. The view menu hides seen files or resolved threads. **Settings > Code** controls diff layout, syntax themes, and whether threads appear inline or beside the diff.

The **Local** view shows threads only where the file content matches GitHub's. To compare versions, rvu may fetch the PR's latest commit into the local repo. The fetch leaves branches, tags, and working files in place.

## Worktrees

Set a local checkout and rvu lists all worktrees for the repo. It shows which PR or branch is checked out, how many files have uncommitted changes, and whether there are commits ahead of or behind GitHub. The PR header shows the matching checkout, or a **Check out** button when there's none. It uses your main checkout, and its menu offers a new worktree next to it. rvu switches a checkout's branch only when you pick a checkout or run an action of yours that does.

**Worktrees** marks a worktree with a branch **Free to reuse** when its PR is closed or merged and its working tree is clean. The branch must be at the PR's head commit or have had no commits since the PR closed. The main checkout stays **In use**.

Open a worktree in your editor, reveal it in Finder, or copy its path. **Settings > Code** supports VS Code, Cursor, Windsurf, Zed, VSCodium, and custom editor commands. Custom commands receive `RVU_FOLDER`, `RVU_FILE`, and `RVU_LINE`.

## PR actions

An action is a prompt for an AI agent or a shell command. Define it in **Settings > Actions** and run it from **Run** in the PR header or from the command bar. **Behavior**, **Problems** and **Check** are there to start with, for Inspect (see [Inspect](#inspect)). An action runs in the folder the PR is checked out in. When there are several, rvu asks which one. When there's none, it asks how to check the PR out and starts the action after that. Turn on **Checks out the PR** for an action that does this itself. Prompts in the background don't need the PR checked out.

Prompts go to an agent you set up in **Settings > Agents** (see [Agents](#agents)), in a terminal in rvu or in the background. In the **Run** menu you can add a note and pick which comments and reported items the agent gets. rvu shows when an agent needs you, and can continue its session after it ended.

Commands use your login shell's environment and receive the PR through environment variables.

| Variable | Value |
| --- | --- |
| `RVU_REPO` | Repository as `owner/name` |
| `RVU_PR_NUMBER` | PR number |
| `RVU_PR_URL` | GitHub PR URL |
| `RVU_BRANCH` | Head branch |
| `RVU_BASE_BRANCH` | Base branch |
| `RVU_HEAD_SHA` | Head commit |
| `RVU_NOTE` | Note from the **Run** menu |
| `RVU_ITEMS` | Comments and items ticked in the **Run** menu |

For example, an action can list the PR's commits.

```sh
git log --oneline "origin/$RVU_BASE_BRANCH..HEAD"
```

A command in the background shows its output in a read-only terminal. One in a terminal lets you type. Press `Cmd+J` for the current PR's runs or open **Actions** for runs across repos. Runs continue when you close the window, and rvu asks before quitting with active runs. [PR action reference](docs/SPEC.md#pr-actions)

## Agents

Agents report on a PR's **Agent** tab (`t a`), which only you see. A report has items, such as a problem with the code that shows it. Answer an item with **Agree** (`a`), **Done** (`d`), or **Dismiss** (`x`), and add a note. Items you agreed with start ticked in the **Run** menu, for an action that fixes them. Items about specific lines also show in the diff on the **Files** tab, where you can answer them too. **Comment on the PR** turns an item into a draft comment or reply, which you send yourself.

Use **Ask agent** on a thread or on lines in a diff to ask about them, or write below an item to ask about it. The answers stay in rvu until you put one into a reply or comment.

An agent is a set of shell commands in **Settings > Agents**, with examples for Claude Code and Codex. Only the command that starts it in the background is required.

| Command | What it's for |
| --- | --- |
| Start, in the background | Questions and prompts in the background |
| Follow up | The next message to the same session |
| Fork | Questions about a reported item, in a copy of the session that made its report |
| Start, in a terminal | Prompts in a terminal |
| Continue, in a terminal | Going on with a session in rvu or in your own terminal |

For questions and prompts in the background, agents read the PR in the folder it's checked out in, or in rvu's copy of the PR, a worktree of its own, when it isn't checked out. rvu asks which one to use when there are several folders, or when the folder misses commits that were pushed. [Agent tab reference](docs/SPEC.md#agent-tab)

## Menu bar and notifications

Click the menu bar icon to read your inbox from any app. Click a thread to open it in rvu, `Cmd`-click to open it in the browser, or right-click to mark it read, unread, or done in the panel.

Desktop notifications cover new threads that need you, review requests, approved PRs that need action, actions that finished or need you, and answers from agents. Change which notifications you receive and whether the Dock shows the inbox count in **Settings > Notifications**. Use **Settings > General** to hide the menu bar icon or start rvu in the background at login.

## Data storage

rvu is a single-user app. It calls GitHub directly using your `gh` login. The token stays in memory in the Rust backend. Cached GitHub data, drafts, agents' reports, read markers, and settings are stored in `~/Library/Application Support/dev.pabueco.rvu/rvu.db`. You can read cached conversations offline. Removing a repo clears its cached data.

## Development

Install the Xcode Command Line Tools and sign in with `gh`. Use [mise](https://mise.jdx.dev) to install the versions of Rust, Node.js, and pnpm pinned in `mise.toml`, or install them yourself.

```sh
mise install
pnpm install
pnpm dev
```

`pnpm build` builds the app at `src-tauri/target/release/bundle/macos/rvu.app`.

| Command | What it runs |
| --- | --- |
| `pnpm check` | Formatting, linting, type checks, and unit tests |
| `pnpm format:check` | Prettier and rustfmt |
| `pnpm lint` | ESLint |
| `pnpm lint:rust` | Clippy |
| `pnpm typecheck` | TypeScript type checks |
| `pnpm test` | TypeScript unit tests |
| `pnpm test:rust` | Rust tests |
| `pnpm test:e2e` | End-to-end tests against GitHub |

CI runs `pnpm check` on Linux for pull requests and pushes to `main`. The desktop app runs on macOS.

The UI uses Nuxt and Vue in `app/`. The TypeScript logic lives in `core/`, integrations in `adapters/`, and the Tauri backend in `src-tauri/`.

## Documentation

- [App behavior](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Testing](docs/TESTING.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
