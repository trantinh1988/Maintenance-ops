import { Button, Table } from 'antd'
import { FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons'
import { overdueColumns } from './historyColumns'
import { exportMovementsExcel, exportMovementsPdf } from '../utils/exportMaterials'

const OverdueTab = ({ overdue, overdueTotal }) => (
  <>
    <div className="materials-toolbar">
      <Button
        icon={<FileExcelOutlined />}
        onClick={() => exportMovementsExcel(overdue, 'VatTu_QuaHan')}
      >
        Xuất Excel
      </Button>
      <Button
        icon={<FilePdfOutlined />}
        onClick={() => exportMovementsPdf(overdue, 'CẢNH BÁO VẬT TƯ QUÁ HẠN TRẢ')}
      >
        Xuất PDF
      </Button>
    </div>
    <Table
      className="materials-table"
      rowKey="id"
      columns={overdueColumns}
      dataSource={overdue}
      size="middle"
      pagination={{
        pageSize: 20,
        showSizeChanger: true,
        pageSizeOptions: ['20', '50', '100'],
        showTotal: (total) => `Tổng ${Math.max(total, overdueTotal)} phiếu quá hạn`,
      }}
      sticky={{ offsetHeader: 64 }}
      rowClassName={() => 'materials-row-overdue'}
      locale={{ emptyText: 'Không có phiếu quá hạn' }}
    />
  </>
)

export default OverdueTab
