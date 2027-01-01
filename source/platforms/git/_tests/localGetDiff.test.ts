import { spawn } from "child_process"

import { localGetDiff } from "../localGetDiff"

jest.mock("child_process", () => ({
  __esModule: true,
  spawn: jest.fn(() => {
    const { EventEmitter } = require("events")
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    setImmediate(() => child.emit("close", 0))
    return child
  }),
}))

it("passes the diff prefixes as separate argv entries for a committed diff", async () => {
  await localGetDiff("base", "HEAD")

  expect(spawn).toHaveBeenLastCalledWith(
    "git",
    ["diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "base...HEAD"],
    expect.anything()
  )
})

it("passes the diff prefixes as separate argv entries for staged changes", async () => {
  await localGetDiff("base", "HEAD", true)

  expect(spawn).toHaveBeenLastCalledWith(
    "git",
    ["diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--staged"],
    expect.anything()
  )
})

it("keeps a multi-byte character which is split between two chunks of output", async () => {
  const diff = Buffer.from("+café ✓")
  ;(spawn as jest.Mock).mockImplementationOnce(() => {
    const { EventEmitter } = require("events")
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    setImmediate(() => {
      // Splits the two bytes of "é"
      child.stdout.emit("data", diff.subarray(0, 5))
      child.stdout.emit("data", diff.subarray(5))
      child.emit("close", 0)
    })
    return child
  })

  expect(await localGetDiff("base", "HEAD")).toEqual("+café ✓")
})
