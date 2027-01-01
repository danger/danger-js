import { runDangerfileEnvironment } from "../inline"
import cleanDangerfile from "../utils/cleanDangerfile"

describe("cleaning Dangerfiles", () => {
  it("also handles typescript style imports", () => {
    const before = `
import { danger, fail, markdown, schedule, warn, message, results } from "danger";

import {
  danger,
  fail,
  markdown,
  schedule,
  warn,
  message,
  results,
} from "danger";

import danger = require("danger");

import { danger, warn, fail, message } from 'danger'
import { danger, warn, fail, message } from "danger"
import { danger, warn, fail, message } from "danger";
import danger from "danger"
import danger from 'danger'
import danger from 'danger';
`
    expect(cleanDangerfile(before)).toMatchInlineSnapshot(`
"
// Removed import { danger, fail, markdown, schedule, warn, message, results } from \\"danger\\";

// Removed import {
//   danger,
//   fail,
//   markdown,
//   schedule,
//   warn,
//   message,
//   results,
// } from \\"danger\\";

// Removed import danger = require(\\"danger\\");

// Removed import { danger, warn, fail, message } from 'danger'
// Removed import { danger, warn, fail, message } from \\"danger\\"
// Removed import { danger, warn, fail, message } from \\"danger\\";
// Removed import danger from \\"danger\\"
// Removed import danger from 'danger'
// Removed import danger from 'danger';
"
`)
  })

  it("also handles require style imports", () => {
    const before = `
const { danger, fail, warn } = require('danger');
const fs = require('fs')
const {danger} = require("danger");
const {
  danger,
  fail,
  markdown,
  schedule,
  warn,
  message,
  results,
} = require("danger");
let Danger = require("danger");
var D = require("danger");
`
    expect(cleanDangerfile(before)).toMatchInlineSnapshot(`
"
// Removed require; Original:  const { danger, fail, warn } = require('danger');
const fs = require('fs')
// Removed require; Original:  const {danger} = require(\\"danger\\");
// Removed require; Original:  const {
//   danger,
//   fail,
//   markdown,
//   schedule,
//   warn,
//   message,
//   results,
// } = require(\\"danger\\");
// Removed require; Original:  let Danger = require(\\"danger\\");
// Removed require; Original:  var D = require(\\"danger\\");
"
`)
  })

  it("leaves the statements around the danger require alone", () => {
    const before = `
const fs = require('fs');
var options = { dot: true }
if (options.dot) {
  console.log(options)
}
let { danger: { github } } = require('danger');
const path = require('path')
`
    expect(cleanDangerfile(before)).toEqual(before.replace("let {", "// Removed require; Original:  let {"))
  })

  it.each([
    `const { danger: myDanger, warn = () => {} } = require('danger');`,
    `const { danger: { github: { pr: { user: { login } } } } } = require("danger")`,
    `const {
  danger, // the DSL; see the docs
  message = "none",
} = require("danger")`,
    `const { a: { b: { c: { d: { e: { f: { g } } } } } } } = require('danger')`,
    `const danger = global.danger || require('danger')`,
    `const danger: any =
  require("danger")`,
    `const fs = require('fs'), { danger } = require('danger')`,
    `const one = 1,
  fs = require('fs'),
  { danger } = require('danger');`,
  ])("comments out every line of %s", (statement) => {
    const commented = cleanDangerfile(`foo()\n${statement}\nbar()`).split("\n")

    expect(commented.length).toEqual(statement.split("\n").length + 2)
    expect(commented.slice(1, -1).every((line) => line.startsWith("// "))).toBe(true)
    expect([commented[0], commented[commented.length - 1]]).toEqual(["foo()", "bar()"])
  })

  it.each([`const important = true`, `const helpers = await import("./helpers")`, `import "./setup"`])(
    "does not treat %s as the start of an import of danger",
    (statement) => {
      const before = `${statement}\nconst { danger } = require('danger')`

      expect(cleanDangerfile(before)).toEqual(
        `${statement}\n// Removed require; Original:  const { danger } = require('danger')`
      )
    }
  )

  it("leaves an import above the danger import alone", () => {
    expect(cleanDangerfile(`import "./setup"\nimport { danger } from "danger"`)).toEqual(
      `import "./setup"\n// Removed import { danger } from "danger"`
    )
  })

  it("handles Windows line endings", () => {
    const before = "const fs = require('fs')\r\nconst {\r\n  danger,\r\n} = require('danger')\r\nfs.statSync('a')\r\n"

    expect(cleanDangerfile(before)).toEqual(
      "const fs = require('fs')\r\n// Removed require; Original:  const {\r\n//   danger,\r\n// } = require('danger')\r\nfs.statSync('a')\r\n"
    )
    expect(cleanDangerfile('import {\r\n  danger,\r\n} from "danger"\r\nfoo()')).toEqual(
      '// Removed import {\r\n//   danger,\r\n// } from "danger"\r\nfoo()'
    )
  })

  it("runs a Dangerfile which requires another module before danger", async () => {
    // Jest keeps the runner's globals away from the Dangerfile, so it reports through its default export
    const dangerfile = `
const fs = require('fs')
const { message } = require('danger')
module.exports.default = (report) => report(typeof fs.statSync)
`
    const results = { fails: [], warnings: [], messages: [], markdowns: [] }
    const context: any = { results, fail: jest.fn(), markdown: jest.fn() }
    const report = jest.fn()

    await runDangerfileEnvironment([["dangerfile.js", false]], [dangerfile], context, report)

    expect(context.fail).not.toHaveBeenCalled()
    expect(report).toHaveBeenCalledWith("function")
  })
})
