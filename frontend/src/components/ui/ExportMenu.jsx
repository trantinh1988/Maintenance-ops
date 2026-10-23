import { Button, Dropdown } from 'antd'
import { DownOutlined, ExportOutlined, FileExcelOutlined, FilePdfOutlined, PrinterOutlined } from '@ant-design/icons'

const DEFAULT_ICONS = {
  excel: <FileExcelOutlined style={{ color: '#389e0d' }} />,
  pdf: <FilePdfOutlined style={{ color: '#cf1322' }} />,
  print: <PrinterOutlined />,
}

/**
 * Một nút "Xuất" gom các kiểu xuất (Excel / PDF / In…) — thay cho nhiều nút rời trên thanh công cụ.
 * items: [{ key: 'excel'|'pdf'|'print'|string, label, onClick, icon?, disabled? }]
 * Chỉ có 1 kiểu xuất → hiện thẳng nút đó.
 */
const ExportMenu = ({
  items = [],
  loading = false,
  disabled = false,
  label = 'Xuất',
  iconOnly = false,
  buttonClassName,
}) => {
  const list = items.filter(Boolean)
  if (list.length === 0) return null

  if (list.length === 1) {
    const only = list[0]
    return (
      <Button
        icon={only.icon || DEFAULT_ICONS[only.key] || <ExportOutlined />}
        loading={loading}
        disabled={disabled || only.disabled}
        onClick={only.onClick}
        className={buttonClassName}
        aria-label={only.label}
      >
        {iconOnly ? null : only.label}
      </Button>
    )
  }

  return (
    <Dropdown
      disabled={disabled || loading}
      trigger={['click']}
      menu={{
        items: list.map((it) => ({
          key: it.key,
          label: it.label,
          icon: it.icon || DEFAULT_ICONS[it.key],
          disabled: it.disabled,
        })),
        onClick: ({ key }) => list.find((it) => it.key === key)?.onClick?.(),
      }}
    >
      <Button icon={<ExportOutlined />} loading={loading} className={buttonClassName} aria-label={label}>
        {iconOnly ? null : (
          <>
            {label} <DownOutlined style={{ fontSize: 10 }} />
          </>
        )}
      </Button>
    </Dropdown>
  )
}

export default ExportMenu
