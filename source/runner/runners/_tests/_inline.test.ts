import { execFileSync } from "child_process"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import * as ts from "typescript"

// Jest can't run a native `import()` without extra Node flags, so the runner gets its own Node process
const script = `
  delete globalThis.exports // \`node -e\` has one, a Dangerfile doesn't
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

  it.each(["dangerfile.mjs", "dangerfile.mts"])(
    "runs a %s which imports danger, from its own folder",
    (filename) => {
      const folder = path.join(dir, "scripts")
      fs.mkdirSync(folder)
      fs.writeFileSync(path.join(folder, "helper.mjs"), `export const text = "from a helper"`)
      fs.writeFileSync(
        path.join(folder, filename),
        `import { warn } from "danger"\nimport { text } from "./helper.mjs"\nwarn(await text)`
      )

      const results = runDangerfile(dir, path.join("scripts", filename))

      expect(results.fails).toEqual([])
      expect(results.warnings).toEqual([{ message: "from a helper" }])
      expect(fs.readdirSync(folder).sort()).toEqual([filename, "helper.mjs"])
    },
    60000
  )

  it("lets a file which the Dangerfile imports use danger", () => {
    const danger = path.join(dir, "node_modules", "danger")
    fs.mkdirSync(danger, { recursive: true })
    const source = fs.readFileSync(path.resolve("source/danger.ts"), "utf8")
    const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5 }
    fs.writeFileSync(path.join(danger, "index.js"), ts.transpileModule(source, { compilerOptions }).outputText)
    fs.writeFileSync(
      path.join(dir, "rule.mjs"),
      `import { danger, warn } from "danger"\nexport const rule = () => warn(typeof danger)`
    )
    fs.writeFileSync(path.join(dir, "dangerfile.mjs"), `import { rule } from "./rule.mjs"\nrule()`)

    const results = runDangerfile(dir, "dangerfile.mjs")

    expect(results.fails).toEqual([])
    expect(results.warnings).toEqual([{ message: "object" }])
  }, 60000)
})

describe("Dangerfiles in a project whose tsconfig has no `module`", () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "danger-"))
    fs.writeFileSync(path.join(dir, "helper.ts"), `export const text: string = "from a helper"`)
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it.each([
    ["dangerfile.ts", `import { text } from "./helper"\nwarn(text)`, { target: "es2020" }],
    ["dangerfile.mts", `import { basename } from "path"\nwarn(basename("/from a helper"))`, { strict: true }],
  ])(
    "runs a %s",
    (filename, dangerfile, compilerOptions) => {
      fs.writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions }))
      fs.writeFileSync(path.join(dir, filename), dangerfile)

      const results = runDangerfile(dir, filename)

      expect(results.fails).toEqual([])
      expect(results.warnings).toEqual([{ message: "from a helper" }])
    },
    60000
  )
})
