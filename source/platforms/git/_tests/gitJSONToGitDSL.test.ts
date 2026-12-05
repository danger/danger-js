import { gitJSONToGitDSL } from "../gitJSONToGitDSL"

const createGitDSL = (before: unknown, after: unknown) =>
  gitJSONToGitDSL(
    {
      modified_files: ["config.json"],
      created_files: [],
      deleted_files: [],
      commits: [],
    },
    {
      baseSHA: "base",
      headSHA: "head",
      getFileContents: async (_path, _repo, sha) => JSON.stringify(sha === "base" ? before : after),
    }
  )

describe("JSONDiffForFile", () => {
  it("preserves falsy values on both sides of a change", async () => {
    const gitDSL = createGitDSL(
      { enabled: false, retries: 0, label: "" },
      { enabled: true, retries: 1, label: "ready" }
    )

    await expect(gitDSL.JSONDiffForFile("config.json")).resolves.toEqual({
      enabled: { before: false, after: true },
      retries: { before: 0, after: 1 },
      label: { before: "", after: "ready" },
    })
  })

  it("does not treat falsy new values as missing", async () => {
    const gitDSL = createGitDSL(
      { enabled: true, retries: 1, label: "ready" },
      { enabled: false, retries: 0, label: "" }
    )

    await expect(gitDSL.JSONDiffForFile("config.json")).resolves.toEqual({
      enabled: { before: true, after: false },
      retries: { before: 1, after: 0 },
      label: { before: "ready", after: "" },
    })
  })

  it("includes the removed keys when an object is deleted", async () => {
    const gitDSL = createGitDSL({ name: "x", dependencies: { a: "1" } }, { name: "x" })

    await expect(gitDSL.JSONDiffForFile("config.json")).resolves.toEqual({
      dependencies: { before: { a: "1" }, after: null, added: [], removed: ["a"] },
    })
  })

  it("keeps one entry for changes at two depths under the same key", async () => {
    const gitDSL = createGitDSL(
      { co: { strict: false, paths: { x: ["a"] } } },
      { co: { strict: true, paths: { x: ["b"] } } }
    )

    await expect(gitDSL.JSONDiffForFile("config.json")).resolves.toEqual({
      co: {
        before: { strict: false, paths: { x: ["a"] } },
        after: { strict: true, paths: { x: ["b"] } },
        added: [],
        removed: [],
      },
    })
  })

  it("gives the same entry for changes at two depths when the key order is different", async () => {
    const gitDSL = createGitDSL(
      { co: { paths: { x: ["a"] }, strict: false } },
      { co: { paths: { x: ["b"] }, strict: true } }
    )

    await expect(gitDSL.JSONDiffForFile("config.json")).resolves.toEqual({
      co: {
        before: { paths: { x: ["a"] }, strict: false },
        after: { paths: { x: ["b"] }, strict: true },
        added: [],
        removed: [],
      },
    })
  })
})
