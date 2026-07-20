import { Drawer, Button, Table, message, Space } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import api from '../../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'

const ConstructionWorkDocumentsModal = ({
  work,
  documents = [],
  loading = false,
  onClose,
}) => (
  <Drawer
    title={work ? `Tài liệu — ${work.name || work.building_name || 'Hạng mục nhỏ'}` : 'Tài liệu'}
    open={!!work}
    onClose={onClose}
    width="min(720px, 96vw)"
    destroyOnClose
    footer={
      <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onClose}>Đóng</Button>
      </Space>
    }
  >
    <Table
      size="small"
      rowKey="id"
      loading={loading}
      dataSource={documents}
      pagination={documents.length > 10 ? { pageSize: 10 } : false}
      locale={{ emptyText: 'Chưa có tài liệu' }}
      columns={[
        { title: 'Tên file', dataIndex: 'name', ellipsis: true },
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

export default ConstructionWorkDocumentsModal
