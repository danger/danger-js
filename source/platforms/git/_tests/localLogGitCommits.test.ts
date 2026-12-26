import { execFileSync } from "child_process"

import { logGitCommits } from "../localLogGitCommits"

const COMMAND_OUTPUT = ""

jest.mock("child_process", () => ({
  __esModule: true,
  execFileSync: jest.fn(() => COMMAND_OUTPUT),
}))

it("get git commits from the 'git log' command", () => {
  const options = {
    number: 10,
    branch: "test_branch",
    fields: ["hash", "subject"] as const,
  }

  const result = logGitCommits(options)

  expect(execFileSync).toHaveBeenCalledWith(
    "git",
    ["log", "-l0", `-n ${options.number}`, "-z", "--format=%H%x00%s", options.branch],
    expect.objectContaining({ maxBuffer: expect.any(Number) })
  )

  expect(result).toEqual([])
})

it("keeps commit bodies and trailers separate even with tabs and marker text", () => {
  const message = "test!: breaking change\n\nbody\t@begin@ and @end@\n\nBREAKING-CHANGE: update"
  jest.mocked(execFileSync).mockReturnValueOnce(Buffer.from(`abc\0${message}\n\0def\0second\n\0`))

  const commits = logGitCommits({ number: 2, branch: "base..head", fields: ["hash", "message"] })

  expect(commits).toEqual([
    { hash: "abc", message },
    { hash: "def", message: "second" },
  ])
})
