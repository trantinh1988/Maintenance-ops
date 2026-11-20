import { Card } from 'antd'
import PdfConvertTool from './pdfConvert'
import './tools.css'

/**
 * Chuyển đổi tài liệu (/resources/pdf-convert) — PDF sang Word / Excel, OCR, dịch.
 * Tách khỏi tab của Công cụ kỹ thuật 2026-11-20 vì dùng thường xuyên; logic giữ ở `pdfConvert/`.
 */
export default function PdfConvertPage() {
  return (
    <Card className="tools-page">
      <PdfConvertTool />
    </Card>
  )
}
