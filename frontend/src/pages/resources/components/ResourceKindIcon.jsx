import {
  FileExcelOutlined,
  FileImageOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileWordOutlined,
} from '@ant-design/icons'
import { TONE } from '../../../theme'
import { resourceFileKind } from '../constants'

const KIND_ICON = {
  pdf: { Icon: FilePdfOutlined, tone: 'danger' },
  word: { Icon: FileWordOutlined, tone: 'info' },
  excel: { Icon: FileExcelOutlined, tone: 'success' },
  image: { Icon: FileImageOutlined, tone: 'accent' },
  other: { Icon: FileOutlined, tone: 'neutral' },
}

/** Icon theo định dạng file (PDF / Word / Excel / ảnh) — màu phân loại, không phải trạng thái. */
export default function ResourceKindIcon({ name }) {
  const { Icon, tone } = KIND_ICON[resourceFileKind(name)] || KIND_ICON.other
  return <Icon className="res-kind-icon" style={{ color: TONE[tone].color }} />
}
