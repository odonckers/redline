import { createHash } from "node:crypto"
import { join } from "node:path"
import type { Config, ProviderConfig } from "../config/config.ts"
import type { Provider } from "../providers/provider.ts"
import { createRedmine } from "../providers/redmine/redmine.ts"
import { createCache } from "./cache.ts"
import { type Filter, type MatchContext, matchItem, matchText, type Query } from "./query.ts"
import type { Item, Project, ProviderName } from "./types.ts"

/** A configured provider: ready, or why it isn't. */
export type Slot =
  | { name: ProviderName; ready: true; provider: Provider; config: ProviderConfig }
  | { name: ProviderName; ready: false; problem: string; config: ProviderConfig }

export interface Results {
  items: Item[]
  next: string | null
  total: number | null
  /** Some terms were applied to loaded pages only, so items on later pages may be missing. */
  approximate: boolean
  at: number
}

export interface WorkspaceOptions {
  cacheDir: string | null
  onChange?: () => void
  onWarning?: (message: string) => void
  fetch?: typeof fetch
}

function contextOf(me: string | null, projects: readonly Project[]): MatchContext {
  return {
    me,
    projectTree(value) {
      const lower = value.toLowerCase()
      const root = projects.find((project) => project.key.toLowerCase() === lower || project.id === value || project.name.toLowerCase() === lower)
      if (!root) return null
      const ids = new Set([root.id])
      for (let grew = true; grew; ) {
        grew = false
        for (const project of projects) {
          if (project.parentId !== null && ids.has(project.parentId) && !ids.has(project.id)) {
            ids.add(project.id)
            grew = true
          }
        }
      }
      return ids
    },
  }
}

/** Every configured provider, and running a query on one of them. */
export function createWorkspace(config: Config, options: WorkspaceOptions) {
  const slots: Slot[] = config.providers.map((providerConfig) => {
    if (providerConfig.problem) {
      return { name: providerConfig.name, ready: false, problem: providerConfig.problem, config: providerConfig }
    }
    // One folder per server and account, so a changed url or token never reads another's answers.
    const account = createHash("sha256").update(`${providerConfig.url.origin}\n${providerConfig.token}`).digest("hex").slice(0, 12)
    const cache = createCache(
      options.cacheDir === null ? null : join(options.cacheDir, `${providerConfig.name}-${account}`),
      options.onWarning ?? (() => {}),
    )
    const provider = createRedmine({
      config: providerConfig,
      cache,
      ...(options.onChange ? { onChange: options.onChange } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    })
    return { name: providerConfig.name, ready: true, provider, config: providerConfig }
  })

  function provider(name: ProviderName): Provider | null {
    const slot = slots.find((candidate) => candidate.name === name)
    return slot?.ready ? slot.provider : null
  }

  async function matchContext(target: Provider, residual: readonly Filter[]): Promise<MatchContext> {
    const needsMe = residual.some((filter) => filter.value === "me")
    const needsProjects = residual.some((filter) => filter.field === "project")
    const me = needsMe ? (await target.me()).id : null
    const projects: Project[] = needsProjects ? await target.projects() : []
    return contextOf(me, projects)
  }

  return {
    slots,
    provider,

    /**
     * One page of a query on one provider. Terms the tracker couldn't run
     * are applied here, to this page.
     */
    async search(
      name: ProviderName,
      query: Query,
      cursor: string | null,
      more: { reload?: boolean; onUpdate?: (results: Results) => void } = {},
    ): Promise<Results> {
      const target = provider(name)
      if (!target) throw new Error(`Provider ${name} isn't ready.`)
      const finish = async (result: Awaited<ReturnType<Provider["list"]>>): Promise<Results> => {
        const context = await matchContext(target, result.residual)
        const textLocal = !result.textRemote && query.text !== ""
        const items = result.page.items.filter(
          (item) => matchItem(result.residual, item, context) && (!textLocal || matchText(query.text, item)),
        )
        return {
          items,
          next: result.page.next,
          total: result.residual.length === 0 && !textLocal ? result.page.total : null,
          approximate: result.residual.length > 0 || textLocal,
          at: result.at,
        }
      }
      const onUpdate = more.onUpdate
      const result = await target.list({
        query,
        cursor,
        ...(more.reload ? { reload: true } : {}),
        ...(onUpdate ? { onUpdate: (fresh) => void finish(fresh).then(onUpdate, () => {}) } : {}),
      })
      return finish(result)
    },
  }
}

export type Workspace = ReturnType<typeof createWorkspace>
