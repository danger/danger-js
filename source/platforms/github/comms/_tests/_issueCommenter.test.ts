import { findPositionForInlineComment, GitHubIssueCommenter } from "../issueCommenter"
import { fixturedGitHubDSL } from "../../_tests/fixturedGitHubDSL"
import { GitHubAPI } from "../../GitHubAPI"

it("finds the position of file/line for inline comment with one chunk", async () => {
  const dsl = await fixturedGitHubDSL()
  const position = await findPositionForInlineComment(dsl.git, 9, "tsconfig.json")
  expect(position).toBe(6)
})

it("finds the position of file/line for inline comment with two chunks", async () => {
  const dsl = await fixturedGitHubDSL()
  const position = await findPositionForInlineComment(dsl.git, 28, "lib/containers/gene.js")
  expect(position).toBe(19)
})

it("forwards commitHash to api.updateStatus", async () => {
  const api = { updateStatus: jest.fn().mockResolvedValue(true) } as unknown as GitHubAPI
  const commenter = GitHubIssueCommenter(api)
  const commitHash = "41ee21fb710533f380322143e0b83eace85215ac"

  await expect(commenter.updateStatus(false, "message", "https://url.com", "Danger", commitHash)).resolves.toBe(true)
  expect(api.updateStatus).toHaveBeenCalledWith(false, "message", "https://url.com", "Danger", commitHash)
})

it.each([
  [{ message: "Resource not accessible by personal access token" }, "Resource not accessible by personal access token"],
  [
    {
      message: "Validation Failed",
      errors: [
        { resource: "IssueComment", code: "unprocessable", message: "Body is too long (maximum is 65536 characters)" },
      ],
    },
    "Validation Failed: Body is too long (maximum is 65536 characters)",
  ],
  [{ message: "Validation Failed", errors: [{ code: "missing_field" }] }, "Validation Failed"],
  [{}, "the response had no comment URL"],
  [{ html_url: "https://url.com" }, undefined],
])("reports why GitHub did not accept a comment %j", async (response, expected) => {
  const api = {
    getDangerCommentIDs: jest.fn().mockResolvedValue([]),
    postPRComment: jest.fn().mockResolvedValue(response),
  } as unknown as GitHubAPI
  const commenter = GitHubIssueCommenter(api)

  await commenter.updateOrCreateComment("Danger", "message")
  expect(commenter.getCommentError()).toEqual(expected)
})
