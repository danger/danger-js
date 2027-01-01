import { Platform } from "../platforms/platform"
import { DangerDSLJSONType } from "../dsl/DangerDSL"
import { CliArgs } from "../dsl/cli-args"
import { CISource } from "../ci_source/ci_source"
import { emptyGitJSON } from "../platforms/github/GitHubGit"
import { CommanderStatic } from "commander"

export const jsonDSLGenerator = async (
  platform: Platform,
  source: CISource,
  program: CommanderStatic
): Promise<DangerDSLJSONType> => {
  const useSimpleDSL = platform.getPlatformReviewSimpleRepresentation && source.useEventDSL

  const gitRequest = useSimpleDSL ? Promise.resolve(emptyGitJSON()) : platform.getPlatformGitRepresentation()

  // Only GitHub shares requests which are still in progress. The other platforms reuse the results
  // (and for Bitbucket Cloud, the access token) of the git requests once those have finished.
  if (platform.name !== "GitHub") {
    await gitRequest
  }

  const getDSLFunc = useSimpleDSL
    ? platform.getPlatformReviewSimpleRepresentation
    : platform.getPlatformReviewDSLRepresentation

  const [git, platformDSL] = await Promise.all([gitRequest, getDSLFunc!()])

  const cliArgs: CliArgs = {
    base: program.base,
    dangerfile: program.dangerfile,
    externalCiProvider: program.externalCiProvider,
    id: program.id,
    textOnly: program.textOnly,
    verbose: program.verbose,
    staging: program.staging,
  }

  const dslPlatformName = jsonDSLPlatformName(platform)

  return {
    git,
    [dslPlatformName]: platformDSL,
    settings: {
      github: {
        accessToken: process.env["DANGER_GITHUB_API_TOKEN"] || process.env["GITHUB_TOKEN"] || "NO_TOKEN",
        additionalHeaders: {},
        baseURL: process.env["DANGER_GITHUB_API_BASE_URL"] || "https://api.github.com",
      },
      cliArgs,
    },
  }
}

const jsonDSLPlatformName = (platform: Platform): string => {
  switch (platform.name) {
    case "BitBucketServer":
      return "bitbucket_server"
    case "BitBucketCloud":
      return "bitbucket_cloud"
    case "GitLab":
      return "gitlab"
    case "GitHub":
      return "github"
    default:
      return platform.name.split(" ").join("_")
  }
}
