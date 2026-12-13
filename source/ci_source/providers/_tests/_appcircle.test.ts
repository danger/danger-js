import { Appcircle } from "../Appcircle"
import { getCISourceForEnv } from "../../get_ci_source"

const correctEnv = {
  AC_APPCIRCLE: "true",
  AC_GIT_PR: "true",
  AC_PULL_NUMBER: "2",
  AC_GIT_URL: "https://github.com/danger/danger-js.git",
  AC_GIT_COMMIT: "8f5b1c9e2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c",
}

describe("being found when looking for CI", () => {
  it("finds Appcircle with the right ENV", () => {
    const ci = getCISourceForEnv(correctEnv)
    expect(ci).toBeInstanceOf(Appcircle)
  })
})

describe(".isCI", () => {
  it("validates when all Appcircle environment vars are set", () => {
    const appcircle = new Appcircle(correctEnv)
    expect(appcircle.isCI).toBeTruthy()
  })

  it("does not validate without env", () => {
    const appcircle = new Appcircle({})
    expect(appcircle.isCI).toBeFalsy()
  })

  it("does not validate when AC_APPCIRCLE is not true", () => {
    const appcircle = new Appcircle({ ...correctEnv, AC_APPCIRCLE: "false" })
    expect(appcircle.isCI).toBeFalsy()
  })
})

describe(".isPR", () => {
  it("validates when all Appcircle environment vars are set", () => {
    const appcircle = new Appcircle(correctEnv)
    expect(appcircle.isPR).toBeTruthy()
  })

  it("does not validate outside of Appcircle", () => {
    const appcircle = new Appcircle({})
    expect(appcircle.isPR).toBeFalsy()
  })

  it("does not validate when the build is not for a pull request", () => {
    const appcircle = new Appcircle({ ...correctEnv, AC_GIT_PR: "false" })
    expect(appcircle.isPR).toBeFalsy()
  })

  it("does not validate when AC_PULL_NUMBER is not a number", () => {
    const appcircle = new Appcircle({ ...correctEnv, AC_PULL_NUMBER: "abc" })
    expect(appcircle.isPR).toBeFalsy()
  })

  const envs = ["AC_APPCIRCLE", "AC_GIT_PR", "AC_PULL_NUMBER", "AC_GIT_URL"]
  envs.forEach((key: string) => {
    let env = Object.assign({}, correctEnv)
    delete env[key]

    it(`does not validate when ${key} is missing`, () => {
      const appcircle = new Appcircle(env)
      expect(appcircle.isCI && appcircle.isPR).toBeFalsy()
    })
  })
})

describe(".pullRequestID", () => {
  it("pulls it out of the env", () => {
    const appcircle = new Appcircle(correctEnv)
    expect(appcircle.pullRequestID).toEqual("2")
  })
})

describe(".commitHash", () => {
  it("pulls it out of the env", () => {
    const appcircle = new Appcircle(correctEnv)
    expect(appcircle.commitHash).toEqual("8f5b1c9e2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c")
  })
})

describe(".repoSlug", () => {
  const cases: [string, string][] = [
    ["https://github.com/danger/danger-js.git", "danger/danger-js"],
    ["https://github.com/danger/danger-js", "danger/danger-js"],
    ["https://github.com/danger/danger.js.git", "danger/danger.js"],
    ["https://user@bitbucket.org/danger/danger-js.git", "danger/danger-js"],
    ["git@github.com:danger/danger-js.git", "danger/danger-js"],
    ["ssh://git@github.com/danger/danger-js.git", "danger/danger-js"],
    ["ssh://git@gitlab.example.com:2222/danger/danger-js.git", "danger/danger-js"],
    ["https://gitlab.com/danger/tools/danger-js.git", "danger/tools/danger-js"],
    ["git@gitlab.com:danger/tools/danger-js.git", "danger/tools/danger-js"],
  ]

  cases.forEach(([url, slug]) => {
    it(`parses ${url}`, () => {
      const appcircle = new Appcircle({ ...correctEnv, AC_GIT_URL: url })
      expect(appcircle.repoSlug).toEqual(slug)
    })
  })
})
