/**
 * @deprecated Rollup is computed on the backend. Use recalculateProject() from projectApi.js.
 */
import { recalculateProject } from '../api/projectApi'

export const triggerBackendRecalculate = async (projectId) => {
  if (!projectId) return null
  return recalculateProject(projectId)
}

/** @deprecated */
export const collectRollupBackendPatches = () => []

/** @deprecated */
export const applyRollupBackendPatches = async () => {}
