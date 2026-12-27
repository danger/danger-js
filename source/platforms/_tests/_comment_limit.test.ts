import {
  formatCommentLimitMessage,
  GITHUB_COMMENT_CHARACTER_LIMIT,
  GITLAB_COMMENT_CHARACTER_LIMIT,
  normalizeCommentErrorDetails,
} from "../commentLimit"

describe("normalizeCommentErrorDetails", () => {
  it("returns empty string for null, undefined, empty string, and empty containers", () => {
    expect(normalizeCommentErrorDetails(null)).toBe("")
    expect(normalizeCommentErrorDetails(undefined)).toBe("")
    expect(normalizeCommentErrorDetails("")).toBe("")
    expect(normalizeCommentErrorDetails("   ")).toBe("")
    expect(normalizeCommentErrorDetails({})).toBe("")
    expect(normalizeCommentErrorDetails([])).toBe("")
  })

  it("preserves non-empty strings and serializes structured objects", () => {
    expect(normalizeCommentErrorDetails("  too long  ")).toBe("too long")
    expect(normalizeCommentErrorDetails({ note: ["too long"] })).toBe('{"note":["too long"]}')
  })
})

describe("formatCommentLimitMessage", () => {
  it("triggers above defaultLimit on limit statuses and not at exact defaultLimit", () => {
    expect(
      formatCommentLimitMessage({
        platform: "GitHub",
        commentLength: GITHUB_COMMENT_CHARACTER_LIMIT,
        defaultLimit: GITHUB_COMMENT_CHARACTER_LIMIT,
        status: 422,
        details: "Validation Failed",
      })
    ).toBeNull()

    expect(
      formatCommentLimitMessage({
        platform: "GitHub",
        commentLength: GITHUB_COMMENT_CHARACTER_LIMIT + 1,
        defaultLimit: GITHUB_COMMENT_CHARACTER_LIMIT,
        status: 422,
        details: "Validation Failed",
      })
    ).toMatch(/65537 characters.*65536 characters/)
  })

  it("does not misreport HTTP 413 for short comments as exceeding the default limit", () => {
    const message = formatCommentLimitMessage({
      platform: "GitLab",
      commentLength: 500,
      defaultLimit: GITLAB_COMMENT_CHARACTER_LIMIT,
      status: 413,
      details: "Payload Too Large",
    })

    expect(message).toMatch(/500 characters.*HTTP 413/)
    expect(message).not.toMatch(/maximum is 1000000/)
  })

  it("extracts custom self-hosted limits from error text even without HTTP status", () => {
    const message = formatCommentLimitMessage({
      platform: "GitLab",
      commentLength: 300_000,
      defaultLimit: GITLAB_COMMENT_CHARACTER_LIMIT,
      details: "Note is too long (maximum is 250000 characters)",
    })

    expect(message).toMatch(/300000 characters.*250000 characters/)
  })

  it("ignores unrelated 400, 401, and 403 responses", () => {
    for (const status of [400, 401, 403]) {
      expect(
        formatCommentLimitMessage({
          platform: "GitLab",
          commentLength: 100,
          defaultLimit: GITLAB_COMMENT_CHARACTER_LIMIT,
          status,
          details: "Forbidden",
        })
      ).toBeNull()
    }
    expect(
      formatCommentLimitMessage({
        platform: "GitLab",
        commentLength: GITLAB_COMMENT_CHARACTER_LIMIT + 10,
        defaultLimit: GITLAB_COMMENT_CHARACTER_LIMIT,
        status: 401,
        details: "Unauthorized",
      })
    ).toBeNull()
  })
})
