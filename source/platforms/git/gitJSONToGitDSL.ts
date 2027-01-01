import * as os from "os"
import parseDiff from "parse-diff"
import includes from "lodash.includes"
import isobject from "lodash.isobject"
import memoize from "lodash.memoize"
import { parseGitDiff } from "./parseGitDiff"

import * as jsonDiff from "fast-json-patch"
import jsonpointer from "jsonpointer"
import JSON5 from "json5"

import micromatch from "micromatch"

import { GitDSL, JSONPatchOperation, GitJSONDSL, StructuredDiff } from "../../dsl/GitDSL"
import chainsmoker from "../../commands/utils/chainsmoker"

/*
 * As Danger JS bootstraps from JSON like all `danger process` commands
 * this file takes the original JSON, and wraps it into a complete DSL with
 * useful functions etc.
 */

export interface GitJSONToGitDSLConfig {
  /** This is used in getFileContents to figure out your repo  */
  repo?: string

  /** Whether to diff only files from the staging area */
  staging?: boolean

  /** The sha things are going into */
  baseSHA: string
  /** The sha which we're merging */
  headSHA: string

  /** A promise which will return the string content of a file at a sha */
  getFileContents: (path: string, repo: string | undefined, sha: string) => Promise<string>
  /** A promise which will return the diff string content for a file between shas */
  getFullDiff?: (base: string, head: string, staging?: boolean) => Promise<string>
  getStructuredDiffForFile?: (base: string, head: string, filename: string) => Promise<GitStructuredDiff>
  /**
   * A promise which will return the number of changed lines per file. For platforms which leave the
   * text of a large diff out of the full diff, but still know how many lines were changed.
   */
  getChangedLineCounts?: () => Promise<Map<string, number>>
}

export type GitStructuredDiff = Pick<parseDiff.File, "chunks" | "from" | "to">[]

export type Changes = parseDiff.Change[]

export const gitJSONToGitDSL = (gitJSONRep: GitJSONDSL, config: GitJSONToGitDSLConfig): GitDSL => {
  const getParsedDiff: ((base: string, head: string) => Promise<GitStructuredDiff>) | null =
    config.getStructuredDiffForFile
      ? null
      : memoize(
          async (base: string, head: string) => parseGitDiff(await config.getFullDiff!(base, head, config.staging)),
          (base: string, head: string) => `${base}...${head}`
        )

  const getBaseAndHeadContents = (filename: string) =>
    Promise.all([
      config.getFileContents(filename, config.repo, config.baseSHA),
      config.getFileContents(filename, config.repo, config.headSHA),
    ])

  /**
   * Takes a filename, and pulls from the PR the two versions of a file
   * where we then pass that off to the rfc6902 JSON patch generator.
   *
   * If you provide the current filename:
   *  - If a file was renamed then you'll see { before: null }
   *
   * @param filename The path of the file
   */
  const JSONPatchForFile = async (filename: string) => {
    // We already have access to the diff, so see if the file is in there
    // if it's not return an empty diff
    if (!gitJSONRep.modified_files.includes(filename)) {
      return null
    }

    // Grab the two files contents.
    const [baseFile, headFile] = await getBaseAndHeadContents(filename)

    // Parse JSON. `fileContents` returns empty string for files that are
    // missing in one of the refs, ie. when the file is created or deleted.
    const baseJSON = baseFile === "" ? {} : JSON5.parse(baseFile)
    const headJSON = headFile === "" ? {} : JSON5.parse(headFile)

    // Tiny bit of hand-waving here around the types. JSONPatchOperation is
    // a simpler version of all operations inside the rfc6902 d.ts. Users
    // of danger wont care that much, so I'm smudging the classes slightly
    // to be ones we can add to the hosted docs.
    return {
      before: baseFile === "" ? null : baseJSON,
      after: headFile === "" ? null : headJSON,
      diff: jsonDiff.compare(baseJSON, headJSON) as JSONPatchOperation[],
    }
  }

  /**
   * Takes a path, generates a JSON patch for it, then parses that into something
   * that's much easier to use inside a "DSL"" like the Dangerfile.
   *
   * @param filename path of the file
   */
  const JSONDiffForFile = async (filename: string) => {
    const patchObject = await JSONPatchForFile(filename)

    if (!patchObject) {
      return {}
    }

    // Thanks to @wtgtybhertgeghgtwtg for getting this started in #175
    // The idea is to loop through all the JSON patches, then pull out the before and after from those changes.

    const { diff: outerDiff, before, after } = patchObject

    // We don't want to show the last root object, as these tend to just go directly
    // to a single value in the patch. This is fine, but not useful when showing a before/after
    const backAStepPaths = outerDiff.map(({ path }) => {
      const pathSteps = path.split("/")
      return pathSteps.length <= 2 ? path : pathSteps.slice(0, pathSteps.length - 1).join("/")
    })

    // The before and after of a path also contain all the changes below that path.
    // Thus we remove each path that is below another path, and we remove duplicate paths.
    // This gives the same result for each order of the keys in the file.
    const uniquePaths = new Set(backAStepPaths)
    const hasEntryAbove = (path: string) => {
      if (path !== "" && uniquePaths.has("")) {
        return true
      }
      for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) {
        if (uniquePaths.has(path.slice(0, i))) {
          return true
        }
      }
      return false
    }
    const entryPaths = Array.from(uniquePaths).filter((path) => !hasEntryAbove(path))

    return entryPaths.reduce((accumulator, backAStepPath) => {
      const diff: any = {
        // If a file is moved/renamed, the file will be in "danger.git.modified_files"
        // JSONPatchForFile will return null for the old file, so we need to check for that
        before: before !== null ? jsonpointer.get(before, backAStepPath) ?? null : null,
        after: after !== null ? jsonpointer.get(after, backAStepPath) ?? null : null,
      }

      const emptyValueOfCounterpart = (other: any) => {
        if (Array.isArray(other)) {
          return []
        } else if (isobject(other)) {
          return {}
        }
        return null
      }

      const beforeValue = diff.before || emptyValueOfCounterpart(diff.after)
      const afterValue = diff.after || emptyValueOfCounterpart(diff.before)

      // If they both are arrays, add some extra metadata about what was
      // added or removed. This makes it really easy to act on specific
      // changes to JSON DSLs

      if (Array.isArray(afterValue) && Array.isArray(beforeValue)) {
        const arrayBefore = beforeValue as any[]
        const arrayAfter = afterValue as any[]

        diff.added = arrayAfter.filter((o) => !includes(arrayBefore, o))
        diff.removed = arrayBefore.filter((o) => !includes(arrayAfter, o))
        // Do the same, but for keys inside an object if they both are objects.
      } else if (isobject(afterValue) && isobject(beforeValue)) {
        const beforeKeys = Object.keys(beforeValue) as string[]
        const afterKeys = Object.keys(afterValue) as string[]
        diff.added = afterKeys.filter((o) => !includes(beforeKeys, o))
        diff.removed = beforeKeys.filter((o) => !includes(afterKeys, o))
      }

      jsonpointer.set(accumulator, backAStepPath, diff)
      return accumulator
    }, Object.create(null))
  }

  const linesOfCode = async (pattern?: string) => {
    const isPatternMatch = (path: string) => pattern === undefined || micromatch.isMatch(path, pattern)

    const [createdFilesDiffs, modifiedFilesDiffs, deletedFilesDiffs] = await Promise.all([
      Promise.all(gitJSONRep.created_files.filter(isPatternMatch).map((path) => changedTextForFile(path))),
      Promise.all(gitJSONRep.modified_files.filter(isPatternMatch).map((path) => changedTextForFile(path))),
      Promise.all(gitJSONRep.deleted_files.filter(isPatternMatch).map((path) => changedTextForFile(path))),
    ])

    let additions = createdFilesDiffs
      .map((diff) => (!diff ? 0 : diff.added === "" ? 0 : diff.added.split("\n").length))
      .reduce((mem, value) => mem + value, 0)
    let deletions = deletedFilesDiffs
      .map((diff) => (!diff ? 0 : diff.removed === "" ? 0 : diff.removed.split("\n").length))
      .reduce((mem, value) => mem + value, 0)
    const modifiedLines = modifiedFilesDiffs.map((diff) => [
      !diff ? 0 : diff.added === "" ? 0 : diff.added.split("\n").length,
      !diff ? 0 : diff.removed === "" ? 0 : diff.removed.split("\n").length,
    ])

    additions = modifiedLines.reduce((mem, value) => mem + value[0], additions)
    deletions = modifiedLines.reduce((mem, value) => mem + value[1], deletions)

    const paths = [...gitJSONRep.created_files, ...gitJSONRep.modified_files, ...gitJSONRep.deleted_files]
    const diffs = [...createdFilesDiffs, ...modifiedFilesDiffs, ...deletedFilesDiffs]
    const pathsWithoutDiff = paths.filter(isPatternMatch).filter((_, index) => !diffs[index]?.diff)

    return additions + deletions + (await changedLinesWithoutDiff(pathsWithoutDiff))
  }

  const getChangedLineCounts = config.getChangedLineCounts && memoize(config.getChangedLineCounts)

  /**
   * Counts the changed lines of files which have no text in the diff, like a large deleted lockfile on GitHub.
   */
  const changedLinesWithoutDiff = async (paths: string[]) => {
    if (!getChangedLineCounts || paths.length === 0) {
      return 0
    }

    const counts = await getChangedLineCounts()
    return paths.reduce((sum, path) => sum + (counts.get(path) ?? 0), 0)
  }

  const byType =
    (t: string) =>
    ({ type }: { type: string }) =>
      type === t
  const getContent = ({ content }: { content: string }) => content
  const copyChunks = (chunks: parseDiff.Chunk[]) =>
    chunks.map((chunk) => ({ ...chunk, changes: chunk.changes.map((change) => ({ ...change })) }))

  /**
   * Gets the git-style diff for a single file.
   *
   * @param filename File path for the diff
   */
  const structuredDiffForFile = async (filename: string): Promise<StructuredDiff | null> => {
    let fileDiffs: GitStructuredDiff

    if (config.getStructuredDiffForFile) {
      fileDiffs = await config.getStructuredDiffForFile(config.baseSHA, config.headSHA, filename)
    } else {
      fileDiffs = await getParsedDiff!(config.baseSHA, config.headSHA)
    }
    const structuredDiff = fileDiffs.find((diff) => diff.from === filename || diff.to === filename)
    if (structuredDiff !== undefined && structuredDiff.chunks !== undefined) {
      return {
        // The parsed diff is shared between calls, so return a copy that a Dangerfile can safely change.
        chunks: getParsedDiff ? copyChunks(structuredDiff.chunks) : structuredDiff.chunks,
        // '/dev/null' will be in the 'from' path if the file is new.
        fromPath: structuredDiff.from === "/dev/null" ? undefined : structuredDiff.from,
      }
    } else {
      return null
    }
  }

  /**
   * Gets the changed lines of a single file, without the contents of the file.
   *
   * @param filename File path for the diff
   */
  const changedTextForFile = async (filename: string) => {
    const structuredDiff = await structuredDiffForFile(filename)

    if (!structuredDiff) {
      return null
    }

    const allLines = structuredDiff.chunks
      .map((c: { changes: Changes }) => c.changes)
      .reduce((a: Changes, b: Changes) => a.concat(b), [])

    return {
      diff: allLines.map(getContent).join(os.EOL),

      added: allLines.filter(byType("add")).map(getContent).join(os.EOL),

      removed: allLines.filter(byType("del")).map(getContent).join(os.EOL),
    }
  }

  /**
   * Gets the git-style diff for a single file.
   *
   * @param filename File path for the diff
   */
  const diffForFile = async (filename: string) => {
    const changedText = await changedTextForFile(filename)

    if (!changedText) {
      return null
    }

    const [before, after] = await getBaseAndHeadContents(filename)
    return { before, after, ...changedText }
  }

  return {
    base: config.baseSHA,
    head: config.headSHA,
    fileMatch: chainsmoker({
      modified: gitJSONRep.modified_files,
      created: gitJSONRep.created_files,
      deleted: gitJSONRep.deleted_files,
      edited: gitJSONRep.modified_files.concat(gitJSONRep.created_files),
    }),
    modified_files: gitJSONRep.modified_files,
    created_files: gitJSONRep.created_files,
    deleted_files: gitJSONRep.deleted_files,
    commits: gitJSONRep.commits,
    diffForFile,
    structuredDiffForFile,
    JSONPatchForFile,
    JSONDiffForFile,
    linesOfCode,
  }
}
