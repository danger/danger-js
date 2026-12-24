import { execFile } from "child_process"

import { gitJSONToGitDSL } from "../gitJSONToGitDSL"
import { localGetFileAtSHA } from "../localGetFileAtSHA"

type ExecFileCallback = (err: Error | null, stdout: string, stderr: string) => void

jest.mock("child_process", () => ({
  __esModule: true,
  execFile: jest.fn((_cmd, _args, _options, callback) => callback(null, "", "")),
}))

it("invokes git via execFile with an argv array (no shell)", async () => {
  await localGetFileAtSHA("src/index.ts", undefined, "abc123")

  expect(execFile).toHaveBeenCalledWith("git", ["show", "abc123:src/index.ts"], expect.anything(), expect.any(Function))
})

it("passes a malicious file path as a single literal argument so it cannot inject commands", async () => {
  // A path crafted to break out of a quoted shell argument and run `touch`
  const evilPath = `x";touch /tmp/pwn;#/file.txt`

  await localGetFileAtSHA(evilPath, undefined, "master")

  // The whole `sha:path` must arrive as one argv entry — never split into a
  // shell command — so the metacharacters are inert.
  expect(execFile).toHaveBeenCalledWith("git", ["show", `master:${evilPath}`], expect.anything(), expect.any(Function))
})

afterEach(() => jest.restoreAllMocks())

it("resolves diffForFile for a file created after the base SHA", async () => {
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined)
  jest.mocked(execFile).mockImplementation(((
    _cmd: string,
    args: string[],
    ...rest: [unknown, ExecFileCallback] | [ExecFileCallback]
  ) => {
    const callback = rest[rest.length - 1] as ExecFileCallback
    if (args[1] === "base:created.txt") {
      callback(new Error("fatal: path 'created.txt' exists on disk, but not in 'base'"), "", "")
    } else {
      callback(null, "new\n", "")
    }
  }) as unknown as typeof execFile)

  const git = gitJSONToGitDSL(
    { modified_files: [], created_files: ["created.txt"], deleted_files: [], commits: [] },
    {
      baseSHA: "base",
      headSHA: "head",
      getFileContents: localGetFileAtSHA,
      getFullDiff: async () =>
        "diff --git a/created.txt b/created.txt\nnew file mode 100644\n--- /dev/null\n+++ b/created.txt\n@@ -0,0 +1 @@\n+new\n",
    }
  )

  const diff = await git.diffForFile("created.txt")

  expect(diff).toMatchObject({ before: "", after: "new\n", added: "+new" })
  expect(execFile).toHaveBeenCalledWith(
    "git",
    ["rev-parse", "--verify", "--quiet", "base^{commit}"],
    expect.any(Function)
  )
  expect(consoleError).not.toHaveBeenCalled()
}, 1000)

it("logs and resolves with an empty string when the commit is missing", async () => {
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined)
  jest.mocked(execFile).mockImplementation(((
    _cmd: string,
    _args: string[],
    ...rest: [unknown, ExecFileCallback] | [ExecFileCallback]
  ) => {
    const callback = rest[rest.length - 1] as ExecFileCallback
    callback(new Error("git failed"), "", "")
  }) as unknown as typeof execFile)

  const contents = await localGetFileAtSHA("a.txt", undefined, "nope")

  expect(contents).toBe("")
  expect(execFile).toHaveBeenCalledWith(
    "git",
    ["rev-parse", "--verify", "--quiet", "nope^{commit}"],
    expect.any(Function)
  )
  expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("Could not get the file a.txt from git at nope"))
}, 1000)

it("reads a file larger than the default output limit of execFile", async () => {
  const size = 2 * 1024 * 1024
  const { execFile: realExecFile } = jest.requireActual<typeof import("child_process")>("child_process")
  jest
    .mocked(execFile)
    .mockImplementation(((_cmd: string, _args: string[], ...rest: [any, any]) =>
      realExecFile(
        process.execPath,
        ["-e", `process.stdout.write("a".repeat(${size}))`],
        ...rest
      )) as unknown as typeof execFile)

  const contents = await localGetFileAtSHA("package-lock.json", undefined, "HEAD")

  expect(contents).toHaveLength(size)
})
