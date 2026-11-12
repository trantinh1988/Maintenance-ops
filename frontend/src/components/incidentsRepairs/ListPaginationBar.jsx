import { Button, Select, Space } from 'antd'

const ListPaginationBar = ({
  totalCount,
  current,
  pageSize,
  totalPages,
  onPrev,
  onNext,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  emptyLabel = 'Không có dữ liệu',
  noun = 'bản ghi',
  showPageSize = true,
}) => {
  const start = totalCount === 0 ? 0 : (current - 1) * pageSize + 1
  const end = totalCount === 0 ? 0 : Math.min(current * pageSize, totalCount)

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 16,
        marginTop: 16,
        flexWrap: 'wrap',
      }}
    >
      <span style={{ color: 'var(--app-text-65)' }}>
        {totalCount === 0 ? emptyLabel : `${start}-${end} của ${totalCount} ${noun}`}
      </span>
      {showPageSize && (
        <Space>
          <span style={{ color: 'var(--app-text-45)', fontSize: 14 }}>Hiển thị:</span>
          <Select
            value={pageSize}
            onChange={(size) => onPageSizeChange(Number(size))}
            getPopupContainer={(node) => node?.parentElement || document.body}
            options={pageSizeOptions.map((size) => ({ value: size, label: `${size} / trang` }))}
            style={{ width: 120 }}
          />
        </Space>
      )}
      <Space>
        <Button size="small" disabled={current <= 1 || totalCount === 0} onClick={onPrev}>
          Trước
        </Button>
        <span style={{ fontSize: 14 }}>
          Trang {current} / {totalPages}
        </span>
        <Button size="small" disabled={current >= totalPages || totalCount === 0} onClick={onNext}>
          Sau
        </Button>
      </Space>
    </div>
  )
}

export default ListPaginationBar
