# Hướng dẫn thêm Logo vào tất cả các Form Report

## Đã hoàn thành

✅ **Reports.jsx** - Đã cập nhật
✅ **MaintenanceHistory.jsx** - Đã cập nhật

## Các file cần cập nhật

Các file sau đây cần được cập nhật để thêm logo:

1. **Incidents.jsx** - Export PDF sự cố
2. **Assignments.jsx** - Export PDF phân công
3. **Equipment.jsx** - Export PDF thiết bị
4. **Maintenance.jsx** - Export PDF bảo trì (nhiều hàm)
5. **Repairs.jsx** - Export PDF sửa chữa
6. **SystemDetails.jsx** - Export PDF chi tiết hệ thống
7. **ConstructionWork.jsx** - Export PDF công việc thi công (nếu có)

## Cách cập nhật

### Bước 1: Import utility functions

Thêm vào đầu file (sau các import khác):

```javascript
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
```

### Bước 2: Tìm hàm export PDF

Tìm hàm có dạng:
```javascript
const handleExportPDF = () => {
  const printWindow = window.open('', '_blank')
  const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
  const hotline = '028 6264 8569'
  
  printWindow.document.write(`
    ...
    <div class="header">
      <div class="company-name">${companyName}</div>
      ...
    </div>
    ...
  `)
}
```

### Bước 3: Thay đổi hàm thành async

```javascript
const handleExportPDF = async () => {
```

### Bước 4: Thay thế phần header

**Trước:**
```javascript
const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
const hotline = '028 6264 8569'

printWindow.document.write(`
  ...
  <style>
    .header { text-align: center; ... }
    ...
  </style>
  ...
  <div class="header">
    <div class="company-name">${companyName}</div>
    <div class="hotline">Hotline: ${hotline}</div>
    <h1>${title}</h1>
    <p>Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}</p>
  </div>
  ...
`)
```

**Sau:**
```javascript
const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
const hotline = '028 6264 8569'

// Load logo và generate header
const logoHtml = await loadLogoHTML()
const headerHtml = await generateHeaderHTML({
  companyName,
  hotline,
  title: 'TÊN BÁO CÁO',
  subtitle: 'Phụ đề (nếu có)',
  exportDate: dayjs().format('DD/MM/YYYY HH:mm')
})

printWindow.document.write(`
  ...
  <style>
    ${getHeaderCSS(!!logoHtml)}
    /* Các style khác giữ nguyên */
  </style>
  ...
  ${headerHtml}
  ...
`)
```

### Bước 5: Xóa CSS header cũ

Xóa các dòng CSS cũ liên quan đến header:
```css
.header { text-align: center; ... }
.header .company-name { ... }
.header .hotline { ... }
.header h1 { ... }
.header p { ... }
```

## Ví dụ hoàn chỉnh

```javascript
const handleExportPDF = async () => {
  try {
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO SỰ CỐ',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Sự cố</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 20px; }
          ${getHeaderCSS(!!logoHtml)}
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
          th { background-color: #667eea; color: white; }
          .footer { margin-top: 30px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <!-- Nội dung báo cáo -->
        <div class="footer">
          <p>Hệ thống quản lý bảo trì & dự án kỹ thuật</p>
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in PDF...')
  } catch (error) {
    message.error('Lỗi khi xuất file PDF')
    console.error(error)
  }
}
```

## Lưu ý

- Logo sẽ tự động hiển thị ở **góc trái trên** của header
- Logo có kích thước mặc định: max 150px x 80px
- Nếu không load được logo, header vẫn hiển thị bình thường (không có logo)
- Tất cả các hàm export PDF cần được đổi thành `async`

## Kiểm tra

Sau khi cập nhật, kiểm tra:
1. Logo hiển thị ở góc trái trên
2. Nội dung header căn giữa và có padding-left để tránh logo
3. PDF xuất ra đúng định dạng
4. Không có lỗi trong console
