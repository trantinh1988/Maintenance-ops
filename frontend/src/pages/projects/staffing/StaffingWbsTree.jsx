import { useMemo } from 'react'
import { Tree } from 'antd'
import { buildWbsNumberMap } from '../workspace/buildWbsTree'
import { buildStaffingAntTree } from './staffingUtils'

const StaffingWbsTree = ({ treeData, selectedKey, onSelectTask }) => {
  const wbsNumberMap = useMemo(() => buildWbsNumberMap(treeData), [treeData])
  const antTree = useMemo(
    () => buildStaffingAntTree(treeData, wbsNumberMap),
    [treeData, wbsNumberMap]
  )

  return (
    <div className="staffing-wbs-tree">
      <Tree
        treeData={antTree}
        selectedKeys={selectedKey ? [selectedKey] : []}
        defaultExpandAll
        blockNode
        onSelect={(keys, info) => {
          const node = info.node
          if (node?.selectable && node.entityId) {
            onSelectTask?.(node.entityId, node.key)
          }
        }}
      />
    </div>
  )
}

export default StaffingWbsTree
