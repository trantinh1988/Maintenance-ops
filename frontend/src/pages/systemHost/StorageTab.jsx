import { useMemo, useState } from 'react'
import { Alert, Card, Drawer, Empty, Input, Progress, Segmented, Switch, Table, Tooltip, Typography } from 'antd'
import { DatabaseOutlined, FileOutlined, FolderOutlined, TableOutlined } from '@ant-design/icons'
import useIsMobile from '../../hooks/useIsMobile'
import { StatusTag } from '../../components/ui'
import { CHART_SERIES } from '../../theme'
import { formatBytes, formatCount, formatPercent, shareOf } from './hostFormat'
import { buildMenuTree, flattenFolders, flattenTables, pageLabel, sectionOf } from './storageModel'
import { formatTime } from './JobsPanel'

const { Text } = Typography

const DB_COLOR = 'var(--app-primary)'
const FILE_COLOR = CHART_SERIES.construction

const VIEWS = [
  { value: 'menu', label: 'Theo menu', icon: <DatabaseOutlined /> },
  { value: 'tables', label: 'Theo bảng', icon: <TableOutlined /> },
  { value: 'folders', label: 'Theo thư mục', icon: <FolderOutlined /> },
]

const bytesSorter = (field) => (a, b) => (Number(a[field]) || 0) - (Number(b[field]) || 0)

/** Thanh chia Database / File trong một dòng. */
const SplitBar = ({ db, file }) => {
  const total = (Number(db) || 0) + (Number(file) || 0)
  if (!total) return null
  const dbPct = (db / total) * 100
  return (
    <Tooltip title={`Database ${formatBytes(db)} · File ${formatBytes(file)}`}>
      <div className="host-split" aria-hidden>
        <span style={{ width: `${dbPct}%`, background: DB_COLOR }} />
        <span style={{ width: `${100 - dbPct}%`, background: FILE_COLOR }} />
      </div>
    </Tooltip>
  )
}

const ShareCell = ({ value, title }) => {
  if (value == null) return '—'
  return (
    <Tooltip title={title}>
      <Progress
        className="host-share"
        percent={Math.min(100, value)}
        strokeWidth={8}
        format={() => formatPercent(value)}
      />
    </Tooltip>
  )
}

const RowsCell = ({ row }) => (
  <span>
    {row.rows_exact === false ? <Tooltip title="Số ước lượng của InnoDB (bảng lớn, chưa đếm chính xác)">~</Tooltip> : null}
    {formatCount(row.rows)}
  </span>
)

const SharedTag = ({ share }) => (share == null ? null : (
  <Tooltip title="Bảng / thư mục dùng chung nhiều trang — phần của trang này theo tỉ lệ dữ liệu thật">
    <StatusTag tone="neutral">chia {formatPercent(share)}</StatusTag>
  </Tooltip>
))

const OrphanTag = () => (
  <Tooltip title="File còn trên ổ đĩa nhưng không còn bản ghi trong database (đã xóa / khôi phục DB khác)">
    <StatusTag tone="warning">không còn bản ghi</StatusTag>
  </Tooltip>
)

const TableName = ({ row, showMenu = false }) => (
  <div className="host-cell-name">
    <span className="host-mono">{row.name}</span>
    <span className="host-muted">
      {[row.label, showMenu ? row.menu : null].filter(Boolean).join(' · ') || '—'}
      {' '}
      <SharedTag share={row.shared} />
    </span>
  </div>
)

const FolderName = ({ row, showMenu = false }) => (
  <div className="host-cell-name">
    <span className="host-mono">{row.path === '.' ? '(gốc media)' : row.path}</span>
    <span className="host-muted">
      {showMenu ? row.menu : null}
      {' '}
      {row.orphan ? <OrphanTag /> : null}
      <SharedTag share={row.shared} />
    </span>
  </div>
)

const tableColumns = ({ showMenu, dbTotal }) => [
  {
    title: 'Bảng',
    dataIndex: 'name',
    render: (_v, row) => <TableName row={row} showMenu={showMenu} />,
  },
  showMenu ? {
    title: 'Mục',
    dataIndex: 'section',
    width: 150,
    responsive: ['xl'],
    render: (text) => <span className="host-muted">{text}</span>,
  } : null,
  {
    title: 'Bản ghi',
    dataIndex: 'rows',
    align: 'right',
    width: 100,
    sorter: bytesSorter('rows'),
    render: (_v, row) => <RowsCell row={row} />,
  },
  {
    title: 'Dữ liệu',
    dataIndex: 'data_bytes',
    align: 'right',
    width: 100,
    sorter: bytesSorter('data_bytes'),
    render: formatBytes,
  },
  {
    title: 'Chỉ mục',
    dataIndex: 'index_bytes',
    align: 'right',
    width: 100,
    sorter: bytesSorter('index_bytes'),
    render: formatBytes,
  },
  {
    title: <Tooltip title="Vùng trống trong file bảng (DATA_FREE) — thu hồi được bằng OPTIMIZE TABLE, không cộng vào tổng">Trống</Tooltip>,
    dataIndex: 'free_bytes',
    align: 'right',
    width: 90,
    sorter: bytesSorter('free_bytes'),
    render: (value) => (value ? <span className="host-muted">{formatBytes(value)}</span> : '—'),
  },
  {
    title: 'Tổng',
    dataIndex: 'total_bytes',
    align: 'right',
    width: 100,
    sorter: bytesSorter('total_bytes'),
    defaultSortOrder: showMenu ? 'descend' : undefined,
    render: (value) => <strong>{formatBytes(value)}</strong>,
  },
  dbTotal ? {
    title: '% database',
    dataIndex: 'total_bytes',
    key: 'db_share',
    width: 130,
    render: (value) => <ShareCell value={shareOf(value, dbTotal)} title={`trên ${formatBytes(dbTotal)} database`} />,
  } : null,
].filter(Boolean)

const folderColumns = ({ showMenu, fileTotal }) => [
  {
    title: 'Thư mục',
    dataIndex: 'path',
    render: (_v, row) => <FolderName row={row} showMenu={showMenu} />,
  },
  showMenu ? {
    title: 'Mục',
    dataIndex: 'section',
    width: 150,
    responsive: ['xl'],
    render: (text) => <span className="host-muted">{text}</span>,
  } : null,
  {
    title: 'Số file',
    dataIndex: 'files',
    align: 'right',
    width: 90,
    sorter: bytesSorter('files'),
    render: formatCount,
  },
  {
    title: 'Dung lượng',
    dataIndex: 'bytes',
    align: 'right',
    width: 110,
    sorter: bytesSorter('bytes'),
    render: (value) => <strong>{formatBytes(value)}</strong>,
  },
  {
    title: 'TB / file',
    key: 'avg',
    align: 'right',
    width: 100,
    responsive: ['md'],
    render: (_v, row) => (row.files ? formatBytes(row.bytes / row.files) : '—'),
  },
  fileTotal ? {
    title: '% file',
    key: 'file_share',
    width: 130,
    render: (_v, row) => <ShareCell value={shareOf(row.bytes, fileTotal)} title={`trên ${formatBytes(fileTotal)} file`} />,
  } : null,
].filter(Boolean)

/** Drawer chi tiết một trang: từng bảng + từng thư mục. */
const PageDetail = ({ page, onClose, dbTotal, fileTotal }) => {
  const isMobile = useIsMobile()
  if (!page) return null
  const tables = page.tables || []
  const folders = page.folders || []
  const facts = [
    ['Tổng', formatBytes(page.total_bytes)],
    ['Database', `${formatBytes(page.db_bytes)} · ${tables.length} bảng · ${formatCount(page.records)} bản ghi`],
    ['File', `${formatBytes(page.file_bytes)} · ${formatCount(page.files)} file`],
    page.free_bytes ? ['Trống trong bảng', formatBytes(page.free_bytes)] : null,
  ].filter(Boolean)
  return (
    <Drawer
      open
      onClose={onClose}
      width={isMobile ? '100%' : 860}
      title={(
        <div className="host-cell-name">
          <span>{pageLabel(page)}</span>
          <span className="host-muted">{sectionOf(page)}</span>
        </div>
      )}
    >
      {page.note ? <Alert type="info" showIcon message={page.note} style={{ marginBottom: 12 }} /> : null}
      <dl className="host-facts host-facts-inline">
        {facts.map(([label, value]) => (
          <div className="host-fact" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <SplitBar db={page.db_bytes} file={page.file_bytes} />

      <h4 className="host-subtitle"><TableOutlined /> Bảng database ({tables.length})</h4>
      {tables.length ? (
        <Table
          className="host-table"
          rowKey="name"
          size="small"
          columns={tableColumns({ showMenu: false, dbTotal })}
          dataSource={tables}
          pagination={false}
          scroll={{ x: 640 }}
        />
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Trang này không có bảng riêng" />}

      <h4 className="host-subtitle"><FileOutlined /> Thư mục file ({folders.length})</h4>
      {folders.length ? (
        <Table
          className="host-table"
          rowKey={(row, index) => `${row.path}:${row.orphan ? 'o' : 'm'}:${index}`}
          size="small"
          columns={folderColumns({ showMenu: false, fileTotal })}
          dataSource={folders}
          pagination={false}
          scroll={{ x: 520 }}
        />
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có file" />}
    </Drawer>
  )
}

/** Tab Dung lượng: theo menu (cây mục → trang, bấm trang xem chi tiết) / theo bảng / theo thư mục. */
const StorageTab = ({ data, loading, diskTotal }) => {
  const isMobile = useIsMobile()
  const [view, setView] = useState('menu')
  const [query, setQuery] = useState('')
  const [hideEmpty, setHideEmpty] = useState(true)
  const [detailKey, setDetailKey] = useState(null)

  const modules = useMemo(() => (Array.isArray(data?.modules) ? data.modules : []), [data])
  const totals = data?.totals || {}
  const database = data?.database || {}
  const media = data?.media || {}
  const grand = Number(totals.total_bytes) || modules.reduce((sum, row) => sum + (Number(row.total_bytes) || 0), 0)
  const dbTotal = Number(totals.db_bytes) || 0
  const fileTotal = Number(totals.file_bytes) || 0

  const tree = useMemo(
    () => buildMenuTree(modules, data?.sections, { grand, diskTotal, hideEmpty, query }),
    [modules, data?.sections, grand, diskTotal, hideEmpty, query],
  )
  const tables = useMemo(() => flattenTables(modules, query), [modules, query])
  const folders = useMemo(() => flattenFolders(modules, query), [modules, query])
  const detail = detailKey ? modules.find((row) => row.key === detailKey) : null

  const menuColumns = [
    {
      title: 'Menu',
      dataIndex: 'name',
      render: (text, row) => (row.level === 'section' ? (
        <span className="host-strong">{text} <span className="host-muted">· {row.pageCount} trang</span></span>
      ) : (
        <div className="host-cell-name">
          <span>{text}</span>
          {row.note ? <span className="host-muted">{row.note}</span> : null}
        </div>
      )),
    },
    {
      title: 'Bản ghi',
      dataIndex: 'records',
      align: 'right',
      width: 100,
      render: formatCount,
    },
    {
      title: 'Database',
      dataIndex: 'db_bytes',
      align: 'right',
      width: 105,
      render: formatBytes,
    },
    {
      title: 'File',
      dataIndex: 'file_bytes',
      align: 'right',
      width: 120,
      render: (value, row) => (
        <div className="host-cell-num">
          <span>{formatBytes(value)}</span>
          {row.files ? <span className="host-muted">{formatCount(row.files)} file</span> : null}
        </div>
      ),
    },
    {
      title: 'Tổng',
      dataIndex: 'total_bytes',
      align: 'right',
      width: 120,
      render: (value, row) => (
        <div className="host-cell-num">
          <strong>{formatBytes(value)}</strong>
          <SplitBar db={row.db_bytes} file={row.file_bytes} />
        </div>
      ),
    },
    {
      title: '% dữ liệu',
      dataIndex: 'share',
      width: 130,
      render: (value) => <ShareCell value={value} title={`trên ${formatBytes(grand)} dữ liệu ứng dụng`} />,
    },
    {
      title: '% ổ đĩa',
      dataIndex: 'diskShare',
      width: 120,
      render: (value) => <ShareCell value={value} title={diskTotal ? `trên ổ ứng dụng ${formatBytes(diskTotal)}` : ''} />,
    },
  ]

  const summary = [
    { key: 'total', label: 'Dữ liệu ứng dụng', value: formatBytes(grand), sub: `${shareOf(grand, diskTotal) != null ? `${formatPercent(shareOf(grand, diskTotal))} ổ ứng dụng` : '—'}` },
    {
      key: 'db',
      label: `Database${database.engine ? ` (${database.engine})` : ''}`,
      value: formatBytes(dbTotal),
      sub: `Dữ liệu ${formatBytes(database.data_bytes)} · chỉ mục ${formatBytes(database.index_bytes)}`,
      dot: DB_COLOR,
    },
    {
      key: 'file',
      label: 'File đính kèm',
      value: formatBytes(fileTotal),
      sub: `${formatCount(media.files ?? totals.files)} file`,
      dot: FILE_COLOR,
    },
    {
      key: 'records',
      label: 'Bản ghi',
      value: formatCount(totals.records),
      sub: `${formatCount(database.tables ?? totals.tables)} bảng${database.estimated_tables ? ` · ${database.estimated_tables} bảng ước lượng` : ' · đếm chính xác'}`,
    },
    database.free_bytes ? {
      key: 'free',
      label: 'Trống trong bảng',
      value: formatBytes(database.free_bytes),
      sub: 'Thu hồi được bằng OPTIMIZE TABLE',
    } : null,
  ].filter(Boolean)

  return (
    <div className="host-storage">
      <div className="host-summary">
        {summary.map((item) => (
          <div className="host-summary-item" key={item.key}>
            <div className="host-muted">
              {item.dot ? <span className="host-dot" style={{ background: item.dot }} /> : null}
              {item.label}
            </div>
            <div className="host-summary-value">{item.value}</div>
            <div className="host-muted">{item.sub}</div>
          </div>
        ))}
      </div>

      {media.orphan_files ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${formatCount(media.orphan_files)} file (${formatBytes(media.orphan_bytes)}) không còn bản ghi trong database`}
          description="Ảnh hiện trường / tài liệu đã xóa bản ghi nhưng file còn trên ổ. Đang chia vào các trang theo tỉ lệ dữ liệu thật và đánh dấu «không còn bản ghi» trong chi tiết."
        />
      ) : null}

      <Card className="glass" styles={{ body: { padding: isMobile ? 12 : 16 } }}>
        <div className="host-storage-bar">
          <Segmented
            value={view}
            onChange={setView}
            options={VIEWS.map((item) => ({ value: item.value, label: <span>{item.icon} {item.label}</span> }))}
          />
          <Input.Search
            allowClear
            placeholder={view === 'folders' ? 'Tìm thư mục, trang…' : 'Tìm trang, bảng…'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="host-storage-search"
          />
          {view === 'menu' ? (
            <label className="host-switch">
              <Switch size="small" checked={hideEmpty} onChange={setHideEmpty} />
              <span>Ẩn trang không có dữ liệu</span>
            </label>
          ) : null}
        </div>

        {view === 'menu' && (
          tree.length === 0 && !loading ? <Empty description="Chưa có số liệu dung lượng" /> : (
            <Table
              className="host-table host-menu-table"
              rowKey="rowKey"
              size="middle"
              columns={menuColumns}
              dataSource={tree}
              pagination={false}
              loading={loading && !data}
              scroll={{ x: 760 }}
              expandable={{ defaultExpandAllRows: true, expandRowByClick: false, indentSize: 16 }}
              rowClassName={(row) => (row.level === 'section' ? 'host-row-section' : 'host-row-page')}
              onRow={(row) => (row.level === 'page' ? { onClick: () => setDetailKey(row.key) } : {})}
              key={`${hideEmpty}:${query}`}
              summary={() => (tree.length ? (
                <Table.Summary.Row className="host-row-total">
                  <Table.Summary.Cell index={0}>Tổng cộng</Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">{formatCount(totals.records)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right">{formatBytes(dbTotal)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">{formatBytes(fileTotal)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">{formatBytes(grand)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={5}>100%</Table.Summary.Cell>
                  <Table.Summary.Cell index={6}>{formatPercent(shareOf(grand, diskTotal))}</Table.Summary.Cell>
                </Table.Summary.Row>
              ) : null)}
            />
          )
        )}

        {view === 'tables' && (
          <Table
            className="host-table"
            rowKey="rowKey"
            size="middle"
            columns={tableColumns({ showMenu: true, dbTotal })}
            dataSource={tables}
            loading={loading && !data}
            pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
            scroll={{ x: 820 }}
            onRow={(row) => ({ onClick: () => setDetailKey(row.moduleKey) })}
            rowClassName={() => 'host-row-page'}
          />
        )}

        {view === 'folders' && (
          folders.length === 0 && !loading ? <Empty description="Không có file đính kèm" /> : (
            <Table
              className="host-table"
              rowKey="rowKey"
              size="middle"
              columns={folderColumns({ showMenu: true, fileTotal })}
              dataSource={folders}
              loading={loading && !data}
              pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
              scroll={{ x: 640 }}
              onRow={(row) => ({ onClick: () => setDetailKey(row.moduleKey) })}
              rowClassName={() => 'host-row-page'}
            />
          )
        )}

        <div className="host-footnote">
          <Text type="secondary">
            Database = dữ liệu + chỉ mục của từng bảng; mỗi bảng chỉ tính cho một trang, bảng dùng chung
            (tài liệu, ảnh hiện trường) chia theo tỉ lệ thật. File = quét từng file trong thư mục media
            {media.root ? ` (${media.root})` : ''} và file tạm của công cụ PDF.
            {data?.storage_scanned_at ? ` Đo lúc ${formatTime(data.storage_scanned_at)}` : ''}
            {data?.storage_scan_seconds != null ? ` trong ${data.storage_scan_seconds} giây.` : ''}
            {' '}Bấm một dòng để xem chi tiết.
          </Text>
        </div>
      </Card>

      <PageDetail
        page={detail}
        onClose={() => setDetailKey(null)}
        dbTotal={dbTotal}
        fileTotal={fileTotal}
      />
    </div>
  )
}

export default StorageTab
