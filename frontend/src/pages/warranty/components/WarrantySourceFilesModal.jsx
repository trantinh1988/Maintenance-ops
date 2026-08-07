import { useEffect, useState } from 'react'
import { Button, Drawer, Space, Table, Tag, message } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import api, { getAllPaginatedData } from '../../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'

function getSourceMeta(warrantyProject) {
  if (warrantyProject?.source_project_id) {
    return {
      type: 'project',
      id: warrantyProject.source_project_id,
      label: 'Quản lý dự án',
      color: 'blue',
    }
  }
  if (warrantyProject?.source_construction_work_id) {
    return {
      type: 'construction',
      id: warrantyProject.source_construction_work_id,
      label: 'Hạng mục nhỏ',
      color: 'cyan',
    }
  }
  return null
}

const WarrantySourceFilesModal = ({ warrantyProject, open, onClose }) => {
  const [loading, setLoading] = useState(false)
  const [documents, setDocuments] = useState([])
  const source = getSourceMeta(warrantyProject)

  useEffect(() => {
    const meta = getSourceMeta(warrantyProject)
    if (!open || !warrantyProject || !meta) {
      setDocuments([])
      return undefined
    }

    let cancelled = false
    ;(async () => {
      setLoading(true)
      setDocuments([])
      try {
        let docs = []
        if (meta.type === 'project') {
          docs = await getAllPaginatedData(
            '/project-files/',
            { project: meta.id },
            { maxPages: 20 },
          )
          docs = docs.map((doc) => ({
            ...doc,
            doc_type: 'file',
            _downloadEndpoint: 'project-files',
            _sourceLabel: 'Dự án',
          }))
        } else {
          docs = await getAllPaginatedData(
            '/construction-work-files/',
            { construction_work: meta.id },
            { maxPages: 20 },
          )
          docs = docs.map((doc) => ({
            ...doc,
            doc_type: 'file',
            _downloadEndpoint: 'construction-work-files',
            _sourceLabel: 'Hạng mục nhỏ',
          }))
        }
        if (!cancelled) setDocuments(docs)
      } catch {
        if (!cancelled) {
          message.error('Không tải được tài liệu từ nguồn')
          setDocuments([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    open,
    warrantyProject?.id,
    warrantyProject?.source_project_id,
    warrantyProject?.source_construction_work_id,
  ])

  const titleCode = warrantyProject?.code || warrantyProject?.name || ''

  return (
    <Drawer
      title={titleCode ? `Tài liệu — ${titleCode}` : 'Tài liệu nguồn'}
      open={open}
      onClose={onClose}
      width="min(720px, 96vw)"
      destroyOnClose
      className="mnt-form-drawer"
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
        </Space>
      }
    >
      {source ? (
        <Tag color={source.color} icon={<LinkOutlined />} style={{ marginBottom: 12 }}>
          Nhận từ {source.label}
        </Tag>
      ) : (
        <Tag style={{ marginBottom: 12 }}>Không có nguồn đính kèm</Tag>
      )}

      <Table
        size="small"
        rowKey="id"
        loading={loading}
        dataSource={documents}
        pagination={documents.length > 10 ? { pageSize: 10 } : false}
        locale={{
          emptyText: source
            ? 'Nguồn chưa có tài liệu đính kèm'
            : 'Công trình tạo tay — không có file từ dự án / hạng mục nhỏ',
        }}
        columns={[
          { title: 'Tên file', dataIndex: 'name', ellipsis: true },
          {
            title: 'Nguồn',
            dataIndex: '_sourceLabel',
            width: 120,
            render: (text) => text || '—',
          },
          {
            title: 'Người upload',
            dataIndex: 'uploaded_by_name',
            width: 140,
            ellipsis: true,
            render: (text) => text || '—',
          },
          {
            title: 'Mở',
            width: 80,
            render: (_, row) =>
              canOpenProjectDocument(row) ? (
                <Button
                  type="link"
                  size="small"
                  icon={<LinkOutlined />}
                  style={{ padding: 0 }}
                  onClick={() => openProjectDocument(row, api, message)}
                >
                  Mở
                </Button>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </Drawer>
  )
}

export default WarrantySourceFilesModal
