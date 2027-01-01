import { diffToGitJSONDSL } from "../diffToGitJSONDSL"
import { gitJSONToGitDSL } from "../gitJSONToGitDSL"
import { parseGitDiff } from "../parseGitDiff"

const quotedUnicodePath = "src-中文.md"
const quotedUnicodeDiff = [
  `diff --git "a/src-\\344\\270\\255\\346\\226\\207.md" "b/src-\\344\\270\\255\\346\\226\\207.md"`,
  "index 9daeafb..1091bd3 100644",
  `--- "a/src-\\344\\270\\255\\346\\226\\207.md"`,
  `+++ "b/src-\\344\\270\\255\\346\\226\\207.md"`,
  "@@ -1 +1 @@",
  "-old",
  "+new",
].join("\n")

describe("parseGitDiff", () => {
  it("decodes quoted non-ASCII paths in the file lists", () => {
    const json = diffToGitJSONDSL(quotedUnicodeDiff, [])

    expect(json.modified_files).toEqual([quotedUnicodePath])
  })

  it("decodes quoted and escaped path characters", () => {
    const path = `quote-"and-\\slash.md`
    const escapedPath = path.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
    const diff = [
      `diff --git "a/${escapedPath}" "b/${escapedPath}"`,
      "index 9daeafb..1091bd3 100644",
      `--- "a/${escapedPath}"`,
      `+++ "b/${escapedPath}"`,
      "@@ -1 +1 @@",
      "-old",
      "+new",
    ].join("\n")

    expect(diffToGitJSONDSL(diff, []).modified_files).toEqual([path])
  })
  it("lets non-ASCII paths work with the Git DSL lookups", async () => {
    const json = diffToGitJSONDSL(quotedUnicodeDiff, [])
    const requestedPaths: string[] = []
    const git = gitJSONToGitDSL(json, {
      baseSHA: "base",
      headSHA: "head",
      getFileContents: async (path) => {
        requestedPaths.push(path)
        return ""
      },
      getFullDiff: async () => quotedUnicodeDiff,
    })

    expect(git.fileMatch(quotedUnicodePath).modified).toBe(true)
    await expect(git.structuredDiffForFile(quotedUnicodePath)).resolves.toHaveProperty("chunks")
    await expect(git.diffForFile(quotedUnicodePath)).resolves.toMatchObject({
      diff: expect.stringContaining("+new"),
    })
    expect(requestedPaths).toEqual([quotedUnicodePath, quotedUnicodePath])
  })

  const modifiedFileDiff = (from: string, to = from) =>
    [
      `diff --git ${from.replace("%", "a/")} ${to.replace("%", "b/")}`,
      "index 9daeafb..1091bd3 100644",
      `--- ${from.replace("%", "a/")}`,
      `+++ ${to.replace("%", "b/")}`,
      "@@ -1 +1 @@",
      "-old",
      "+new",
    ].join("\n")

  it("keeps a top-level folder named a or b in a path", () => {
    const diff = [
      modifiedFileDiff("%a/thing.ts"),
      modifiedFileDiff("%b/thing.ts"),
      modifiedFileDiff(`"%a/\\344\\270\\255.md"`),
    ]
    const files = parseGitDiff(diff.join("\n"))

    expect(files.map((file) => [file.from, file.to])).toEqual([
      ["a/thing.ts", "a/thing.ts"],
      ["b/thing.ts", "b/thing.ts"],
      ["a/中.md", "a/中.md"],
    ])
  })

  it("decodes quoted paths in new files, deleted files and renames", () => {
    const diff = [
      `diff --git "a/\\344\\270\\255.md" "b/\\344\\270\\255.md"`,
      "new file mode 100644",
      "index 0000000..1091bd3",
      "--- /dev/null",
      `+++ "b/\\344\\270\\255.md"`,
      "@@ -0,0 +1 @@",
      "+new",
      `diff --git "a/\\346\\226\\207.md" "b/\\346\\226\\207.md"`,
      "deleted file mode 100644",
      "index 9daeafb..0000000",
      `--- "a/\\346\\226\\207.md"`,
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-old",
      `diff --git "a/old-\\344\\270\\255.md" "b/new-\\344\\270\\255.md"`,
      "similarity index 100%",
      `rename from "old-\\344\\270\\255.md"`,
      `rename to "new-\\344\\270\\255.md"`,
    ].join("\n")
    const files = parseGitDiff(diff)

    expect(files.map((file) => [file.from, file.to])).toEqual([
      ["/dev/null", "中.md"],
      ["文.md", "/dev/null"],
      ["old-中.md", "new-中.md"],
    ])
    const json = diffToGitJSONDSL(diff, [])
    expect(json.created_files).toEqual(["中.md"])
    expect(json.deleted_files).toEqual(["文.md"])
  })

  it("decodes a quoted path that Git left UTF-8 in, with core.quotepath off", () => {
    const files = parseGitDiff(modifiedFileDiff(`"%中\\"x\\t.md"`))

    expect(files[0].to).toEqual('中"x\t.md')
  })

  it("leaves a backslash alone in a path that Git did not quote", () => {
    // GitHub's diff is built from the pull request files API, so its paths are never quoted
    const files = parseGitDiff(modifiedFileDiff("%weird\\name.md"))

    expect(files[0].to).toEqual("weird\\name.md")
  })

  it("keeps Git's escaped form of a path that is not UTF-8", () => {
    // "caf\351.md" is café.md in Latin-1
    const files = parseGitDiff(modifiedFileDiff(`"%caf\\351.md"`))

    expect(files[0].to).toEqual("caf\\351.md")
  })
})
