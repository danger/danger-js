import { Executor, ExecutorOptions } from "../Executor"
import { Circle } from "../../ci_source/providers/Circle"
import { FakeCI } from "../../ci_source/providers/Fake"
import { FakePlatform } from "../../platforms/FakePlatform"
import { GitHub } from "../../platforms/GitHub"
import { GitHubAPI } from "../../platforms/github/GitHubAPI"
import {
  emptyResults,
  failsResults,
  inlineFailResults,
  inlineMessageResults,
  inlineMultipleWarnResults,
  inlineMultipleWarnResults2,
  inlineWarnResults,
  warnResults,
} from "./fixtures/ExampleDangerResults"
import inlineRunner from "../runners/inline"
import { jsonDSLGenerator } from "../dslGenerator"
import { jsonToDSL } from "../jsonToDSL"
import { DangerDSLType } from "../../dsl/DangerDSL"
import { singleViolationSingleFileResults } from "../../dsl/_tests/fixtures/ExampleDangerResults"
import { inlineTemplate } from "../templates/githubIssueTemplate"
import {
  inlineTemplate as bitbucketCloudInlineTemplate,
  messageForResultWithIssues as bitbucketCloudMessageForResultWithIssues,
} from "../templates/bitbucketCloudTemplate"
import { DangerResults, inlineResultsIntoResults, resultsIntoInlineResults } from "../../dsl/DangerResults"

const defaultConfig: ExecutorOptions = {
  stdoutOnly: false,
  verbose: false,
  jsonOnly: false,
  dangerID: "123",
  passURLForDSL: false,
  failOnErrors: false,
  noPublishCheck: false,
  ignoreOutOfDiffComments: false,
}

class FakeProcces {
  constructor(public exitCode: number = 0) {}
}

const fakeCI = new FakeCI({})

const defaultDsl = (platform: any): Promise<DangerDSLType> => {
  return jsonDSLGenerator(platform, fakeCI, {} as any).then((jsonDSL) => {
    jsonDSL.github = {
      pr: {
        number: 1,
        base: { sha: "321", repo: { full_name: "321" } },
        head: { sha: "123", repo: { full_name: "123" } },
      },
    } as any
    return jsonToDSL(jsonDSL, fakeCI)
  })
}

const mockPayloadForResults = (results: DangerResults): any => {
  return resultsIntoInlineResults(results).map((inlineResult) => {
    const comment = inlineTemplate(
      defaultConfig.dangerID,
      inlineResultsIntoResults(inlineResult),
      inlineResult.file,
      inlineResult.line
    )
    return { id: 1234, body: comment, ownedByDanger: true }
  })
}

describe("setup", () => {
  it("gets diff / pr info in setup", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())

    platform.getPlatformGitRepresentation = jest.fn()
    platform.getPlatformReviewDSLRepresentation = jest.fn()

    await exec.dslForDanger()
    expect(platform.getPlatformGitRepresentation).toBeCalled()
    expect(platform.getPlatformReviewDSLRepresentation).toBeCalled()
  })

  it("gets diff / pr info / utils in setup", async () => {
    const exec = new Executor(new FakeCI({}), new FakePlatform(), inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await exec.dslForDanger()
    expect(dsl.git).toBeTruthy()
    expect(dsl.github).toBeTruthy()
    expect(dsl.utils).toBeTruthy()
  })

  it("Creates a DangerResults for a raising dangerfile", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)

    // This is a real error occurring when Danger modifies the Dangerfile
    // as it is given a path of ""
    const error = {
      name: "Error",
      message: "ENOENT: no such file or directory",
    }

    const results = await exec.runDanger("", { danger: dsl } as any)
    expect(results.fails.length).toBeGreaterThan(0)

    const markdown = results.markdowns[0].message
    expect(markdown).toMatch(error.name)
    expect(markdown).toMatch(error.message)
  })

  it("Deletes a post when there are no messages", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.deleteMainComment = jest.fn()

    await exec.handleResults(emptyResults, dsl.git)
    expect(platform.deleteMainComment).toBeCalled()
  })

  it("Configure to Skip a post deletion when there are no messages", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    let parameters: { skip: boolean; times: number }[] = [
      { skip: true, times: 0 },
      { skip: false, times: 1 },
    ]
    for (let el of parameters) {
      if (el.skip) {
        process.env.DANGER_SKIP_WHEN_EMPTY = "true"
      } else {
        process.env.DANGER_SKIP_WHEN_EMPTY = "false"
      }
      const dsl = await defaultDsl(platform)
      platform.deleteMainComment = jest.fn()
      await exec.handleResults(emptyResults, dsl.git)

      expect(process.env.DANGER_SKIP_WHEN_EMPTY).toBeDefined()
      expect(platform.deleteMainComment).toBeCalledTimes(el.times)
    }
  })

  it("Deletes a post when 'removePreviousComments' option has been specified", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(
      new FakeCI({}),
      platform,
      inlineRunner,
      { ...defaultConfig, removePreviousComments: true },
      new FakeProcces()
    )
    const dsl = await defaultDsl(platform)
    platform.deleteMainComment = jest.fn()

    await exec.handleResults(warnResults, dsl.git)
    expect(platform.deleteMainComment).toBeCalled()
  })

  it("Fails if the failOnErrors option is true and there are fails on the build", async () => {
    const platform = new FakePlatform()
    const strictConfig: ExecutorOptions = {
      stdoutOnly: false,
      verbose: false,
      jsonOnly: false,
      dangerID: "123",
      passURLForDSL: false,
      failOnErrors: true,
      ignoreOutOfDiffComments: false,
    }
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, strictConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.deleteMainComment = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(exec.process.exitCode).toEqual(1)
  })

  it("Preserves the subprocess exit code when failOnErrors is enabled", async () => {
    const config = { ...defaultConfig, stdoutOnly: true, failOnErrors: true }
    const exec = new Executor(fakeCI, new FakePlatform(), inlineRunner, config, new FakeProcces(7))

    await exec.handleResults(failsResults)
    expect(exec.process.exitCode).toEqual(7)
  })

  it("Doesn't fail if the failOnErrors option is false and there are fails on the build", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.deleteMainComment = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(exec.process.exitCode).toEqual(0)
  })

  it.each([undefined, "ci-sha"])("Reports the Bitbucket Server head with CI hash %s", async (commitHash) => {
    const platform = new FakePlatform()
    const ci = Object.assign(new FakeCI({}), { commitHash })
    const exec = new Executor(ci, platform, inlineRunner, defaultConfig, new FakeProcces())
    const git = await platform.getPlatformGitRepresentation()
    git.commits.push({ ...git.commits[0], sha: "older-sha" })
    platform.updateOrCreateComment = jest.fn()

    const originalEnv = process.env
    process.env = { ...originalEnv, DANGER_BITBUCKETSERVER_HOST: "https://bitbucket.example.com" }
    try {
      await exec.handleResults(warnResults, git)
    } finally {
      process.env = originalEnv
    }

    expect(platform.updateOrCreateComment).toBeCalledWith(
      defaultConfig.dangerID,
      expect.stringContaining(`against ${commitHash || git.head}`)
    )
  })

  it("Updates or Creates comments for warnings", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(warnResults, dsl.git)
    expect(platform.updateOrCreateComment).toBeCalled()
  })

  it("Creates comments (rather than update or create) for warnings when newComment option is passed", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(
      new FakeCI({}),
      platform,
      inlineRunner,
      { ...defaultConfig, newComment: true },
      new FakeProcces()
    )
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(warnResults, dsl.git)
    expect(platform.createComment).toBeCalled()
    expect(platform.updateOrCreateComment).not.toBeCalled()
  })

  it("Updates or Creates comments for warnings, without GitDSL", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(warnResults)
    expect(platform.updateOrCreateComment).toBeCalled()
  })

  it("Creates comments (rather than update or create) for warnings, without GitDSL, when newComment option is passed", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(
      new FakeCI({}),
      platform,
      inlineRunner,
      { ...defaultConfig, newComment: true },
      new FakeProcces()
    )
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(warnResults)
    expect(platform.createComment).toBeCalled()
    expect(platform.updateOrCreateComment).not.toBeCalled()
  })

  it("Sends inline comments and returns regular results for failures", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createInlineComment = jest.fn().mockReturnValue(new Promise<any>((_, reject) => reject()))

    let results = await exec.sendInlineComments(singleViolationSingleFileResults, dsl.git, [])
    expect(results).toEqual(singleViolationSingleFileResults)
  })

  it("Creates an inline comment for warning", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createInlineComment = jest.fn()
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(inlineWarnResults, dsl.git)
    expect(platform.createInlineComment).toBeCalled()
  })

  it("Creates multiple inline comments as a review", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createInlineReview = jest.fn()
    platform.createInlineComment = jest.fn()
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(inlineMultipleWarnResults, dsl.git)
    expect(platform.createInlineReview).toBeCalled()
    expect(platform.createInlineComment).not.toBeCalled()
    expect(platform.updateOrCreateComment).not.toBeCalled()
  })

  it("Creates multiple inline comments if review fails", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createInlineReview = jest.fn().mockImplementation(() => {
      throw new Error("Should not be called")
    })
    platform.createInlineComment = jest.fn()
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(inlineMultipleWarnResults, dsl.git)
    expect(platform.createInlineReview).toBeCalled()
    expect(platform.createInlineComment).not.toBeCalled()
    expect(platform.updateOrCreateComment).toBeCalled()
  })

  it("Invalid inline comment is ignored if ignoreOutOfDiffComments is true", async () => {
    const platform = new FakePlatform()
    const config = Object.assign({}, defaultConfig, { ignoreOutOfDiffComments: true })
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, config, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createInlineComment = jest.fn().mockReturnValue(new Promise<any>((_, reject) => reject()))
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()

    await exec.handleResults(inlineWarnResults, dsl.git)
    expect(platform.createComment).not.toBeCalled()
    expect(platform.updateOrCreateComment).not.toBeCalled()
  })

  it("Updates an inline comment as the new one was different than the old", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = inlineWarnResults
    const newResults = inlineFailResults
    const inlineResults = resultsIntoInlineResults(previousResults)[0]
    const comment = inlineTemplate(defaultConfig.dangerID, previousResults, inlineResults.file, inlineResults.line)
    const previousComments = [{ id: 1234, body: comment, ownedByDanger: true }]
    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).toBeCalled()
    expect(platform.createInlineComment).not.toBeCalled()
  })

  it("Updates multiple inline comments", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = inlineMultipleWarnResults
    const newResults = inlineMultipleWarnResults2
    const previousComments = mockPayloadForResults(previousResults)
    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()
    platform.deleteInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).toHaveBeenCalledTimes(3)
    expect(platform.createInlineComment).not.toBeCalled()
    expect(platform.deleteInlineComment).not.toBeCalled()
  })

  it("Doesn't update/create an inline comment as the old was the same as the new", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = inlineWarnResults
    const newResults = previousResults
    const inlineResults = resultsIntoInlineResults(previousResults)[0]
    const comment = inlineTemplate(defaultConfig.dangerID, previousResults, inlineResults.file, inlineResults.line)
    const previousComments = [{ id: 1234, body: comment, ownedByDanger: true }]
    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).not.toBeCalled()
    expect(platform.createInlineComment).not.toBeCalled()
  })

  describe.each([
    "DANGER_BITBUCKETCLOUD_OAUTH_KEY",
    "DANGER_BITBUCKETCLOUD_USERNAME",
    "DANGER_BITBUCKETCLOUD_REPO_ACCESSTOKEN",
  ])("on Bitbucket Cloud with %s", (envName) => {
    const originalEnv = process.env

    beforeEach(() => {
      process.env = { ...originalEnv, [envName]: "value" }
      delete process.env["DANGER_BITBUCKETSERVER_HOST"]
    })

    afterEach(() => {
      process.env = originalEnv
    })

    it("Posts a warning with a file but no line on the whole file", async () => {
      const platform = new FakePlatform()
      const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
      const results = { ...emptyResults, warnings: [{ message: "Review this file", file: "file.ts" }] }
      platform.createInlineComment = jest.fn().mockResolvedValue({})
      platform.updateOrCreateComment = jest.fn()

      await exec.handleResults(results, { commits: [{ sha: "123" }] } as any)

      expect(platform.createInlineComment).toBeCalledWith(
        expect.anything(),
        expect.stringContaining("Review this file"),
        "file.ts",
        0
      )
      expect(platform.updateOrCreateComment).not.toBeCalled()
      expect(results.warnings[0]).not.toHaveProperty("line")
    })

    it("Creates inline comments and the status with the Bitbucket Cloud templates", async () => {
      const platform = new FakePlatform()
      const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
      const { file, line } = resultsIntoInlineResults(inlineWarnResults)[0]
      platform.createInlineComment = jest.fn().mockResolvedValue({})
      platform.updateStatus = jest.fn().mockResolvedValue(true)

      await exec.handleResults(inlineWarnResults, {} as any)

      const comment = bitbucketCloudInlineTemplate(defaultConfig.dangerID, inlineWarnResults, file, line)
      expect(platform.createInlineComment).toBeCalledWith(expect.anything(), comment, file, line)
      expect((platform.updateStatus as jest.Mock).mock.calls[0][1]).toEqual(bitbucketCloudMessageForResultWithIssues)
    })

    it("Updates the existing inline comment instead of deleting and recreating it", async () => {
      const platform = new FakePlatform()
      const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
      const { file, line } = resultsIntoInlineResults(inlineWarnResults)[0]
      const body = bitbucketCloudInlineTemplate(defaultConfig.dangerID, inlineWarnResults, file, line)
      platform.getInlineComments = jest.fn().mockResolvedValue([{ id: "1234", body, ownedByDanger: true }])
      platform.updateInlineComment = jest.fn().mockResolvedValue({})
      platform.createInlineComment = jest.fn().mockResolvedValue({})
      platform.deleteInlineComment = jest.fn().mockResolvedValue(true)

      await exec.handleResults(inlineFailResults, {} as any)

      expect(platform.updateInlineComment).toHaveBeenCalledTimes(1)
      expect(platform.createInlineComment).not.toBeCalled()
      expect(platform.deleteInlineComment).not.toBeCalled()
    })
  })

  it("Creates new inline comment as none of the old ones was for this file/line", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = inlineWarnResults
    const newResults = inlineMessageResults
    const inlineResults = resultsIntoInlineResults(previousResults)[0]
    const comment = inlineTemplate(defaultConfig.dangerID, previousResults, inlineResults.file, inlineResults.line)
    const previousComments = [{ id: 1234, body: comment, ownedByDanger: true }]
    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).not.toBeCalled()
    expect(platform.createInlineComment).toBeCalled()
  })

  it("Deletes all old inline comments because new results are all clear", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = {
      fails: [],
      warnings: [
        { message: "1", file: "1.swift", line: 1 },
        { message: "2", file: "2.swift", line: 2 },
      ],
      messages: [],
      markdowns: [],
    }
    const previousComments = mockPayloadForResults(previousResults)
    const newResults = emptyResults

    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()
    platform.deleteInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).not.toBeCalled()
    expect(platform.createInlineComment).not.toBeCalled()
    expect(platform.deleteInlineComment).toHaveBeenCalledTimes(2)
  })

  it("Deletes all old inline comments when 'removePreviousComments' option has been specified", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(
      new FakeCI({}),
      platform,
      inlineRunner,
      { ...defaultConfig, removePreviousComments: true },
      new FakeProcces()
    )
    const dsl = await defaultDsl(platform)
    const previousComments = mockPayloadForResults(inlineMultipleWarnResults)

    platform.getInlineComments = jest.fn().mockResolvedValueOnce(previousComments).mockResolvedValueOnce([])
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()
    platform.deleteInlineComment = jest.fn()

    await exec.handleResults(warnResults, dsl.git)
    expect(platform.deleteInlineComment).toHaveBeenCalledTimes(3)
  })

  it("Deletes old inline comment when not applicable in new results", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    const previousResults = {
      fails: [],
      warnings: [
        { message: "1", file: "1.swift", line: 1 },
        { message: "2", file: "2.swift", line: 2 },
      ],
      messages: [],
      markdowns: [],
    }
    const newResults = {
      fails: [],
      warnings: [
        { message: "1", file: "1.swift", line: 2 },
        { message: "2", file: "2.swift", line: 3 },
      ],
      messages: [],
      markdowns: [],
    }
    const previousComments = mockPayloadForResults(previousResults)

    platform.getInlineComments = jest.fn().mockReturnValue(new Promise((r) => r(previousComments)))
    platform.updateInlineComment = jest.fn()
    platform.createInlineComment = jest.fn()
    platform.deleteInlineComment = jest.fn()

    await exec.handleResults(newResults, dsl.git)
    expect(platform.updateInlineComment).not.toBeCalled()
    expect(platform.createInlineComment).toHaveBeenCalledTimes(2)
    expect(platform.deleteInlineComment).toHaveBeenCalledTimes(2)
  })

  describe("when GitHub does not accept the comment", () => {
    const refusal = { message: "Resource not accessible by personal access token" }
    const accepted = { html_url: "https://github.com/o/r/pull/1#issuecomment-1" }

    const gitHubWithResponse = (response: object, existingCommentIDs: string[] = []) => {
      const api = new GitHubAPI({ repoSlug: "o/r", pullRequestID: "1" }, "token")
      api.getDangerCommentIDs = jest.fn().mockResolvedValue(existingCommentIDs)
      api.postPRComment = jest.fn().mockResolvedValue(response)
      api.updateCommentWithID = jest.fn().mockResolvedValue(response)
      api.deleteCommentWithID = jest.fn().mockResolvedValue(false)
      api.getPullRequestInlineComments = jest.fn().mockResolvedValue([])
      api.updateStatus = jest.fn().mockResolvedValue(false)
      return { api, platform: GitHub(api) }
    }

    const run = async (platform: any, config: Partial<ExecutorOptions>, results = warnResults, initial = 0) => {
      const exec = new Executor(
        fakeCI,
        platform,
        inlineRunner,
        { ...defaultConfig, ...config },
        new FakeProcces(initial)
      )
      await exec.handleResults(results)
      return exec.process.exitCode
    }

    it.each([
      ["creating a comment", {}, []],
      ["updating a comment", {}, ["1"]],
      ["using newComment", { newComment: true }, []],
      ["using removePreviousComments", { removePreviousComments: true }, []],
    ])("fails with failOnErrors when %s", async (_name, config, existing) => {
      const { platform } = gitHubWithResponse(refusal, existing)
      expect(await run(platform, { ...config, failOnErrors: true })).toEqual(1)
    })

    it.each([{}, { newComment: true }])("does not fail without failOnErrors %j", async (config) => {
      const { platform } = gitHubWithResponse(refusal)
      expect(await run(platform, config)).toEqual(0)
    })

    it.each([{}, { newComment: true }])("does not fail when the comment is accepted %j", async (config) => {
      const { platform } = gitHubWithResponse(accepted)
      expect(await run(platform, { ...config, failOnErrors: true })).toEqual(0)
    })

    it("does not fail when there is nothing to report", async () => {
      const { api, platform } = gitHubWithResponse(refusal, ["1"])
      expect(await run(platform, { failOnErrors: true }, emptyResults)).toEqual(0)
      expect(api.updateCommentWithID).not.toHaveBeenCalled()
      expect(api.postPRComment).not.toHaveBeenCalled()
    })

    it("does not fail for a text only run", async () => {
      const { api, platform } = gitHubWithResponse(refusal)
      expect(await run(platform, { failOnErrors: true, stdoutOnly: true })).toEqual(0)
      expect(api.postPRComment).not.toHaveBeenCalled()
    })

    it("does not fail when all results are posted inline", async () => {
      const { api, platform } = gitHubWithResponse(refusal)
      platform.createInlineReview = jest.fn().mockResolvedValue({})
      const exec = new Executor(
        fakeCI,
        platform,
        inlineRunner,
        { ...defaultConfig, failOnErrors: true },
        new FakeProcces()
      )
      const dsl = await defaultDsl(new FakePlatform())

      await exec.handleResults(inlineWarnResults, dsl.git)
      expect(platform.createInlineReview).toHaveBeenCalled()
      expect(api.postPRComment).not.toHaveBeenCalled()
      expect(exec.process.exitCode).toEqual(0)
    })

    it("keeps an earlier nonzero exit code", async () => {
      const { platform } = gitHubWithResponse(refusal)
      expect(await run(platform, { failOnErrors: true }, warnResults, 7)).toEqual(7)
    })
  })

  it.each([{}, { newComment: true }])(
    "Does not fail with failOnErrors when another platform returns no comment URL %j",
    async (config) => {
      const platform = new FakePlatform()
      platform.updateOrCreateComment = jest.fn().mockResolvedValue(undefined)
      platform.createComment = jest.fn().mockResolvedValue(undefined)
      const exec = new Executor(
        fakeCI,
        platform,
        inlineRunner,
        { ...defaultConfig, ...config, failOnErrors: true },
        new FakeProcces()
      )

      await exec.handleResults(warnResults)
      expect(exec.process.exitCode).toEqual(0)
    }
  )

  it.each([
    [0, 1],
    [7, 7],
  ])("Handles a failed status post with initial exit code %i", async (initial, expected) => {
    const platform = new FakePlatform()
    platform.updateStatus = jest.fn().mockResolvedValue(false)
    const exec = new Executor(fakeCI, platform, inlineRunner, defaultConfig, new FakeProcces(initial))

    await exec.updatePrStatus(false, undefined, failsResults, defaultConfig.dangerID)
    expect(exec.process.exitCode).toEqual(expected)
  })

  it("Updates the status with success for a passed empty results", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(emptyResults, dsl.git)
    expect(platform.updateStatus).toBeCalledWith(true, expect.any(String), undefined, defaultConfig.dangerID, undefined)
  })

  it("Updates the status with success for a passed results", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(warnResults, dsl.git)
    expect(platform.updateStatus).toBeCalledWith(
      true,
      "Found some issues. Don't worry, everything is fixable.",
      undefined,
      defaultConfig.dangerID,
      undefined
    )
  })

  it("Updates the status with success for failing results", async () => {
    const platform = new FakePlatform()
    const exec = new Executor(new FakeCI({}), platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(platform.updateStatus).toBeCalledWith(
      false,
      "Found some issues. Don't worry, everything is fixable.",
      undefined,
      defaultConfig.dangerID,
      undefined
    )
  })

  it("Passes the URL from a platform to the updateStatus", async () => {
    const platform = new FakePlatform()
    const ci: any = new FakeCI({})
    ci.ciRunURL = "https://url.com"

    const exec = new Executor(ci, platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(platform.updateStatus).toBeCalledWith(
      expect.anything(),
      expect.anything(),
      ci.ciRunURL,
      expect.anything(),
      undefined
    )
  })

  it("Passes the commitHash from a CI source to the updateStatus", async () => {
    const platform = new FakePlatform()
    const ci: any = new FakeCI({})
    ci.commitHash = "41ee21fb710533f380322143e0b83eace85215ac"

    const exec = new Executor(ci, platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(platform.updateStatus).toBeCalledWith(
      false,
      expect.any(String),
      undefined,
      defaultConfig.dangerID,
      "41ee21fb710533f380322143e0b83eace85215ac"
    )
  })

  it("Associates GitHub commit status with CIRCLE_SHA1 instead of PR head SHA", async () => {
    const ciSha = "41ee21fb710533f380322143e0b83eace85215ac"
    const ci = new Circle({
      CIRCLE_BUILD_NUM: "467700",
      CIRCLE_PULL_REQUEST: "https://github.com/venuu/venuu/pull/11423",
      CIRCLE_SHA1: ciSha,
      CIRCLE_BUILD_URL: "https://circleci.com/gh/venuu/venuu/467700",
    })
    const api = new GitHubAPI(ci, "token")
    api.getPullRequestInfo = jest.fn().mockResolvedValue({
      head: { sha: "c995a322ff042af4574820728638a5450eed8cbf" },
    })
    api.fetch = jest.fn().mockResolvedValue({ ok: true })
    const platform = GitHub(api)
    platform.updateOrCreateComment = jest.fn().mockResolvedValue("https://github.com/venuu/venuu/pull/11423#comment-1")
    platform.getInlineComments = jest.fn().mockResolvedValue([])

    const exec = new Executor(ci, platform, inlineRunner, defaultConfig, new FakeProcces())
    const dsl = await defaultDsl(new FakePlatform())
    await exec.handleResults(failsResults, dsl.git)

    expect(api.fetch).toHaveBeenCalledTimes(1)
    expect(api.fetch).toHaveBeenCalledWith(
      `https://api.github.com/repos/venuu/venuu/statuses/${ciSha}`,
      expect.objectContaining({ method: "POST" }),
      true
    )
  })

  it("Doesn't update status when check publishing feature is disabled", async () => {
    const platform = new FakePlatform()
    const ci: any = new FakeCI({})
    ci.ciRunURL = "https://url.com"

    const config = {
      ...defaultConfig,
      noPublishCheck: true,
    }

    const exec = new Executor(ci, platform, inlineRunner, config, new FakeProcces())
    const dsl = await defaultDsl(platform)
    platform.createComment = jest.fn()
    platform.updateOrCreateComment = jest.fn()
    platform.updateStatus = jest.fn()

    await exec.handleResults(failsResults, dsl.git)
    expect(platform.updateStatus).not.toBeCalled()
  })
})
