import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"

type Env = Record<string, string | undefined>

/**
 * A base directory per the XDG Base Directory spec: the variable when it
 * holds an absolute path, else the default under the home folder. The spec
 * says to ignore relative paths. macOS follows it too, as terminal tools do.
 */
function base(env: Env, variable: string, fallback: string[]): string {
  const value = env[variable]
  if (value && isAbsolute(value)) return value
  return join(env.HOME || homedir(), ...fallback)
}

export interface Paths {
  config: string
  cache: string
  state: string
}

export function pathsOf(env: Env): Paths {
  return {
    config: env.REDLINE_CONFIG || join(base(env, "XDG_CONFIG_HOME", [".config"]), "redline", "config.toml"),
    cache: join(base(env, "XDG_CACHE_HOME", [".cache"]), "redline"),
    state: join(base(env, "XDG_STATE_HOME", [".local", "state"]), "redline"),
  }
}
