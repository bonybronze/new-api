export type RoutingMode = 'value' | 'presence'

export type RoutingTarget =
  | { group: string; node?: never }
  | { group?: never; node: RoutingNode }

export type RoutingNode = {
  parameter: string
  mode: RoutingMode
  legacy_source?: boolean
  routes?: { values: string[]; target: RoutingTarget }[]
  default?: RoutingTarget
  present?: RoutingTarget
  absent?: RoutingTarget
}

export type LegacyPresence = {
  parameter: string
  present_group: string
  absent_group: string
}

export const maxRoutingDepth = 8
export const maxRoutingNodes = 256

export function isParameterPath(path: string): boolean {
  return /^[A-Za-z0-9_-]+(?:\[\])?(?:\.[A-Za-z0-9_-]+(?:\[\])?)*$/.test(
    path.trim()
  )
}

export function createRoutingNode(
  group: string,
  parameter = 'model'
): RoutingNode {
  return { parameter, mode: 'value', routes: [], default: { group } }
}

export function upgradeLegacyRouting(
  parameter: string,
  routes: { values: string[]; group: string; presence?: LegacyPresence }[],
  defaultGroup: string,
  defaultPresence?: LegacyPresence
): RoutingNode {
  const toTarget = (group: string, presence?: LegacyPresence): RoutingTarget =>
    presence
      ? {
          node: {
            parameter: presence.parameter,
            mode: 'presence',
            legacy_source: true,
            present: { group: presence.present_group },
            absent: { group: presence.absent_group },
          },
        }
      : { group }
  return {
    parameter,
    mode: 'value',
    legacy_source: true,
    routes: routes.map((route) => ({
      values: route.values,
      target: toTarget(route.group, route.presence),
    })),
    default: toTarget(defaultGroup, defaultPresence),
  }
}

export function validateRouting(
  root: RoutingNode,
  groupNames: string[]
): boolean {
  let count = 0
  const groups = new Set(groupNames)
  const validTarget = (
    target: RoutingTarget | undefined,
    depth: number
  ): boolean => {
    if (!target) return false
    if (target.node) return validNode(target.node, depth + 1)
    return ++count <= maxRoutingNodes && groups.has(target.group)
  }
  const validNode = (node: RoutingNode, depth: number): boolean => {
    if (++count > maxRoutingNodes || depth > maxRoutingDepth) return false
    if (node.parameter !== node.parameter.trim()) return false
    if (node.legacy_source && node.mode === 'value') {
      if (!node.parameter.trim()) return false
    } else if (!isParameterPath(node.parameter)) {
      return false
    }
    if (node.mode === 'presence') {
      return validTarget(node.present, depth) && validTarget(node.absent, depth)
    }
    const values = new Set<string>()
    for (const route of node.routes ?? []) {
      if (!route.values.length || !validTarget(route.target, depth)) {
        return false
      }
      for (const label of route.values) {
        const value = label.trim()
        if (!value || values.has(value)) return false
        values.add(value)
      }
    }
    return validTarget(node.default, depth)
  }
  return validNode(root, 1)
}
