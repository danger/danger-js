// This file represents the module that is exposed as the danger API

import { DangerContext } from "./runner/Dangerfile"

const runtime = global as any as DangerContext

// The runner sets these globals before it evaluates a Dangerfile
if (!runtime.danger || !runtime.schedule) {
  throw `
Hey there, it looks like you're trying to import the danger module. Turns out
that the code you write in a Dangerfile.js is actually a bit of a sneaky hack.

When running Danger, the import or require for Danger is removed before the code
is evaluated. Instead all of the imports are added to the global runtime, so if
you are importing Danger to use one of it's functions - you should instead just
use the global object for the root DSL elements.

There is a thread for discussion here:
  - https://github.com/danger/danger-js/discussions/1153#discussioncomment-10981472
`
}

// Danger removes the import of danger from the Dangerfile itself, but not from the files which it imports. These need
// to be separate named exports: that is how Node finds the names which an ES module can import from CommonJS.
export const schedule = runtime.schedule
export const fail = runtime.fail
export const warn = runtime.warn
export const message = runtime.message
export const markdown = runtime.markdown
export const results = runtime.results
export const danger = runtime.danger
export const peril = runtime.peril
