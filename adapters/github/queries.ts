// Page sizes keep a batch of 25 PRs affordable. Busier PRs are completed with
// follow-up queries, see `completePull` in adapter.ts.
const ACTOR = 'author { login __typename }'

// Without `first`, `reactors` adds nothing to a query's cost. `first: 0` multiplies it.
const REACTIONS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }'
const MESSAGE = `viewerCanUpdate viewerCanReact lastEditedAt ${REACTIONS}`

const THREAD_COMMENT = `id ${ACTOR} createdAt body bodyHTML diffHunk url state isMinimized viewerCanDelete
  pullRequestReview { id } originalCommit { oid } ${MESSAGE}`
const THREAD = `id isResolved isOutdated path line startLine originalLine originalStartLine
  diffSide startDiffSide subjectType
  viewerCanReply viewerCanResolve viewerCanUnresolve
  comments(first: 50) { pageInfo { hasNextPage endCursor } nodes { ${THREAD_COMMENT} } }`
const ISSUE_COMMENT = `id ${ACTOR} createdAt body bodyHTML url isMinimized viewerCanDelete ${MESSAGE}`
const REVIEW = `id state ${ACTOR} submittedAt createdAt body bodyHTML url isMinimized comments { totalCount } commit { oid } ${MESSAGE}`

/** A PR without its conversation, which is all a PullRequest needs. */
const PULL_SUMMARY = `
  id number title url isDraft isCrossRepository state merged closedAt createdAt updatedAt
  additions deletions changedFiles baseRefName baseRefOid headRefName headRefOid
  ${ACTOR}
  repository { nameWithOwner }
  assignees(first: 20) { nodes { login } }
  labels(first: 20) { nodes { id name color } }
  reviewRequests(first: 30) { nodes { requestedReviewer {
    __typename ... on User { login } ... on Team { combinedSlug }
  } } }
`

const PULL_FIELDS = `
  ${PULL_SUMMARY}
  body bodyHTML locked ${MESSAGE}
  mergedBy { login __typename }
  closedEvents: timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) { nodes {
    ... on ClosedEvent { actor { login __typename } }
  } }
  reviewThreads(first: 50) { pageInfo { hasNextPage endCursor } nodes { ${THREAD} } }
  comments(first: 50) { pageInfo { hasNextPage endCursor } nodes { ${ISSUE_COMMENT} } }
  reviews(first: 50) { pageInfo { hasNextPage endCursor } nodes { ${REVIEW} } }
  timelineItems(last: 100, itemTypes: [PULL_REQUEST_COMMIT, HEAD_REF_FORCE_PUSHED_EVENT]) { nodes {
    __typename
    ... on PullRequestCommit { commit { oid committedDate } }
    ... on HeadRefForcePushedEvent { createdAt actor { login __typename } beforeCommit { oid } afterCommit { oid } }
  } }
  reviewRequestEvents: timelineItems(last: 30, itemTypes: [REVIEW_REQUESTED_EVENT]) { nodes {
    ... on ReviewRequestedEvent { createdAt actor { login } requestedReviewer {
      __typename ... on User { login } ... on Team { combinedSlug }
    } }
  } }
  baseRefEvents: timelineItems(last: 50, itemTypes: [BASE_REF_FORCE_PUSHED_EVENT, BASE_REF_CHANGED_EVENT]) { nodes {
    __typename
    ... on BaseRefForcePushedEvent { createdAt beforeCommit { oid } afterCommit { oid } }
    ... on BaseRefChangedEvent { createdAt previousRefName currentRefName }
  } }
`

export const PULLS_BY_ID = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest { ${PULL_FIELDS} } }
}`

export const PULL_BY_NUMBER = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${PULL_FIELDS} } }
}`

export const COMMIT = `query($owner: String!, $name: String!, $sha: String!) {
  repository(owner: $owner, name: $name) { object(expression: $sha) { ... on Commit {
    oid messageHeadline messageBody committedDate additions deletions changedFilesIfAvailable
    author { name user { login } }
  } } }
}`

/**
 * Each branch's closed and merged PRs, newest first, under the alias `b<index>`, without
 * their conversations. Branch names are variables, never put into the query's text.
 */
export function pullsByBranchQuery(branchCount: number): string {
  const indexes = Array.from({ length: branchCount }, (_, i) => i)
  const variables = indexes.map(i => `$b${i}: String!`).join(', ')
  const fields = indexes.map(
    i =>
      `b${i}: pullRequests(headRefName: $b${i}, first: 5, states: [CLOSED, MERGED], orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${PULL_SUMMARY} } }`,
  )
  return `query($owner: String!, $name: String!, ${variables}) {
  repository(owner: $owner, name: $name) {
    ${fields.join('\n    ')}
  }
}`
}

export const SEARCH_PULL_NUMBERS = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { number } }
  }
}`

export const SEARCH_PULL_REPOS = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes { ... on PullRequest { number repository { nameWithOwner } } }
  }
}`

export const MORE_THREADS = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest {
    reviewThreads(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${THREAD} } }
  } }
}`

export const MORE_THREAD_COMMENTS = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequestReviewThread {
    comments(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${THREAD_COMMENT} } }
  } }
}`

export const MORE_COMMENTS = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest {
    comments(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${ISSUE_COMMENT} } }
  } }
}`

export const MORE_REVIEWS = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest {
    reviews(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${REVIEW} } }
  } }
}`

export const THREAD_STATES_BY_ID = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest {
    id
    reviewThreads(first: 100) { nodes { id isResolved isOutdated } }
  } }
}`

const CHECK_CONTEXTS = `
  pageInfo { hasNextPage endCursor }
  nodes {
    __typename
    ... on CheckRun {
      id name status conclusion startedAt url
      checkSuite { app { slug } workflowRun { workflow { name } } }
    }
    ... on StatusContext { context state targetUrl }
  }
`

export const PULL_SIGNALS = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest {
    reviewDecision mergeable
    statusCheckRollup { contexts(first: 100, after: $after) { ${CHECK_CONTEXTS} } }
  } }
}`

export const PULLS_SIGNALS = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest {
    id reviewDecision mergeable
    statusCheckRollup { contexts(first: 100) { ${CHECK_CONTEXTS} } }
  } }
}`

/** Fetched when asked for, since `first` on every check would be too costly in a sync. */
export const CHECK_DETAILS = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on CheckRun {
    id
    steps(first: 50) { nodes { name conclusion } }
    annotations(first: 20) { nodes { path message annotationLevel location { start { line } } } }
  } }
}`

export const REPLY_TO_THREAD = `mutation($id: ID!, $body: String!, $reviewId: ID) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body, pullRequestReviewId: $reviewId }) { comment { id } }
}`

export const ADD_REVIEW_THREAD = `mutation($input: AddPullRequestReviewThreadInput!) {
  addPullRequestReviewThread(input: $input) { thread { id } }
}`

/** Without an event, the review stays pending. */
export const START_PENDING_REVIEW = `mutation($id: ID!) {
  addPullRequestReview(input: { pullRequestId: $id }) { pullRequestReview { id } }
}`

export const DELETE_PENDING_REVIEW = `mutation($id: ID!) {
  deletePullRequestReview(input: { pullRequestReviewId: $id }) { clientMutationId }
}`

export const ADD_COMMENT = `mutation($id: ID!, $body: String!) {
  addComment(input: { subjectId: $id, body: $body }) { clientMutationId }
}`

export const SUBMIT_REVIEW = `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
  addPullRequestReview(input: { pullRequestId: $id, event: $event, body: $body }) { clientMutationId }
}`

export const SUBMIT_PENDING_REVIEW = `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
  submitPullRequestReview(input: { pullRequestReviewId: $id, event: $event, body: $body }) { clientMutationId }
}`

export const RESOLVE_THREAD = `mutation($id: ID!) {
  resolveReviewThread(input: { threadId: $id }) { thread { isResolved } }
}`

export const UNRESOLVE_THREAD = `mutation($id: ID!) {
  unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } }
}`

/** Fetched when asked for, since `first` would be too costly on every message in a sync. */
export const REACTORS = `query($id: ID!) {
  node(id: $id) { ... on Reactable { reactionGroups {
    content
    reactors(first: 10) { nodes { ... on Actor { login } } }
  } } }
}`

export const ADD_REACTION = `mutation($id: ID!, $content: ReactionContent!) {
  addReaction(input: { subjectId: $id, content: $content }) { ${REACTIONS} }
}`

export const REMOVE_REACTION = `mutation($id: ID!, $content: ReactionContent!) {
  removeReaction(input: { subjectId: $id, content: $content }) { ${REACTIONS} }
}`

export const UPDATE_PULL = `mutation($id: ID!, $body: String!) {
  updatePullRequest(input: { pullRequestId: $id, body: $body }) { clientMutationId }
}`

export const UPDATE_PULL_TITLE = `mutation($id: ID!, $title: String!) {
  updatePullRequest(input: { pullRequestId: $id, title: $title }) { clientMutationId }
}`

export const UPDATE_ISSUE_COMMENT = `mutation($id: ID!, $body: String!) {
  updateIssueComment(input: { id: $id, body: $body }) { clientMutationId }
}`

export const UPDATE_REVIEW_COMMENT = `mutation($id: ID!, $body: String!) {
  updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) { clientMutationId }
}`

export const UPDATE_REVIEW = `mutation($id: ID!, $body: String!) {
  updatePullRequestReview(input: { pullRequestReviewId: $id, body: $body }) { clientMutationId }
}`

export const CLOSE_PULL = `mutation($id: ID!) {
  closePullRequest(input: { pullRequestId: $id }) { clientMutationId }
}`

export const REOPEN_PULL = `mutation($id: ID!) {
  reopenPullRequest(input: { pullRequestId: $id }) { clientMutationId }
}`

export const MARK_PULL_READY = `mutation($id: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId }
}`

export const CONVERT_PULL_TO_DRAFT = `mutation($id: ID!) {
  convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId }
}`

export const DELETE_ISSUE_COMMENT = `mutation($id: ID!) {
  deleteIssueComment(input: { id: $id }) { clientMutationId }
}`

export const DELETE_REVIEW_COMMENT = `mutation($id: ID!) {
  deletePullRequestReviewComment(input: { id: $id }) { clientMutationId }
}`

export const MENTIONABLE_USERS = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    mentionableUsers(first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { login name }
    }
  }
}`

export const REPO_LABELS = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    labels(first: 100, after: $after, orderBy: { field: NAME, direction: ASC }) {
      pageInfo { hasNextPage endCursor }
      nodes { id name color description }
    }
  }
}`

export const ADD_LABELS = `mutation($id: ID!, $labelIds: [ID!]!) {
  addLabelsToLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId }
}`

export const REMOVE_LABELS = `mutation($id: ID!, $labelIds: [ID!]!) {
  removeLabelsFromLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId }
}`

/** Only the viewer's Viewed checkbox per file. The files themselves come from REST, which has their patches. */
export const VIEWED_FILES = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest {
    files(first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { path viewerViewedState }
    }
  } }
}`

export const MARK_FILE_VIEWED = `mutation($id: ID!, $path: String!) {
  markFileAsViewed(input: { pullRequestId: $id, path: $path }) { clientMutationId }
}`

export const UNMARK_FILE_VIEWED = `mutation($id: ID!, $path: String!) {
  unmarkFileAsViewed(input: { pullRequestId: $id, path: $path }) { clientMutationId }
}`
