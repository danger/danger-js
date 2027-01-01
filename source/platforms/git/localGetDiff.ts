import { debug } from "../../debug"
import { spawn } from "child_process"

const d = debug("localGetDiff")
// Explicit prefixes override a user's `diff.noprefix` and `diff.mnemonicPrefix`, which the diff parser can't read.
const prefixArgs = ["--src-prefix=a/", "--dst-prefix=b/"]
const useCommittedDiffArgs = (base: string, head: string) => ["diff", "--no-color", ...prefixArgs, `${base}...${head}`]
const useStagingChanges = () => ["diff", "--no-color", ...prefixArgs, "--staged"]

export const localGetDiff = (base: string, head: string, staging: boolean = false) =>
  new Promise<string>((done) => {
    const args = staging ? useStagingChanges() : useCommittedDiffArgs(base, head)
    const stdout: Buffer[] = []

    const child = spawn("git", args, { env: process.env })
    d("> git", args.join(" "))

    child.stdout.on("data", (chunk) => {
      stdout.push(chunk)
    })

    child.stderr.on("data", (data) => {
      console.error(`Could not get diff from git between ${base} and ${head}`)
      throw new Error(data.toString())
    })

    child.on("close", function (code) {
      if (code === 0) {
        // Decode only once: a chunk can end in the middle of a multi-byte character
        done(Buffer.concat(stdout).toString())
      }
    })
  })
