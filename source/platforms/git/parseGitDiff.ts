import parseDiff from "parse-diff"
import { TextDecoder } from "util"

/**
 * Git writes a path in double quotes, with C-style escapes, when it contains a quote, a backslash,
 * a control character or (with Git's default `core.quotepath`) any non-ASCII character:
 *
 *   diff --git "a/src-\344\270\255\346\226\207.md" "b/src-\344\270\255\346\226\207.md"
 *
 * parse-diff removes the quotes and the a/ and b/ prefixes, but keeps the escapes, so Dangerfiles
 * would see `src-\344\270\255\346\226\207.md` instead of `src-中文.md`. This decodes them.
 *
 * Only paths that Git quoted are decoded. Not every diff comes from Git: on GitHub, Danger builds
 * the diff from the pull request files API, and a backslash in one of those paths is part of the
 * real file name.
 */
export const parseGitDiff = (diff: string): parseDiff.File[] => {
  const files = parseDiff(diff)
  // A quoted path always has at least one escape in it, so without a backslash there is nothing to do
  if (!files.some((file) => file.from?.includes("\\") || file.to?.includes("\\"))) {
    return files
  }

  const quotedPaths = quotedPathsInHeaders(diff)
  const decode = (path: string | undefined) => (path && quotedPaths.has(path) ? decodeGitQuotedPath(path) : path)
  return files.map((file) => ({ ...file, from: decode(file.from), to: decode(file.to) }))
}

// Git's prefixes: a/ and b/ by default, or i/, w/, c/, o/, 1/ and 2/ with diff.mnemonicPrefix
const quotedPathInHeader = /"[abiwco12]\/((?:[^"\\]|\\.)*)"/g
const headerLine = /^(diff --git |--- |\+\+\+ )/

/** The paths Git quoted in the diff's file headers, still escaped, as parse-diff gives them */
const quotedPathsInHeaders = (diff: string): Set<string> => {
  const paths = new Set<string>()
  for (const line of diff.split("\n")) {
    if (!headerLine.test(line)) {
      continue
    }
    quotedPathInHeader.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = quotedPathInHeader.exec(line))) {
      paths.add(match[1])
    }
  }
  return paths
}

const escapeBytes: Record<string, number> = {
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
  "\\": 0x5c,
  '"': 0x22,
}

const utf8 = new TextDecoder("utf-8", { fatal: true })

const decodeGitQuotedPath = (path: string): string => {
  // Iterate by code point: with core.quotepath=false, Git leaves non-ASCII characters unescaped
  const chars = Array.from(path)
  const bytes: number[] = []
  const pushChar = (char: string) => Buffer.from(char, "utf8").forEach((byte) => bytes.push(byte))

  for (let i = 0; i < chars.length; i++) {
    const char = chars[i]
    if (char !== "\\" || i === chars.length - 1) {
      pushChar(char)
      continue
    }

    const escape = chars[++i]
    const escapedByte = escapeBytes[escape]
    if (escapedByte !== undefined) {
      bytes.push(escapedByte)
      continue
    }

    if (!/[0-7]/.test(escape)) {
      pushChar("\\")
      pushChar(escape)
      continue
    }

    let octal = escape
    while (i + 1 < chars.length && octal.length < 3 && /[0-7]/.test(chars[i + 1])) {
      octal += chars[++i]
    }

    const octalByte = parseInt(octal, 8)
    if (octalByte <= 0xff) {
      bytes.push(octalByte)
    } else {
      // Preserve malformed octal escapes instead of silently dropping digits
      pushChar("\\")
      octal.split("").forEach(pushChar)
    }
  }

  try {
    return utf8.decode(Buffer.from(bytes))
  } catch {
    // Not UTF-8, e.g. a Latin-1 file name: keep Git's escaped form rather than turning it into U+FFFD
    return path
  }
}
