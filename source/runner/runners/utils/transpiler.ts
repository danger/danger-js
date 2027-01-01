import * as fs from "fs"
import * as path from "path"
import JSON5 from "json5"
import { debug } from "../../../debug"

const enum BabelPackagePrefix {
  V7 = "@babel/",
  BEFORE_V7 = "babel-",
}

const disableTranspilation = process.env.DANGER_DISABLE_TRANSPILATION === "true"
const disableTsc = process.env.DANGER_DISABLE_TSC === "true"

let hasNativeTypeScript = false
let hasBabel = false
let hasBabelTypeScript = false
let hasFlow = false
let hasChecked = false
// By default assume Babel 7 is used
let babelPackagePrefix = BabelPackagePrefix.V7

const d = debug("transpiler:setup")

// Yes, lots of linter disables, but I want to support TS/Babel/Neither correctly
export const checkForNodeModules = () => {
  if (disableTranspilation) {
    hasChecked = true
    d("DANGER_DISABLE_TRANSPILATION environment variable has been set to true, skipping transpilation")
    return
  }

  try {
    require.resolve("typescript")
    hasNativeTypeScript = true && !disableTsc
  } catch (e) {
    d("Does not have TypeScript set up")
  }

  const checkForBabel = (prefix: BabelPackagePrefix) => {
    require.resolve(`${prefix}core`)
    babelPackagePrefix = prefix
    hasBabel = true
  }

  try {
    // Check for Babel 7
    checkForBabel(BabelPackagePrefix.V7)
  } catch (e) {
    try {
      // Check for older Babel versions
      checkForBabel(BabelPackagePrefix.BEFORE_V7)
    } catch (e) {
      d("Does not have Babel set up")
    }
  }

  if (hasBabel) {
    require("core-js/stable") // tslint:disable-line
    require("regenerator-runtime/runtime") // tslint:disable-line
    try {
      require.resolve(`${babelPackagePrefix}plugin-transform-typescript`)
      hasBabelTypeScript = true
    } catch (e) {
      d("Does not have Babel 7 TypeScript set up")
    }

    try {
      require.resolve(`${babelPackagePrefix}plugin-transform-flow-strip-types`)
      hasFlow = true
    } catch (e) {
      d("Does not have Flow set up")
    }
  }

  hasChecked = true
}

export const dirContains = (rootDir: string, dir: string): boolean => {
  const relative = path.relative(rootDir, dir)
  // on win32, relative can refer to a different drive
  if (path.isAbsolute(relative)) {
    return false
  }
  return !relative.startsWith("..")
}

// Now that we have a sense of what exists inside the users' node modules

export const lookupTSConfig = (dir: string): string | null => {
  const filename = "tsconfig.json"
  let filepath = path.join(dir, filename)

  if (fs.existsSync(filepath)) {
    return filepath
  }

  const rootDir = path.resolve()
  dir = path.resolve(dir)

  if (rootDir === dir) {
    return null
  }

  // if root dir is disconnected, we only check in the root
  if (!dirContains(rootDir, dir)) {
    filepath = filename
    return fs.existsSync(filepath) ? filepath : null
  }

  dir = path.dirname(dir)
  do {
    filepath = path.join(dir, filename)
    if (fs.existsSync(filepath)) {
      return path.relative(rootDir, filepath)
    }
    dir = path.dirname(dir)
  } while (dirContains(rootDir, dir))

  return null
}

export const typescriptify = (content: string, dir: string, esm: boolean = false): string => {
  const ts = require("typescript")

  const tsConfigPath = lookupTSConfig(dir)
  const tsConfig = tsConfigPath ? JSON5.parse(fs.readFileSync(tsConfigPath, "utf8")) : undefined

  // TypeScript 7 moved the compiler out of the package root: `require("typescript")` only
  // returns a version there. See https://github.com/danger/danger-js/issues/1521
  if (typeof ts.transpileModule !== "function") {
    const configDirectory = path.resolve(tsConfigPath ? path.dirname(tsConfigPath) : dir)
    return typescript7ify(content, tsConfig?.compilerOptions ?? {}, configDirectory, esm)
  }

  // Support custom TSC options, but also fallback to defaults
  const compilerOptions = tsConfig || ts.getDefaultCompilerOptions()
  const result = ts.transpileModule(content, sanitizeTSConfig(ts, compilerOptions, content, esm))
  return result.outputText
}

let typescript7: { api: any; ModuleKind: any } | undefined

/**
 * TypeScript 7's compiler is a native binary, driven over a pipe by the `typescript/sync`
 * client. Spawning it costs ~50ms, so one client is shared for the whole process; the
 * client kills the binary itself when the process exits.
 */
const getTypeScript7 = () => {
  if (typescript7) {
    return typescript7
  }

  let sync: any
  try {
    // An ES module, so this needs Node's require(esm) support. 7.0 only had an "unstable" API with no transpiler.
    sync = require("typescript/sync")
  } catch (e) {
    const version = require("typescript").version
    const code = (e as NodeJS.ErrnoException).code
    const problem = `Danger could not load the compiler API of TypeScript ${version}: ${(e as Error).message}\n`
    const alternatives =
      `Danger supports TypeScript 7.1 and newer, or 6 and older. ` +
      `Alternatively set DANGER_DISABLE_TSC="true" and transpile with Babel.`
    if (code === "ERR_REQUIRE_ESM" || code === "ERR_REQUIRE_ASYNC_MODULE") {
      throw new Error(
        problem +
          `TypeScript 7 needs Node 22.12 or newer (20.19 on the Node 20 line) to transpile a Dangerfile. ` +
          alternatives
      )
    }
    throw new Error(problem + alternatives)
  }

  typescript7 = { api: new sync.API(), ModuleKind: sync.ModuleKind }
  return typescript7
}

const typescript7ify = (content: string, compilerOptions: any, configDirectory: string, esm: boolean): string => {
  const { api, ModuleKind } = getTypeScript7()

  // The API wants enum values rather than the strings used in a tsconfig, so let TypeScript
  // convert them. The empty file list stops it globbing the user's project; only the options matter.
  const parsed = api.parseJsonConfigFileContent({ compilerOptions, files: [], include: [] }, { configDirectory })
  const options = {
    ...parsed.options,
    // The transpiled code runs on vanilla node, so .ts falls back to commonjs and .mts keeps `import`/`export`
    module: esm ? ModuleKind.ES2015 : ModuleKind.CommonJS,
  }

  // No file name, as with older TypeScript: that way `jsx` in the tsconfig makes TypeScript parse JSX
  d("compiling with the TypeScript 7 API, options: %o", options)
  return api.transpileModule(content, { compilerOptions: options }).outputText
}

/** Without a `module` option, the output format depends on the version of TypeScript and on `target` */
const defaultsToESModules = (ts: any, compilerOptions: any): boolean =>
  /^export /m.test(ts.transpileModule("export {}", { compilerOptions }).outputText)

const sanitizeTSConfig = (ts: any, config: any, content: string, esm: boolean) => {
  const compilerOptions = { ...config.compilerOptions }

  // It can make sense to ship TS code with modules
  // for `import`/`export` syntax, but as we're running
  // the transpiled code on vanilla node - it'll need to
  // be used with plain old commonjs
  //
  // @see https://github.com/apollographql/react-apollo/pull/1402#issuecomment-351810274
  //
  if (compilerOptions.module) {
    // .ts files should fall back to commonjs, .mts files must use `import`/`export` syntax
    compilerOptions.module = esm ? "es6" : "commonjs"
  } else if (esm && !defaultsToESModules(ts, compilerOptions)) {
    compilerOptions.module = "es6"
  } else if (!esm && defaultsToESModules(ts, compilerOptions) && !/\bimport\.meta\b/.test(content)) {
    // node16 is commonjs which keeps `import()`. TypeScript before 4.7 doesn't know it and uses its default.
    // A file with `import.meta` only works as an ES module.
    compilerOptions.module = "node16"
    // With "bundler", node16 means ES modules
    delete compilerOptions.moduleResolution
  }

  return { ...config, compilerOptions }
}

export const babelify = (content: string, filename: string, extraPlugins: string[]): string => {
  const babel = require(`${babelPackagePrefix}core`)
  // Since Babel 7, it is recommended to use `transformSync`.
  // For older versions, we fallback to `transform`.
  // @see https://babeljs.io/docs/en/babel-core#transform
  const transformSync = babel.transformSync || babel.transform
  if (!transformSync) {
    return content
  }

  // Babel 8 made `loadOptions` callback-only; its synchronous form, `loadOptionsSync`, exists since 7.8.0.
  const loadOptions = babel.loadOptionsSync ?? babel.loadOptions
  const options = loadOptions?.({ filename }) ?? { plugins: [] }

  const fileOpts = {
    filename,
    filenameRelative: filename,
    sourceMap: false,
    sourceFileName: undefined,
    sourceType: "module",
    plugins: [...extraPlugins, ...options.plugins],
  }

  const result = transformSync(content, fileOpts)
  d("Result from Babel:")
  d(result)
  return result?.code ?? content
}

export default (code: string, filename: string, remoteFile: boolean = false) => {
  if (!hasChecked) {
    checkForNodeModules()
  }

  let filetype: string
  if (remoteFile) {
    d(`Parsing the file from the remote reference ${filename}`)
    let [file, _] = filename.split("@")
    filetype = path.extname(file)
  } else {
    filetype = path.extname(filename)
  }
  const isModule = filename.includes("node_modules")
  if (isModule) {
    return code
  }

  let result = code
  if (hasNativeTypeScript && (filetype.startsWith(".ts") || filetype.startsWith(".mts"))) {
    d("compiling with typescript")
    result = typescriptify(code, path.dirname(filename), filename.endsWith(".mts"))
  } else if (hasBabel && hasBabelTypeScript && filetype.startsWith(".ts")) {
    d("compiling as typescript with babel")
    result = babelify(code, filename, [`${babelPackagePrefix}plugin-transform-typescript`])
  } else if (hasBabel && filetype.startsWith(".js")) {
    d("babelifying as javascript")
    result = babelify(code, filename, hasFlow ? [`${babelPackagePrefix}plugin-transform-flow-strip-types`] : [])
  }

  return result
}
