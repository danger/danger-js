import { Env, CISource } from "../ci_source"
import { ensureEnvKeysExist, ensureEnvKeysAreInt } from "../ci_source_helpers"

/**
 * ### CI Setup
 *
 * Add a "Custom Script" step to your Appcircle build workflow, after the step that installs
 * your dependencies, which runs Danger:
 *
 *   ```sh
 *   yarn danger ci
 *   ```
 *
 * Danger only reports on builds that Appcircle starts for a pull or merge request, so make sure
 * your build configuration has pull request triggers enabled.
 * See the Appcircle documentation [here](https://docs.appcircle.io/build/build-process-management/build-manually-or-with-triggers)
 *
 * ### Token Setup
 *
 * Add the access token (for GitHub `DANGER_GITHUB_API_TOKEN`) to an environment variable group,
 * and select that group in your build configuration.
 * See the Appcircle documentation [here](https://docs.appcircle.io/environment-variables/managing-variables)
 *
 * Environment Variables Documented: https://docs.appcircle.io/environment-variables/appcircle-specific-environment-variables
 */
export class Appcircle implements CISource {
  constructor(private readonly env: Env) {}

  get name(): string {
    return "Appcircle"
  }

  get isCI(): boolean {
    return ensureEnvKeysExist(this.env, ["AC_APPCIRCLE"]) && this.env.AC_APPCIRCLE.toLowerCase() === "true"
  }

  get isPR(): boolean {
    const mustHave = ["AC_GIT_PR", "AC_GIT_URL"]
    const mustBeInts = ["AC_PULL_NUMBER"]
    return (
      ensureEnvKeysExist(this.env, mustHave) &&
      ensureEnvKeysAreInt(this.env, mustBeInts) &&
      this.env.AC_GIT_PR.toLowerCase() === "true"
    )
  }

  get pullRequestID(): string {
    return this.env.AC_PULL_NUMBER
  }

  get repoSlug(): string {
    // Supports https://host/owner/repo.git, ssh://git@host:port/owner/repo.git and git@host:owner/repo.git,
    // including nested GitLab groups (group/subgroup/repo).
    const url = this.env.AC_GIT_URL.trim()
      .replace(/\/+$/, "")
      .replace(/\.git$/, "")

    const scpLike = url.match(/^[^/@]+@[^:/]+:(.+)$/)
    if (scpLike) {
      return scpLike[1].replace(/^\/+/, "")
    }

    const withProtocol = url.match(/^[a-z][a-z0-9+.-]*:\/\/[^/]+\/(.+)$/i)
    if (withProtocol) {
      return withProtocol[1]
    }

    return url
  }

  get commitHash(): string {
    return this.env.AC_GIT_COMMIT
  }
}
