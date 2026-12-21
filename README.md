# <img src="src-tauri/icons/128x128@2x.png" width="48" align="absmiddle" alt=""> rvu

rvu is a macOS app for reviewing GitHub pull requests.

![The inbox, with a reply being written on a code comment](docs/images/inbox.png)

## Install

Install the GitHub CLI and sign in.

```sh
brew install gh
gh auth login
```

Download the `.dmg` from the [latest release](https://github.com/pabueco/rvu/releases/latest). Open it and drag **rvu** into **Applications**. The download is for Apple Silicon. On Intel Macs, [build from source](#development).

rvu isn't notarized. If macOS blocks it the first time you open it, choose **Open Anyway** in **System Settings > Privacy & Security**, or run this in Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/rvu.app
```

You only need to do this once.

## Features

### [Inbox](docs/GUIDE.md#inbox-and-thread-states)

- **Inbox.** See threads you need to reply to and PRs you need to review, across all your repos.
  - Hover over a thread's badge to see why it's in your inbox.
  - Press `d` to mark a thread done. It shows up again when someone replies.
  - Open **Waiting** to see which threads need a reply from someone else.
  - Your approved PRs show up when they're ready to merge, or when you need to deal with checks or conflicts.
- **Threads.** When you open a thread, rvu takes you to the first unread message.
  - See when someone pushed between comments, and whether they changed the lines you're discussing.
  - Hover over a GitHub link to see the PR, comment, or code it points to.
  - Click an image to zoom in.
  - Watch videos in the thread.

### [Replying and reviewing](docs/GUIDE.md#replying-and-reviewing)

- **Markdown editor.** Preview your reply as you type.
  - Type `@` to mention someone.
  - In a code thread, choose **Suggest change** and edit the lines under review.
  - If you have write access to the repo, paste images and videos into your reply.
  - rvu saves your drafts as you type, and keeps them after a restart.
  - On your own PR, choose **Send after push** to queue a reply. By default, rvu asks before sending it.
- **Reviews.** Submit your line comments together in one review. Choose **Comment**, **Approve**, or **Request changes**.
  - GitHub saves your pending review, so you can switch between rvu and the browser while you write it.

### [Pull requests](docs/GUIDE.md#managing-pull-requests)

- **PR status.** See who reviewed the PR, which checks failed, and whether there are conflicts.
  - Hover over the checks to see which GitHub Actions steps failed, when GitHub provides them.
  - Edit the title, description, and labels.
  - On your own PR, add or remove reviewers.
  - Switch your PR between **Draft** and **Open**.
  - Choose someone under **Reviewed** to ask them to review again.
  - rvu shows links to Linear issues above the conversation.
  - Choose **Add to PR links…** on a bot's comment. Pick which links to show there whenever the bot posts a similar comment.
- **[Changes since your last visit.](docs/GUIDE.md#what-changed-since)** See new comments and code changes. You can also choose a review or a push as the starting point.
  - If someone rebases or restacks a PR without changing its code, rvu shows no new code.

### [Files and diffs](docs/GUIDE.md#files)

- **Comments in diffs.** Read and reply to comments next to the code.
  - Comment on one line, several lines, or a whole file.
  - Compare the PR on GitHub with your local branch, including commits you haven't pushed.
  - Press `v` to mark a file seen. If the file matches GitHub's version, rvu also checks **Viewed** there.
  - rvu highlights files that changed since you marked them seen.
  - rvu folds lockfiles and other generated files.
  - Expand hidden lines without moving the code below them.
- **[Search.](docs/GUIDE.md#search)** Search files, comments, and items in agent reports across a PR or a whole stack.

![A stack's combined diff, with a comment next to the code](docs/images/files.png)

### [Stacks and the Overview](docs/GUIDE.md#stacks-and-the-overview)

- **Stacked PRs.** rvu groups PRs that build on each other. It finds stacks you made by hand or with Graphite.
  - Open a stack to see all its PRs and threads, and one diff for the whole stack.
  - See which PRs you can merge and who needs to act on the others.
  - Select several PRs in the same repo to request reviews or change labels on all of them.
  - Name a stack yourself, or let rvu name it from the PR titles. rvu does this on your Mac, with [apfel](https://apfel.franzai.com) and Apple Intelligence.
- **Overview.** See all the open stacks and PRs you're involved in, grouped into **Your move**, **Ready to merge**, **Waiting on others**, and **Drafts**.
  - See review progress, check results, and merge conflicts in the **Review**, **Checks**, and **Merge** bars.
  - Sort by **Longest waiting** or **Newest activity**.

![The Overview, with stacks and PRs grouped by status](docs/images/overview.png)

### [Agents](docs/GUIDE.md#agents)

- **Agent reports.** Ask Claude Code, Codex, or another CLI agent to review a PR, and read its report on the **Agent** tab.
  - Choose **Agree**, **Done**, or **Dismiss** for each item.
  - In the diff, see agent items next to the lines they refer to.
  - Choose **Comment on the PR** to draft a comment from an item. Review the draft before you send it.
  - Choose **Ask agent** on a thread or a few lines of code. To use the answer, choose **Use in a reply** or **Use in a comment**.
- **[Inspect.](docs/GUIDE.md#inspect)** An agent describes what the PR does and looks for problems. rvu starts a new agent session for each report to check every item against the code.
  - If the agents disagree, you can read both explanations.

![The Agent tab, with an agent's report and its items](docs/images/agent.png)

### [Actions and terminals](docs/GUIDE.md#pr-actions)

- **PR actions.** Save an agent prompt or a shell command and run it on a PR.
  - rvu runs commands and terminal prompts in the PR's checkout. If the PR isn't checked out, rvu asks how to check it out first.
  - In the **Run** menu, choose which comments and agent items to include in the prompt.
  - rvu keeps running your actions after you close the window.
- **Terminal.** Press `o s` to open a shell in the PR's checkout.
  - `Cmd`-click a link or file path in a terminal to open it.

### [Documents](docs/GUIDE.md#documents)

- **Comments on Markdown files.** Select text in a plan, spec, or other Markdown file on your Mac to comment on it.
  - Choose **Copy for agent** to copy your unsent comments. Paste them into your agent.
  - When the agent revises the file, rvu highlights what changed since you copied your comments.

![A plan in Documents, with comments beside the text and changes highlighted](docs/images/documents.png)

### [Activity](docs/GUIDE.md#activity)

- **PR activity.** See comments, reviews, pushes, and merges on the PRs you're involved in, grouped by day.
  - Read comments without opening the PR.
  - Look for **You were here** to see where you left off.
  - Filter by repo, person, or type of activity.
  - Choose **Show only this PR** to see its activity since it was opened.

### [Worktrees](docs/GUIDE.md#worktrees)

- **Worktrees.** See which PR or branch is checked out in each worktree of your repos.
  - See how many files have uncommitted changes.
  - See how many commits your local branch is ahead of or behind the PR on GitHub.
  - Check a PR out in your main checkout or in a new worktree.
  - Once a PR is merged or closed, rvu marks its worktree **Free to reuse** if it's clean and you haven't committed anything since then. Your main checkout stays **In use**.
  - Open a worktree in VS Code, Cursor, or Zed. You can also set a command for another editor.

### [Keyboard and menu bar](docs/GUIDE.md#keyboard)

- **Keyboard shortcuts.** Press `?` to see them all.
  - Two-key shortcuts start with a letter for the action. Press `g i` to open **Inbox** or `c l` to copy the PR link.
  - Press `Cmd+K` to find PRs, people, and commands, or paste a PR link to open it.
  - Press `Cmd+F` to search the window, including code in diffs.
- **[Menu bar and notifications.](docs/GUIDE.md#menu-bar-and-notifications)** Preview threads and mark them done from the menu bar.
  - Get notifications for new **Needs you** threads, review requests, finished actions, and agent answers.

## Getting started

1. On first launch, pick your repos and their local checkouts. To add a repo later, choose **File > Add Repo…** (`Cmd+N`).
2. Open **Inbox** to see which threads need a reply from you and which PRs need your review.
3. Open **Overview** to see the open PRs and stacks you're involved in.
4. Press `?` for keyboard shortcuts and `Cmd+,` for Settings.
5. If you want an agent to review PRs, set it up in **Settings > Agents**.

## Privacy

rvu connects directly to GitHub with your `gh` login. It keeps your token in memory. It stores cached PRs, drafts, and settings in a database on your Mac. See [Data storage](docs/GUIDE.md#data-storage).

## Development

Install the Xcode Command Line Tools and sign in with `gh`. Use [mise](https://mise.jdx.dev) to install Rust, Node.js, and pnpm. If you install them yourself, use the versions in `mise.toml`.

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
| `pnpm readme:images` | Generates the screenshots in `docs/images/` from Storybook stories |

CI runs `pnpm check` on Linux for pull requests and pushes to `main`. The desktop app runs on macOS.

The Nuxt and Vue UI is in `app/`. The TypeScript logic is in `core/`, the integrations in `adapters/`, and the Tauri backend in `src-tauri/`.

## Documentation

- [Guide](docs/GUIDE.md)
- [App behavior](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Testing](docs/TESTING.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
