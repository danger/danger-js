import { diffToGitJSONDSL } from "../diffToGitJSONDSL"

// A removed line that starts with "-- " shows up in a diff as "--- ...", and an added
// line that starts with "++ " shows up as "+++ ...". Neither one is a file header.
const diffWithChange = (hunkHeader: string, change: string) => `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
${hunkHeader}
 /* eslint-disable-next-line no-restricted-imports
${change}
  */
 import { useStore } from "react-redux"
`

describe("diffToGitJSONDSL", () => {
  it("does not list a removed line starting with -- as a modified file", () => {
    const dsl = diffToGitJSONDSL(
      diffWithChange("@@ -1,4 +1,3 @@", "--- we need to use useStore to access to Redux Store"),
      []
    )

    expect(dsl.modified_files).toEqual(["src/a.ts"])
    expect(dsl.created_files).toEqual([])
    expect(dsl.deleted_files).toEqual([])
  })

  it("does not list an added line starting with ++ as a modified file", () => {
    const dsl = diffToGitJSONDSL(
      diffWithChange("@@ -1,3 +1,4 @@", "+++ we need to use useStore to access to Redux Store"),
      []
    )

    expect(dsl.modified_files).toEqual(["src/a.ts"])
    expect(dsl.created_files).toEqual([])
    expect(dsl.deleted_files).toEqual([])
  })
})
