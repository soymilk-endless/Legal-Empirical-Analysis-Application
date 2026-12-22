export const projectDirections = {
  empirical: '法学实证',
  economics: '法经济学',
  ai: '法律人工智能',
} as const
export type ProjectDirection = keyof typeof projectDirections
export const directionKeys = Object.keys(projectDirections) as ProjectDirection[]
export function isDirection(value: unknown): value is ProjectDirection {
  return typeof value === 'string' && Object.hasOwn(projectDirections, value)
}

// Previous projects remain readable without a migration or a write on open.
export function directionName(direction?: ProjectDirection) {
  return projectDirections[direction ?? 'empirical']
}

export function projectWorkbench(direction?: ProjectDirection) {
  return direction === 'ai' ? 'research' : 'report'
}
