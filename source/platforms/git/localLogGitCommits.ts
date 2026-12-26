import { execFileSync } from "child_process"

const fieldMap = {
  hash: "%H",
  treeHash: "%T",
  abbrevParentHashes: "%P",
  authorName: "%an",
  authorEmail: "%ae",
  authorDate: "%ai",
  committerName: "%cn",
  committerEmail: "%ce",
  committerDate: "%cd",
  subject: "%s",
  message: "%B",
}

export type GitLogOptions = {
  number: number
  branch: string
  fields: ReadonlyArray<Partial<keyof typeof fieldMap>>
}

export type GitLogCommit = {
  hash: string
  treeHash: string
  abbrevParentHashes: string
  authorName: string
  authorEmail: string
  authorDate: string
  committerName: string
  committerEmail: string
  committerDate: string
  subject: string
  message: string
}

const createCommandArguments = (options: GitLogOptions) => {
  // NUL separates fields and records without reserving any text in the message.
  const format = options.fields.map((field) => fieldMap[field]).join("%x00")
  const command = ["log", "-l0", `-n ${options.number}`, "-z", `--format=${format}`]

  // Append branch (revision range) if specified
  if (options.branch) {
    command.push(options.branch)
  }

  return command
}

export const logGitCommits = (options: GitLogOptions) => {
  const { fields } = options
  const commits: GitLogCommit[] = []
  if (!fields.length) {
    return commits
  }

  // Full messages for a range of commits can exceed the default 1 MiB buffer.
  const stdout = execFileSync("git", createCommandArguments(options), { maxBuffer: 16 * 1024 * 1024 })
  const values = stdout.toString().split("\0")
  // The final NUL from -z leaves one empty element.
  for (let i = 0; i < values.length - 1; i += fields.length) {
    const commit = {} as GitLogCommit
    fields.forEach((field, index) => {
      const value = values[i + index]
      commit[field] = field === "message" ? value.replace(/\n$/, "") : value
    })
    commits.push(commit)
  }
  return commits
}
