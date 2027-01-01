jest.mock("fs", () => ({
  readFileSync: jest.fn(),
  realpathSync: {},
  existsSync: jest.fn(),
  statSync: jest.fn(),
  stat: jest.fn(),
}))
jest.mock("path", () => {
  const path = jest.requireActual("path")
  return { ...path, resolve: jest.fn(path.resolve) }
})

import { typescriptify, lookupTSConfig, dirContains, babelify } from "../transpiler"
import * as fs from "fs"
import * as path from "path"

describe("typescriptify", () => {
  it("removes the module option in a tsconfig", () => {
    const dangerfile = `import {a} from 'lodash'; a()`
    const fakeTSConfig = {
      compilerOptions: {
        target: "es5",
        module: "es2015",
      },
    }
    ;(fs.existsSync as jest.Mock).mockReturnValueOnce(true)
    const fsMock = fs.readFileSync as jest.Mock
    fsMock.mockImplementationOnce(() => JSON.stringify(fakeTSConfig))

    expect(typescriptify(dangerfile, "/a/b")).not.toContain("import")
  })

  it.each([
    undefined,
    {},
    { compilerOptions: {} },
    { compilerOptions: { target: "es2020" } },
    { compilerOptions: { target: "es2020", moduleResolution: "bundler" } },
  ])("picks the module format when the tsconfig is %j", (tsconfig) => {
    const transpile = (esm: boolean) => {
      if (tsconfig) {
        ;(fs.existsSync as jest.Mock).mockReturnValueOnce(true)
        ;(fs.readFileSync as jest.Mock).mockReturnValueOnce(JSON.stringify(tsconfig))
      }
      return typescriptify(`import {a} from 'lodash'; a()`, "/a/b", esm)
    }

    expect(transpile(false)).toContain("require(")
    expect(transpile(true)).toContain("import ")
  })

  it("keeps import() when the tsconfig has no module option", () => {
    ;(fs.existsSync as jest.Mock).mockReturnValueOnce(true)
    ;(fs.readFileSync as jest.Mock).mockReturnValueOnce(JSON.stringify({ compilerOptions: { target: "es2020" } }))

    expect(typescriptify(`import {a} from 'lodash'; a(import('b'))`, "/a/b")).toContain("import('b')")
  })

  it("keeps ES modules for import.meta when the tsconfig has no module option", () => {
    ;(fs.existsSync as jest.Mock).mockReturnValueOnce(true)
    ;(fs.readFileSync as jest.Mock).mockReturnValueOnce(JSON.stringify({ compilerOptions: { target: "es2020" } }))

    expect(typescriptify(`import {a} from 'lodash'; a(import.meta.url)`, "/a/b")).toContain("import { a }")
  })

  it("keeps commonjs when a comment mentions import.meta", () => {
    expect(typescriptify(`import {a} from 'lodash'; a() // not import.meta`, "/a/b")).toContain("require(")
  })
})

describe("typescriptify with TypeScript 7", () => {
  // TypeScript 7's package root exports only a version; the compiler is reached through `typescript/sync`
  const transpileModule = jest.fn((_content: string, _options: object) => ({ outputText: "transpiled" }))
  const parseJsonConfigFileContent = jest.fn((_json: object, _options: object) => ({ options: {} }))
  const fakeSync = {
    API: class {
      transpileModule = transpileModule
      parseJsonConfigFileContent = parseJsonConfigFileContent
    },
    ModuleKind: { CommonJS: 1, ES2015: 5, ESNext: 99 },
  }

  const setup = (tsconfig?: object, syncFactory: () => unknown = () => fakeSync) => {
    jest.resetModules()
    jest.doMock("typescript", () => ({ version: "7.1.2", versionMajorMinor: "7.1" }))
    jest.doMock("typescript/sync", syncFactory, { virtual: true })
    const transpiler = require("../transpiler")
    const mockedFS = require("fs")
    if (tsconfig) {
      mockedFS.existsSync.mockReturnValueOnce(true)
      mockedFS.readFileSync.mockReturnValueOnce(JSON.stringify(tsconfig))
    }
    return transpiler.typescriptify as typeof typescriptify
  }

  beforeEach(() => {
    transpileModule.mockClear()
    parseJsonConfigFileContent.mockClear()
  })
  afterAll(() => {
    jest.dontMock("typescript")
    jest.dontMock("typescript/sync")
  })

  it("lets TypeScript convert the tsconfig, then forces commonjs output", () => {
    const compilerOptions = { target: "ES2020", module: "esnext", jsx: "react-jsx", strict: true }
    parseJsonConfigFileContent.mockReturnValueOnce({ options: { target: 7, module: 99, jsx: 4, strict: true } })
    const ts7ify = setup({ compilerOptions })

    expect(ts7ify("const a: number = 1", "/a/b")).toBe("transpiled")
    expect(parseJsonConfigFileContent).toHaveBeenCalledWith(
      { compilerOptions, files: [], include: [] },
      { configDirectory: n("/a/b") }
    )
    expect(transpileModule).toHaveBeenCalledWith("const a: number = 1", {
      compilerOptions: { target: 7, module: 1, jsx: 4, strict: true },
    })
  })

  it("emits commonjs without a tsconfig, and es modules for a .mts dangerfile", () => {
    const ts7ify = setup()
    ts7ify("const a = 1", "/a/b")
    ts7ify("const a = 1", "/a/b", true)
    expect(transpileModule.mock.calls[0][1]).toEqual({ compilerOptions: { module: 1 } })
    expect(transpileModule.mock.calls[1][1]).toEqual({ compilerOptions: { module: 5 } })
  })

  it("explains the Node requirement when require(esm) is what failed", () => {
    const ts7ify = setup(undefined, () => {
      throw Object.assign(new Error("require() of ES Module not supported"), { code: "ERR_REQUIRE_ESM" })
    })
    expect(() => ts7ify("const a = 1", "/a/b")).toThrow(/TypeScript 7 needs Node 22.12 or newer/)
  })

  it("reports other load failures without blaming Node", () => {
    const ts7ify = setup(undefined, () => {
      throw new Error("Cannot find module 'typescript/sync'")
    })
    expect(() => ts7ify("const a = 1", "/a/b")).toThrow(
      /Cannot find module 'typescript\/sync'[\s\S]*TypeScript 7.1 and newer/
    )
    expect(() => ts7ify("const a = 1", "/a/b")).not.toThrow(/needs Node/)
  })
})

/** Normalizes path to platform-specific */
function n(p: string) {
  if (path.sep !== "/") {
    return p.split("/").join(path.sep)
  }
  return p
}

describe("lookupTSConfig", () => {
  function setup(cwd: string, configDir: string) {
    cwd = n(cwd)
    configDir = n(configDir)
    // mock path.resolve to be relative to cwd
    const actualPath = jest.requireActual("path") as typeof path
    const resolve = path.resolve as jest.Mock
    resolve.mockImplementation((p: string = "") => actualPath.resolve(cwd, p))

    const existsSync = fs.existsSync as jest.Mock
    const tsconfigPath = path.resolve(path.join(configDir, "tsconfig.json"))
    existsSync.mockImplementation((f: string) => path.resolve(f) === tsconfigPath)
  }

  it("can find in the same folder as dangerfile", () => {
    setup("/a", "/c")
    expect(lookupTSConfig(n("/c"))).toBe(n("/c/tsconfig.json"))
  })

  it("can find in a parent folder", () => {
    setup("/a", "/a/b")
    expect(lookupTSConfig(n("./b/c"))).toBe(n("b/tsconfig.json"))
  })

  it("can find in the working dir", () => {
    setup("/a", "/a")
    expect(lookupTSConfig(n("/c"))).toBe("tsconfig.json")
  })

  it("cannot find in a directory higher than current", () => {
    setup("/a/b", "/a")
    expect(lookupTSConfig(n("/a/b/c"))).toBe(null)
  })
})

describe("dirContains", () => {
  it("identifies what directory contains", () => {
    expect(dirContains(n("/a"), n("/a/b"))).toBe(true)
    expect(dirContains(n("/a/b"), n("/a"))).toBe(false)
    expect(dirContains(n("/a"), n("/a"))).toBe(true)
  })

  if (path.sep === "\\") {
    it("identifies what directory contains on win32", () => {
      expect(dirContains(`c:\\a`, `c:\\a\\b`)).toBe(true)
      expect(dirContains(`c:\\a`, `c:\\a`)).toBe(true)
      expect(dirContains(`c:\\a`, `d:\\a\\b`)).toBe(false)
      expect(dirContains(`c:\\a`, `d:\\a`)).toBe(false)
    })
  }
})

describe("babelify", () => {
  it("does not throw when a filepath is ignored due to babel options, and should return the content unchanged", () => {
    const dangerfile = `import { a } from 'lodash';
a();`

    const actualFs = jest.requireActual("fs") as typeof fs
    const existsSyncMock = fs.existsSync as jest.Mock
    const statSyncMock = fs.statSync as jest.Mock
    existsSyncMock.mockImplementation((path) => path === "/a/b/babel.config.js" || actualFs.existsSync(path))
    statSyncMock.mockImplementation((path) =>
      // browserslist gets called by babelify, and browserslist checks for all imported things to see if they're directories
      path === "/a/b/babel.config.js" ? { isDirectory: () => false } : actualFs.statSync(path)
    )
    jest.mock(
      "/a/b/babel.config.js",
      () => {
        return { ignore: ["/a/b"] }
      },
      { virtual: true }
    )
    const act = () => babelify(dangerfile, "a/b/", [])

    expect(act).not.toThrow()
    expect(act()).toEqual(dangerfile)
  })

  it("loads the Babel config synchronously on Babel 8, where loadOptions needs a callback", () => {
    const transformSync = jest.fn(() => ({ code: "transpiled" }))
    jest.isolateModules(() => {
      jest.doMock("@babel/core", () => ({
        transformSync,
        loadOptions: () => {
          throw new Error("Starting from Babel 8.0.0, the 'loadOptions' function expects a callback.")
        },
        loadOptionsSync: () => ({ plugins: ["from-config"] }),
      }))
      const { babelify: babel8ify } = require("../transpiler")
      expect(babel8ify("const a = 1", "dangerfile.ts", ["extra"])).toEqual("transpiled")
    })
    jest.dontMock("@babel/core")

    expect(transformSync).toHaveBeenCalledWith(
      "const a = 1",
      expect.objectContaining({ plugins: ["extra", "from-config"] })
    )
  })
})
