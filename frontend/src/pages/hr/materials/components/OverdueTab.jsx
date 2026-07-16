import { Button, Table } from 'antd'
import { FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { overdueColumns } from './historyColumns'
import { exportMovementsExcel, exportMovementsPdf } from '../utils/exportMaterials'
import OverdueCardList from './mobile/OverdueCardList'

const OverdueTab = ({ overdue, overdueTotal }) => {
  const isMobile = useIsMobile()

  return (
    <>
      <div className={`materials-toolbar${isMobile ? ' materials-toolbar--mobile' : ''}`}>
        <Button
          icon={<FileExcelOutlined />}
          onClick={() => exportMovementsExcel(overdue, 'VatTu_QuaHan')}
        >
          {isMobile ? 'Excel' : 'Xuất Excel'}
        </Button>
        <Button
          icon={<FilePdfOutlined />}
          onClick={() => exportMovementsPdf(overdue, 'CẢNH BÁO VẬT TƯ QUÁ HẠN TRẢ')}
        >
          {isMobile ? 'PDF' : 'Xuất PDF'}
        </Button>
      </div>
      {isMobile ? (
        <OverdueCardList overdue={overdue} overdueTotal={overdueTotal} />
      ) : (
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
      )}
    </>
  )
}

export default OverdueTab
