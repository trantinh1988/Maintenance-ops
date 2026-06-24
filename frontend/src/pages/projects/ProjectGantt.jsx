import { useEffect, useRef } from 'react'
import GanttPanel from './GanttPanel'

/** @deprecated Use GanttPanel inside ProjectWorkspace */
const ProjectGantt = (props) => {
  const scrollRef = useRef(null)
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [])
  return (
    <GanttPanel
      treeData={[]}
      project={{ start_date: props.projectStart, planned_end_date: props.projectEnd }}
      expandedRowKeys={[]}
      scrollRef={scrollRef}
      onSelectNode={(node) => props.onSelectTask?.(node.raw)}
    />
  )
}

export default ProjectGantt
