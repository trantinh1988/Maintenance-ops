import { Modal, Button, Table, message } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import api from '../../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'

const ConstructionWorkDocumentsModal = ({
  work,
  documents = [],
  loading = false,
  onClose,
}) => (
  <Modal
    title={work ? `Tài liệu — ${work.name || work.building_name || 'Hạng mục nhỏ'}` : 'Tài liệu'}
    open={!!work}
    onCancel={onClose}
    footer={[
      <Button key="close" onClick={onClose}>
        Đóng
      </Button>,
    ]}
    width={720}
    destroyOnClose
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
  </Modal>
)

export default ConstructionWorkDocumentsModal
