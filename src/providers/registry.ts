import type { ProviderConfig, ProviderKind } from "../config/config.ts"
import type { Cache } from "../core/cache.ts"
import type { Provider } from "./provider.ts"
import { createRedmine } from "./redmine/redmine.ts"

export interface ProviderOptions {
  config: ProviderConfig
  cache: Cache
  onChange?: () => void
  fetch?: typeof fetch
}

/** One factory per kind a config may name. */
const FACTORIES: Record<ProviderKind, (options: ProviderOptions) => Provider> = {
  redmine: createRedmine,
}

export function createProvider(options: ProviderOptions): Provider {
  return FACTORIES[options.config.kind](options)
}
