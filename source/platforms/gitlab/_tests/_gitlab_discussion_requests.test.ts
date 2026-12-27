import nock from "nock"
import GitLabAPI from "../GitLabAPI"

describe("GitLab discussion request payloads", () => {
  const host = "https://gitlab.example.com"
  const discussionsPath = "/api/v4/projects/group%2Fproject/merge_requests/123/discussions"
  const body = "Large Danger comment: café 🚀 & ? = + %\n".repeat(1000)
  let api: GitLabAPI

  beforeAll(() => {
    nock.disableNetConnect()
  })

  beforeEach(() => {
    api = new GitLabAPI({ repoSlug: "group/project", pullRequestID: "123" }, { host, token: "fake-token" })
  })

  afterEach(() => {
    nock.cleanAll()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  it("creates a large discussion with text in the JSON body and no query parameters", async () => {
    const response = { id: "discussion-id", notes: [{ id: 456, body }] }
    const scope = nock(host).post(discussionsPath, { body }).reply(201, response)

    await expect(api.createMergeRequestDiscussion(body)).resolves.toEqual(response)
    expect(scope.isDone()).toBe(true)
  })

  it("updates a large discussion note with text in the JSON body and no query parameters", async () => {
    const response = { id: 456, body }
    const scope = nock(host).put(`${discussionsPath}/discussion-id/notes/456`, { body }).reply(200, response)

    await expect(api.updateMergeRequestDiscussionNote("discussion-id", 456, body)).resolves.toEqual(response)
    expect(scope.isDone()).toBe(true)
  })

  it("creates a large inline discussion with text and position in the multipart body", async () => {
    const response = { id: "discussion-id", notes: [{ id: 456, body }] }
    const scope = nock(host)
      .matchHeader("content-type", /multipart\/form-data/)
      .post(discussionsPath, (payload) => {
        const multipart = Buffer.isBuffer(payload) ? payload.toString() : String(payload)
        return (
          multipart.includes('name="body"\r\n\r\n' + body.replace(/\n/g, "\r\n")) &&
          multipart.includes('name="position[position_type]"\r\n\r\ntext') &&
          multipart.includes('name="position[new_path]"\r\n\r\nfile.ts') &&
          multipart.includes('name="position[new_line]"\r\n\r\n10')
        )
      })
      .reply(201, response)

    await expect(
      api.createMergeRequestDiscussion(body, {
        position: {
          positionType: "text",
          baseSha: "base",
          startSha: "start",
          headSha: "head",
          newPath: "file.ts",
          newLine: "10",
        },
      })
    ).resolves.toEqual(response)
    expect(scope.isDone()).toBe(true)
  })

  describe("comment character limit errors", () => {
    const notesPath = "/api/v4/projects/group%2Fproject/merge_requests/123/notes"
    const oversizedBody = "x".repeat(1_000_001)

    it("throws a clear error when creating a note hits GitLab's character limit", async () => {
      nock(host)
        .post(notesPath, { body: oversizedBody })
        .reply(400, { message: "Note is too long (maximum is 1000000 characters)" })

      await expect(api.createMergeRequestNote(oversizedBody)).rejects.toThrow(
        /1000001 characters.*1000000 characters.*Reduce the output/
      )
    })

    it("throws a clear error when updating a note returns a structured limit object", async () => {
      nock(host)
        .put(`${notesPath}/456`, { body: oversizedBody })
        .reply(400, { message: { note: ["is too long (maximum is 500000 characters)"] } })

      await expect(api.updateMergeRequestNote(456, oversizedBody)).rejects.toThrow(
        /1000001 characters.*500000 characters/
      )
    })

    it("throws a clear error when creating a discussion hits HTTP 413", async () => {
      nock(host).post(discussionsPath, { body: oversizedBody }).reply(413, { message: "Payload Too Large" })

      await expect(api.createMergeRequestDiscussion(oversizedBody)).rejects.toThrow(
        /1000001 characters.*1000000 characters/
      )
    })

    it("throws a clear error when updating a discussion note hits the limit", async () => {
      nock(host)
        .put(`${discussionsPath}/discussion-id/notes/456`, { body: oversizedBody })
        .reply(400, { message: "Body is too long (maximum is 1000000 characters)" })

      await expect(api.updateMergeRequestDiscussionNote("discussion-id", 456, oversizedBody)).rejects.toThrow(
        /1000001 characters.*1000000 characters/
      )
    })

    it("does not misreport unrelated 500 errors for large comments", async () => {
      nock(host).post(notesPath, { body: oversizedBody }).reply(500, { message: "Internal Server Error" })

      await expect(api.createMergeRequestNote(oversizedBody)).rejects.toThrow(/Internal Server Error/)
    })
  })
})
