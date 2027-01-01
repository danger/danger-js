import { debug } from "../../debug"
import { execFile } from "child_process"

const d = debug("localGetFileAtSHA")

export const localGetFileAtSHA = (path: string, _repo: string | undefined, sha: string) =>
  new Promise<string>((done) => {
    // Use execFile with an argv array (no shell) so that file paths containing
    // shell metacharacters or quotes cannot break out and inject commands.
    const args = ["show", `${sha}:${path}`]
    d(`git ${args.join(" ")}`)

    // Node stops reading at 1 MiB by default, which a lockfile can easily exceed.
    execFile("git", args, { maxBuffer: Infinity }, (err, stdout, _stderr) => {
      if (!err) {
        return done(stdout)
      }

      // `git show` exits 128 for a missing path and a missing commit alike; only a missing commit is an error.
      execFile("git", ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], (commitErr) => {
        if (commitErr) {
          console.error(`Could not get the file ${path} from git at ${sha}`)
          console.error(err)
        } else {
          d(`${path} does not exist at ${sha}`)
        }
        // A file missing at `sha` (created, deleted, or renamed) reads as "", matching `GitHubAPI.getFileContents`.
        done("")
      })
    })
  })
