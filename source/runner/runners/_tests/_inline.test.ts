import { execFileSync } from "child_process"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"

// Jest can't run a native `import()` without extra Node flags, so the runner gets its own Node process
const script = `
  const { contextForDanger } = require(${JSON.stringify(require.resolve("../../Dangerfile"))})
  const runner = require(${JSON.stringify(require.resolve("../inline"))}).default
  const [filename, output] = process.argv.slice(1)
  runner
    .runDangerfileEnvironment([[filename, false]], undefined, contextForDanger({}))
    .then((results) => require("fs").writeFileSync(output, JSON.stringify(results)))
`

const runDangerfile = (dir: string, filename: string) => {
  const output = path.join(dir, "results.json")
  const args = ["-r", require.resolve("ts-node/register/transpile-only"), "-e", script, "--", filename, output]
  const env = { ...process.env, TS_NODE_PROJECT: path.resolve("tsconfig.json") }
  execFileSync(process.execPath, args, { cwd: dir, env, stdio: "pipe" })
  return JSON.parse(fs.readFileSync(output, "utf8"))
}

describe("ES module Dangerfiles", () => {
  let dir: string

  beforeEach(() => {
    // The `#` makes this fail on every platform when the path isn't turned into a file URL
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "danger #"))
    fs.writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "esnext" } }))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it.each(["dangerfile.mjs", "dangerfile.mts"])(
    "runs a %s",
    (filename) => {
      fs.writeFileSync(path.join(dir, filename), `export default async () => { warn("from an ES module") }`)

      const results = runDangerfile(dir, filename)

      expect(results.fails).toEqual([])
      expect(results.warnings).toEqual([{ message: "from an ES module" }])
    },
    60000
  )
})
