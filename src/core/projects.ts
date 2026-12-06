import type { Project } from "./types.ts"

/** A project by key or id, else by name. */
export function findProject(projects: readonly Project[], value: string): Project | null {
  const lower = value.toLowerCase()
  return (
    projects.find((project) => project.key.toLowerCase() === lower || project.id === value) ??
    projects.find((project) => project.name.toLowerCase() === lower) ??
    null
  )
}

/** The ids of a project and all its sub-projects. */
export function projectTree(projects: readonly Project[], value: string): ReadonlySet<string> | null {
  const root = findProject(projects, value)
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
}
