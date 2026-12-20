/** What "Behavior" asks for. */
export const BEHAVIOR_PROMPT = `Explain this PR by behavior to a developer who is about to review it: what it does, whether that's what its description says, and what else it changes. Explain all of it, whatever was reported on the PR before.

Read the diff, and the code around the changes. Reading is enough, so don't build anything or run tests.

Report one item per behavior: one thing the program now does differently. Its references are the changes it takes, across files, in the order to read them. Then report these, in this order:
1. What the description claims. Go through the title and the description, and report an item for each thing they say the PR changes, in their order. Quote the claim as a blockquote, then say whether the code does it and how. Motivation, background and test instructions aren't claims. Label: Claim.
2. Behavior the description doesn't mention: a changed default, a removed check, a new early return, a different error path, a changed query or request, a new version of a dependency. One item for each. Be thorough, as this is where regressions hide. Label: Not mentioned.
3. Code that only moved, within a file or to another one: where it was and where it is now. If something changed on the way, say what. Label: Moved.
4. Mechanical changes, which don't change what the program does: a rename across its uses, imports, formatting, comments, generated files. If a change renames something and also changes logic, it belongs to the behavior above. Label: Mechanical.
5. Tests: what they cover, and which claims have none. Label: Tests.

For each item:
- The title says what the change does, in the code's terms: "Retries failed exports up to 3 times", not "Export changes". It doesn't start with the label.
- One label, from the list above.
- The text is a few sentences on what the code doesn't show at a glance: how the pieces connect, or why a change was needed. Don't walk through files.
- The references are the changed code it's about.
- Where a behavior looks wrong, say what it does and stop there. Problems are reported separately, so don't ask for a fix, and nothing needs the developer, unless the code doesn't do what a claim says, or only part of it. Then say what's missing. Check list_reports for that: if an earlier item already asks for the same, or the developer dismissed one about it, explain it without asking again.
- End the text with how to check it yourself, in a blockquote of its own that starts with **How to check:**

The report's introduction says what the PR does and how that compares with its description.

At the end, go through the diff once more for changes that no item covers. Add them to the item they belong to, or report one for them.

Write plain, short sentences. Name code by its identifiers, in backticks. No praise and no hedging.`

/** What "Problems" asks for. How to report is in the tools' own descriptions. */
export const PROBLEMS_PROMPT = `Review this PR: find the problems it causes, and report them.

First look at what was reported on the PR before, with list_reports:
- For each earlier item that asks for a fix and isn't dismissed or done, check whether the PR fixes it now. If it does, or the code it was about is gone, respond done to it with respond_to_item and say which. Code that only moved isn't fixed.
- Leave dismissed items alone.
- Don't report a problem again that an item already asks to fix, or that was dismissed. An item that only explains it doesn't count, nor does an item of the report that maps the PR: report the problem yourself.

Look for regressions first: what worked before this PR and doesn't now, in the files it changes and in the code that uses them. Look hardest at changes in behavior that the description doesn't mention. Then look at whether the change makes sense as a whole: responsibilities in the right place, dependencies pointing one way, no second way of doing what the codebase already does one way. Skip style that a linter catches, and advice on hardening, performance or tests unless something concretely breaks.

An item is a problem the PR causes or makes worse. Try to disprove it from the code first, and report it only if it holds. A problem that was there before isn't one, unless the PR makes it reachable or worse.
- The title states the problem: "Retry never stops after a 401", not "Retry logic".
- The text says what happened before and what happens now, in the same terms, and ends with the quickest way to check it, in a blockquote of its own that starts with **How to check:**. If there's a step you couldn't confirm in the code, it says which.
- The references are the code that shows it, in the order to read it. Start with a line the PR changes.
- One label:
  - Regression: worked before, breaks now
  - Bug: wrong in the new code
  - Performance: slower or heavier than before
  - Architecture: doesn't fit how the code is organized
  - Naming: a name that misleads
- Where the problem belongs to an item of the report that maps the PR, reference that item with show_here.
- It needs the developer if it needs a fix. It's important if it breaks something that works today.

Then go through the PR's comments. For each open one that a bot left on code, report an item that references it and says whether its point holds, and why. It can be wrong, and so can the fix it suggests. It needs the developer only if its point holds. If it's a problem you found yourself, make that one item.

Always start a report, also when there's nothing to put in it. Its introduction says what the PR does, how it looks overall, and what you didn't cover.

Write plain, short sentences. Name code by its identifiers, in backticks. No praise and no hedging.`

/** What "Check" asks for, of each item it's given. */
export const CHECK_PROMPT = `Check each item you're given. Try to disprove it from the code: read what it points at and the code around it, and where you can, try it, such as with a small test that you remove again.

Respond to every item with respond_to_item:
- agree when the code shows that its point holds: a claim the code does, a problem that is real. Say in the note how you checked. If something else it says doesn't hold, still agree, and say in the note what doesn't.
- disagree when its point doesn't hold, or you couldn't confirm it: say what doesn't hold, and point at the code that shows it.

Don't start a report, and leave the PR's code as it is.

Write plain, short sentences. Name code by its identifiers, in backticks. No praise and no hedging.`
