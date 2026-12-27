import { FakeCI } from "../../../ci_source/providers/Fake"
import { GitHubAPI } from "../GitHubAPI"
import { requestWithFixturedJSON } from "../../_tests/_github.test"
import { GitHubUser } from "../../../dsl/GitHubDSL"
import { GitHubFile } from "../GitHubAPI"

const fetchJSON = (api: any, params: any): Promise<any> => {
  return Promise.resolve({
    ok: true,
    json: () =>
      Promise.resolve({
        api,
        ...params,
      }),
  })
}

const fetchErrorJSON = (api: any, params: any): Promise<any> => {
  return Promise.resolve({
    ok: false,
    json: () =>
      Promise.resolve({
        api,
        ...params,
      }),
  })
}

const fetch = (api: any, params: any): Promise<any> => {
  return Promise.resolve({
    api,
    ...params,
  })
}

it("fileContents expects to grab PR JSON and pull out a file API call", async () => {
  const api = new GitHubAPI({ repoSlug: "unused/metadata", pullRequestID: "1" }, "token")

  api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")
  api.getFileContents = await requestWithFixturedJSON("static_file.json")

  const info = await api.fileContents("my_path.md")
  expect(info).toEqual(
    "The All-Defector is a purported glitch in the Dilemma Prison that appears to prisoners as themselves. This gogol always defects, hence the name."
  )
})

describe("API testing", () => {
  let api: GitHubAPI

  beforeEach(() => {
    api = new GitHubAPI({ repoSlug: "artsy/emission", pullRequestID: "1" }, "ABCDE")
  })

  it("getUserInfo", async () => {
    api.fetch = fetchJSON
    expect(await api.getUserInfo()).toMatchObject({
      api: "https://api.github.com/user",
      headers: {
        Authorization: "token ABCDE",
        "Content-Type": "application/json",
      },
      method: "GET",
    })
  })

  it("updateCommentWithID", async () => {
    api.fetch = fetch
    api.patch = jest.fn(() => ({ json: jest.fn() })) as any

    await api.updateCommentWithID("123", "Hello!")

    expect(api.patch).toHaveBeenCalledWith("repos/artsy/emission/issues/comments/123", {}, { body: "Hello!" })
  })

  it("getPullRequestDiff", async () => {
    api.fetch = jest.fn().mockReturnValue({
      ok: true,
      headers: new Headers({}),
      json: jest
        .fn()
        .mockImplementation(() =>
          Promise.resolve<GitHubFile[]>(JSON.parse('[{"filename": "file.txt", "status": "added", "patch": "+ hello"}]'))
        ),
    })

    let diff = await api.getPullRequestDiff()

    let expected = `
diff --git a/file.txt b/file.txt
new file mode 0
--- a/file.txt
+++ b/file.txt
+ hello
`

    expect(diff).toEqual(expected)

    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/pulls/1/files?page=1&per_page=100",
      {
        body: null,
        headers: {
          Accept: "application/vnd.github.v3.diff",
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
  })

  it("getReviews follows every page returned by GitHub", async () => {
    const firstPage = Array.from({ length: 30 }, (_, index) => ({ id: index + 1 }))
    const secondPage = [{ id: 31 }]
    api.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({
          link: '<https://api.github.com/repos/artsy/emission/pulls/1/reviews?page=2>; rel="next"',
        }),
        json: jest.fn().mockResolvedValue(firstPage),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers(),
        json: jest.fn().mockResolvedValue(secondPage),
      })

    const reviews = await api.getReviews()

    expect(reviews).toHaveLength(31)
    expect(api.fetch).toHaveBeenNthCalledWith(
      1,
      "https://api.github.com/repos/artsy/emission/pulls/1/reviews",
      {
        body: null,
        headers: {
          Accept: "application/vnd.github.v3+json",
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
    expect(api.fetch).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/artsy/emission/pulls/1/reviews?page=2",
      {
        body: null,
        headers: {
          Accept: "application/vnd.github.v3+json",
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
  })

  it("getReviews makes one request when GitHub has no next page", async () => {
    const firstPage = [{ id: 1 }]
    api.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: jest.fn().mockResolvedValue(firstPage),
    })

    await expect(api.getReviews()).resolves.toEqual(firstPage)
    expect(api.fetch).toHaveBeenCalledTimes(1)
  })

  it("getDangerCommentIDs ignores comments not marked as generated", async () => {
    api.getAllOfResource = await requestWithFixturedJSON("github_inline_comments_with_danger.json")
    api.getUserID = () => new Promise<number>((r) => r(20229914))

    const commentIDs = await api.getDangerCommentIDs("default")

    expect(commentIDs.length).toEqual(0)
  })

  it("getPullRequestInlineComment gets only comments for given dangerID", async () => {
    api.getAllOfResource = await requestWithFixturedJSON("github_inline_comments_with_danger.json")

    const comments = await api.getPullRequestInlineComments("default")

    expect(comments.length).toEqual(1)
    expect(comments[0].ownedByDanger).toBeTruthy()
  })

  it("getPullRequestInlineComment doesn't get comments as the dangerID is different", async () => {
    api.getAllOfResource = await requestWithFixturedJSON("github_inline_comments_with_danger.json")

    const comments = await api.getPullRequestInlineComments("other-danger-id")

    expect(comments.length).toEqual(0)
  })

  it("postInlinePRComment success", async () => {
    api.fetch = fetchJSON
    const expectedJSON = {
      api: "https://api.github.com/repos/artsy/emission/pulls/1/comments",
      headers: {
        Authorization: "token ABCDE",
        "Content-Type": "application/json",
      },
      method: "POST",
      body: '{"body":"","commit_id":"","path":"","position":0}',
    }
    expect.assertions(1)
    await expect(api.postInlinePRComment("", "", "", 0)).resolves.toMatchObject(expectedJSON)
  })

  it("postInlinePRComment error", async () => {
    api.fetch = fetchErrorJSON
    const expectedJSON = {
      api: "https://api.github.com/repos/artsy/emission/pulls/1/comments",
      headers: {
        Authorization: "token ABCDE",
        "Content-Type": "application/json",
      },
      method: "POST",
      body: '{"body":"","commit_id":"","path":"","position":0}',
    }
    expect.assertions(1)
    await expect(api.postInlinePRComment("", "", "", 0)).rejects.toEqual(expectedJSON)
  })

  it("postInlinePRReview success", async () => {
    api.fetch = fetchJSON
    const expectedJSON = {
      api: "https://api.github.com/repos/artsy/emission/pulls/1/reviews",
      headers: {
        Authorization: "token ABCDE",
        "Content-Type": "application/json",
      },
      method: "POST",
      body: '{"body":"","event":"COMMENT","commit_id":"","comments":[{"body":"","path":"","position":0}]}',
    }
    expect.assertions(1)
    await expect(api.postInlinePRReview("", [{ comment: "", path: "", position: 0 }])).resolves.toMatchObject(
      expectedJSON
    )
  })

  it("updateStatus('pending') success", async () => {
    api.fetch = jest.fn().mockReturnValue({ ok: true })
    api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")

    await expect(api.updateStatus("pending", "message")).resolves.toEqual(true)
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/statuses/cfa8fb80d2b65f4c4fa0b54d25352a3a0ff58f75",
      {
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "POST",
        body: '{"state":"pending","context":"Danger","target_url":"http://danger.systems/js","description":"message"}',
      },
      true
    )
  })

  it("updateStatus with commitId success", async () => {
    api.fetch = jest.fn().mockReturnValue({ ok: true })
    api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")

    await expect(api.updateStatus("pending", "message", "", "", "a1234")).resolves.toEqual(true)
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/statuses/a1234",
      {
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "POST",
        body: '{"state":"pending","context":"Danger","target_url":"http://danger.systems/js","description":"message"}',
      },
      true
    )
  })

  it("updateStatus(false) success", async () => {
    api.fetch = jest.fn().mockReturnValue({ ok: true })
    api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")

    await expect(api.updateStatus(false, "message")).resolves.toEqual(true)
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/statuses/cfa8fb80d2b65f4c4fa0b54d25352a3a0ff58f75",
      {
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "POST",
        body: '{"state":"failure","context":"Danger","target_url":"http://danger.systems/js","description":"message"}',
      },
      true
    )
  })

  it("updateStatus(true, 'message', 'http://example.org') success", async () => {
    api.fetch = jest.fn().mockReturnValue({ ok: true })
    api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")

    await expect(api.updateStatus(true, "message", "http://example.org")).resolves.toEqual(true)
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/statuses/cfa8fb80d2b65f4c4fa0b54d25352a3a0ff58f75",
      {
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "POST",
        body: '{"state":"success","context":"Danger","target_url":"http://example.org","description":"message"}',
      },
      true
    )
  })

  it("updateStatus(true) failed", async () => {
    api.fetch = jest.fn().mockReturnValue({ ok: false })
    api.getPullRequestInfo = await requestWithFixturedJSON("github_pr.json")

    await expect(api.updateStatus(true, "message")).resolves.toEqual(false)
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/statuses/cfa8fb80d2b65f4c4fa0b54d25352a3a0ff58f75",
      {
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "POST",
        body: '{"state":"success","context":"Danger","target_url":"http://danger.systems/js","description":"message"}',
      },
      true
    )
  })

  it("deleteCommentWithID", async () => {
    api.fetch = jest.fn().mockReturnValue({ status: 204 })
    await api.deleteCommentWithID("123")

    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/issues/comments/123",
      {
        body: null,
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "DELETE",
      },
      undefined
    )
  })

  it("deleteInlineCommentWithID", async () => {
    api.fetch = jest.fn().mockReturnValue({ status: 204 })
    await api.deleteInlineCommentWithID("123")

    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/artsy/emission/pulls/comments/123",
      {
        body: null,
        headers: {
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "DELETE",
      },
      false
    )
  })
})

describe("Bots", () => {
  let api: GitHubAPI

  beforeEach(() => {
    const mockSource = new FakeCI({})
    api = new GitHubAPI(mockSource, "ABCDE")
    api.fetch = jest.fn()
    api.additionalHeaders = { CUSTOM: "HEADER" }
    delete process.env.PERIL_BOT_USER_ID
    delete process.env.DANGER_GITHUB_API_TOKEN
    delete process.env.GITHUB_WORKFLOW
    delete process.env.DANGER_GHE_ACTIONS_BOT_USER_ID
  })

  it("Allows setting additional headers", async () => {
    await api.get("user")
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/user",
      {
        body: null,
        headers: {
          Authorization: "token ABCDE",
          CUSTOM: "HEADER",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
  })

  it("Merges two Accept headers", async () => {
    api.additionalHeaders = { Accept: "application/vnd.github.machine-man-preview+json" }

    await api.get("user", {
      Accept: "application/vnd.github.v3.diff",
    })

    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/user",
      {
        body: null,
        headers: {
          Accept: "application/vnd.github.machine-man-preview+json, application/vnd.github.v3.diff",
          Authorization: "token ABCDE",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
  })

  it("getUserId return undefined if no auth is defined", async () => {
    api.getUserInfo = () => Promise.resolve<GitHubUser>(JSON.parse('{"status": 403}'))
    const userID = await api.getUserID()
    expect(userID).toBe(undefined)
  })

  it("getUserId return PERIL_BOT_USER_ID when set", async () => {
    api.getUserInfo = () => Promise.resolve<GitHubUser>(JSON.parse('{"status": 403}'))
    process.env.PERIL_BOT_USER_ID = "1"

    const userID = await api.getUserID()
    expect(userID).toBe(1)
  })

  // It should use the configured token to retrive the user ID
  it("getUserID return default user's ID when set", async () => {
    api.fetch = jest.fn().mockReturnValue({
      json: jest.fn().mockImplementation(() => Promise.resolve<GitHubUser>(JSON.parse('{"id": 2}'))),
    })
    const userID = await api.getUserID()

    // Ensure we call the user endpoint with the configured token
    expect(api.fetch).toHaveBeenCalledWith(
      "https://api.github.com/user",
      {
        body: null,
        headers: {
          Authorization: "token ABCDE",
          CUSTOM: "HEADER",
          "Content-Type": "application/json",
        },
        method: "GET",
      },
      undefined
    )
    expect(userID).toBe(2)
  })

  it("Makes getUserId return DANGER_GHE_ACTIONS_BOT_USER_ID when set", async () => {
    api.getUserInfo = () => Promise.resolve<GitHubUser>(JSON.parse('{"status": 403}'))
    process.env.GITHUB_WORKFLOW = "foobar"
    process.env.DANGER_GHE_ACTIONS_BOT_USER_ID = "3"

    const userID = await api.getUserID()
    expect(userID).toBe(3)
  })

  it("getUserID return default GitHub Actions bot ID if not overwritten", async () => {
    api.getUserInfo = () => Promise.resolve<GitHubUser>(JSON.parse('{"status": 403}'))
    process.env.GITHUB_WORKFLOW = "foobar"

    const userID = await api.getUserID()
    expect(userID).toBe(41898282)
  })

  describe("comment character limit logging", () => {
    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("warns clearly when postPRComment hits GitHub's 65536 character limit", async () => {
      const comment = "a".repeat(70_000)
      const payload = {
        message: "Validation Failed",
        errors: [
          {
            resource: "IssueComment",
            code: "custom",
            field: "body",
            message: "body is too long (maximum is 65536 characters)",
          },
        ],
      }
      api.post = jest.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: jest.fn().mockResolvedValue(payload),
      }) as any
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined)

      const result = await api.postPRComment(comment)

      expect(result).toEqual(payload)
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/70000 characters.*65536 characters/))
    })

    it("warns clearly when updateCommentWithID receives HTTP 413", async () => {
      const comment = "b".repeat(70_000)
      const payload = { message: "Payload Too Large" }
      api.patch = jest.fn().mockResolvedValue({
        ok: false,
        status: 413,
        json: jest.fn().mockResolvedValue(payload),
      }) as any
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined)

      const result = await api.updateCommentWithID("123", comment)

      expect(result).toEqual(payload)
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/70000 characters.*65536 characters/))
    })

    it("does not emit comment limit warning for unrelated 422 errors", async () => {
      const comment = "short comment"
      const payload = { message: "Validation Failed", errors: [{ message: "issue is locked" }] }
      api.post = jest.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: jest.fn().mockResolvedValue(payload),
      }) as any
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined)

      await api.postPRComment(comment)

      expect(warnSpy).not.toHaveBeenCalled()
    })

    it("warns clearly on non-JSON HTTP 413 responses before rethrowing the parse error", async () => {
      const comment = "c".repeat(70_000)
      const parseError = new SyntaxError("Unexpected token '<'")
      api.post = jest.fn().mockResolvedValue({
        ok: false,
        status: 413,
        clone: () => ({ text: jest.fn().mockResolvedValue("<html>413 Request Entity Too Large</html>") }),
        json: jest.fn().mockRejectedValue(parseError),
      }) as any
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined)

      await expect(api.postPRComment(comment)).rejects.toThrow(parseError)
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/70000 characters.*65536 characters.*413/))
    })

    it("omits empty Server response suffix when 413 payload is empty", async () => {
      const comment = "d".repeat(500)
      api.post = jest.fn().mockResolvedValue({
        ok: false,
        status: 413,
        json: jest.fn().mockResolvedValue(""),
      }) as any
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined)

      await api.postPRComment(comment)

      const logged = warnSpy.mock.calls[0][0]
      expect(logged).toMatch(/HTTP 413/)
      expect(logged).not.toMatch(/Server response:/)
      expect(logged).not.toMatch(/maximum is 65536/)
    })
  })
})
