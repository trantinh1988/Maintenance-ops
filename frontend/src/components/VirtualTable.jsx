/**
 * Virtual Table Component cho Reports (Lịch công tác)
 * 
 * Features:
 * - Virtual scrolling: chỉ render visible rows
 * - Supports Ant Design Table styling
 * - Performance: handle 1000+ rows
 */

import { memo, useMemo } from 'react'
import { FixedSizeList as List } from 'react-window'
import { Table, Empty, Spin } from 'antd'

/**
 * Row wrapper component cho List
 */
const RowComponent = memo(({ index, style, data }) => {
  const { dataSource, columns, rowKey, onRow, loading } = data

  if (index >= dataSource.length) {
    return null
  }

  const record = dataSource[index]
  const key = typeof rowKey === 'function' ? rowKey(record) : record[rowKey]

  // Ant Design cell styling
  const rowProps = onRow ? onRow(record, index) : {}

  return (
    <div style={style} className="virtual-row" {...rowProps}>
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          borderBottom: '1px solid var(--app-border-split)',
        }}
      >
        <tbody>
          <tr>
            {columns.map((col) => (
              <td
                key={col.key || col.dataIndex}
                style={{
                  padding: '8px 12px',
                  borderRight: '1px solid var(--app-border-split)',
                  width: col.width,
                }}
              >
                {col.render
                  ? col.render(record[col.dataIndex], record, index)
                  : record[col.dataIndex]}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
})

RowComponent.displayName = 'RowComponent'

/**
 * Virtual Table Component
 * 
 * Props:
 * - dataSource: array of rows
 * - columns: array of column definitions (same as Ant Table)
 * - rowKey: 'id' or function
 * - height: container height (default 600px)
 * - rowHeight: height per row (default 56px)
 * - loading: show loading spinner
 * - pagination: { current, pageSize, total, onChange }
 * - onRow: function to customize row props
 */
export const VirtualTable = memo(
  ({
    dataSource = [],
    columns = [],
    rowKey = 'key',
    height = 600,
    rowHeight = 56,
    loading = false,
    pagination = null,
    onRow = null,
    scroll = {},
    ...tableProps
  }) => {
    const itemCount = Array.isArray(dataSource) ? dataSource.length : 0

    const itemData = useMemo(
      () => ({
        dataSource: Array.isArray(dataSource) ? dataSource : [],
        columns,
        rowKey,
        onRow,
        loading,
      }),
      [dataSource, columns, rowKey, onRow, loading]
    )

    if (loading && itemCount === 0) {
      return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height }}>
          <Spin size="large" />
        </div>
      )
    }

    if (itemCount === 0) {
      return <Empty description="Không có dữ liệu" style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }} />
    }

    return (
      <div
        style={{
          border: '1px solid var(--app-border-split)',
          borderRadius: '2px',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            backgroundColor: 'var(--app-fill-quaternary)',
          }}
        >
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key || col.dataIndex}
                  style={{
                    padding: '12px 16px',
                    borderRight: '1px solid var(--app-border-split)',
                    borderBottom: '1px solid var(--app-border-split)',
                    width: col.width,
                    fontWeight: 600,
                    textAlign: col.align || 'left',
                  }}
                >
                  {col.title}
                </th>
              ))}
            </tr>
          </thead>
        </table>

        {/* Virtual List */}
        <List
          height={height}
          itemCount={itemCount}
          itemSize={rowHeight}
          width="100%"
          itemData={itemData}
        >
          {RowComponent}
        </List>

        {/* Loading overlay */}
        {loading && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'var(--c-bg-rgba-255-255-255-0-5)',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              zIndex: 10,
            }}
          >
            <Spin />
          </div>
        )}
      </div>
    )
  }
)

VirtualTable.displayName = 'VirtualTable'

export default VirtualTable
