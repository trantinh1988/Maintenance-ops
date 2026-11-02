import { Button, Upload } from 'antd'
import { CloudUploadOutlined, FileExcelOutlined, FilePdfOutlined, FileWordOutlined } from '@ant-design/icons'
import { TONE } from '../../../../theme'
import { ACCEPT, MAX_MB, MAX_PAGES } from '../pdfConvertModel'

/** Một ô nhận cả 3 loại file; máy chủ đọc file rồi giao diện chỉ hiện tùy chọn hợp với loại đó. */
export default function DropZone({ onPick, maxMb = MAX_MB, maxPages = MAX_PAGES }) {
  return (
    <Upload.Dragger
      className="pdfc-drop"
      accept={ACCEPT}
      multiple={false}
      showUploadList={false}
      beforeUpload={onPick}
    >
      <CloudUploadOutlined className="pdfc-drop-icon" />
      <div className="pdfc-drop-title">Kéo thả file vào đây</div>
      <div className="pdfc-drop-kinds">
        <span><FilePdfOutlined style={{ color: TONE.danger.color }} /> PDF → Word / Excel</span>
        <span><FileWordOutlined style={{ color: TONE.info.color }} /> Word → dịch</span>
        <span><FileExcelOutlined style={{ color: TONE.success.color }} /> Excel → dịch</span>
      </div>
      <Button type="primary" size="large" icon={<CloudUploadOutlined />}>Chọn file</Button>
      <div className="pdfc-drop-note">
        Tối đa {maxMb} MB · PDF tối đa {maxPages} trang · PDF scan được đọc chữ bằng OCR
      </div>
    </Upload.Dragger>
  )
}
