import { FakeCI } from "../../ci_source/providers/Fake"
import { emptyGitJSON } from "../../platforms/github/GitHubGit"
import { jsonDSLGenerator } from "../dslGenerator"

/** Records when each half of the DSL starts and finishes */
const setup = (name: string) => {
  const events: string[] = []
  const record = (half: string, result: any) => async () => {
    events.push(`${half} started`)
    await new Promise((resolve) => setImmediate(resolve))
    events.push(`${half} finished`)
    return result
  }
  const platform: any = {
    name,
    getPlatformGitRepresentation: record("git", emptyGitJSON()),
    getPlatformReviewDSLRepresentation: record("platform", { pr: { number: 1 } }),
  }
  return { events, platform }
}

describe("jsonDSLGenerator", () => {
  it("gets the git and platform details at the same time on GitHub", async () => {
    const { events, platform } = setup("GitHub")
    const dsl = await jsonDSLGenerator(platform, new FakeCI({}), {} as any)

    expect(events.slice(0, 2)).toEqual(["git started", "platform started"])
    expect(dsl.git).toEqual(emptyGitJSON())
    expect(dsl.github).toEqual({ pr: { number: 1 } })
  })

  it("waits for the git details on platforms which reuse them", async () => {
    const { events, platform } = setup("BitBucketCloud")
    await jsonDSLGenerator(platform, new FakeCI({}), {} as any)

    expect(events).toEqual(["git started", "git finished", "platform started", "platform finished"])
  })
})
