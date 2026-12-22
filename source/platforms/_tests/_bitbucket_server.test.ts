import { resolve } from "path"
import { readFileSync } from "fs"

const fixtures = resolve(__dirname, "fixtures")

/** Returns JSON from the fixtured dir */
// eslint-disable-next-line jest/no-export
export const requestWithFixturedJSON =
  async (path: string): Promise<() => Promise<any>> =>
  () =>
    Promise.resolve(JSON.parse(readFileSync(`${fixtures}/${path}`, {}).toString()))

class mockBitBucketServerAPI {
  async getPullRequestInfo() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_pr.json")
    return await fixtures()
  }
  async getIssues() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_issues.json")
    return await fixtures()
  }
  async getPullRequestCommits() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_commits.json")
    return await fixtures()
  }
  async getPullRequestComments() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_comments.json")
    return await fixtures()
  }
  async getPullRequestChanges() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_changes.json")
    return await fixtures()
  }
  async getPullRequestActivities() {
    const fixtures = await requestWithFixturedJSON("bitbucket_server_activities.json")
    return await fixtures()
  }
}

// Mock API class
jest.mock("../bitbucket_server/BitBucketServerAPI", () => {
  return { BitBucketServerAPI: mockBitBucketServerAPI }
})

import { BitBucketServer } from "../BitBucketServer"
import { BitBucketServerAPI } from "../bitbucket_server/BitBucketServerAPI"

import { RepoMetaData } from "../../dsl/RepoMetaData"

describe("getPlatformReviewDSLRepresentation", () => {
  let bbs: BitBucketServer
  let api: BitBucketServerAPI

  beforeEach(() => {
    api = new BitBucketServerAPI({} as RepoMetaData, { host: "fake://host" })
    bbs = new BitBucketServer(api)
  })

  it("should return the correct review title from getReviewInfo", async () => {
    const info = await bbs.getReviewInfo()
    expect(info.title).toEqual("Pull request title")
  })

  it("should get the commits of the pull request", async () => {
    const { commits } = await bbs.getPlatformReviewDSLRepresentation()
    expect(commits).toMatchSnapshot()
  })

  it("should get the activities", async () => {
    const { activities } = await bbs.getPlatformReviewDSLRepresentation()
    expect(activities).toMatchSnapshot()
  })

  it("should get the reviewer comments", async () => {
    const { comments } = await bbs.getPlatformReviewDSLRepresentation()
    expect(comments).toMatchSnapshot()
  })

  it("should get the pull request information", async () => {
    const { pr } = await bbs.getPlatformReviewDSLRepresentation()
    expect(pr).toMatchSnapshot()
  })

  it("should get the metadata", async () => {
    const dsl = await bbs.getPlatformReviewDSLRepresentation()
    expect(dsl.metadata).toMatchSnapshot()
  })

  it("should update status", async () => {
    api.postBuildStatus = jest.fn().mockReturnValue({ ok: true })
    await bbs.updateStatus(true, "message", undefined, "danger", undefined)

    expect(api.postBuildStatus).toHaveBeenCalledWith("d6725486c38d46a33e76f622cf24b9a388c8d13d", {
      state: "SUCCESSFUL",
      key: "danger",
      name: "danger",
      url: "http://danger.systems/js",
      description: "message",
    })
  })

  it("should update status with ci commit hash", async () => {
    api.postBuildStatus = jest.fn().mockReturnValue({ ok: true })
    await bbs.updateStatus(true, "message", undefined, "danger", "abc1234")

    expect(api.postBuildStatus).toHaveBeenCalledWith("abc1234", {
      state: "SUCCESSFUL",
      key: "danger",
      name: "danger",
      url: "http://danger.systems/js",
      description: "message",
    })
  })
})

describe("findTypeOfLine", () => {
  let bbs: BitBucketServer

  beforeEach(() => {
    const api = new BitBucketServerAPI({} as RepoMetaData, { host: "fake://host" })
    bbs = new BitBucketServer(api)
  })

  const gitWithDiff = (diff: any) => ({ structuredDiffForFile: async () => diff } as any)

  // A file diff with two hunks, as BitBucketServerGit builds it from the diff endpoint
  const twoHunkDiff = {
    chunks: [
      {
        changes: [
          { type: "normal", ln1: 1, ln2: 1, content: " a" },
          { type: "add", ln: 2, content: "+b" },
        ],
      },
      {
        changes: [
          { type: "normal", ln1: 50, ln2: 51, content: " y" },
          { type: "add", ln: 52, content: "+z" },
        ],
      },
    ],
  }

  it("finds an added line in the first hunk", async () => {
    await expect(bbs.findTypeOfLine(gitWithDiff(twoHunkDiff), 2, "file.ts")).resolves.toEqual("add")
  })

  it("finds lines in a later hunk", async () => {
    await expect(bbs.findTypeOfLine(gitWithDiff(twoHunkDiff), 52, "file.ts")).resolves.toEqual("add")
    await expect(bbs.findTypeOfLine(gitWithDiff(twoHunkDiff), 51, "file.ts")).resolves.toEqual("normal")
  })

  it("rejects a line outside the diff", async () => {
    await expect(bbs.findTypeOfLine(gitWithDiff(twoHunkDiff), 30, "file.ts")).rejects.toBeUndefined()
  })

  it("rejects when the file has no diff", async () => {
    await expect(bbs.findTypeOfLine(gitWithDiff(null), 2, "file.ts")).rejects.toBeUndefined()
  })
})
