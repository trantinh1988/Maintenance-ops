import Icon from '@ant-design/icons'

/** Biểu tượng Trợ lý tra cứu: khung chat + tia sáng (AI). Theo màu chữ (currentColor) như icon antd. */
const AssistantSvg = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true">
    <path
      d="M5.5 3.75h13a2.75 2.75 0 0 1 2.75 2.75v8.25a2.75 2.75 0 0 1-2.75 2.75h-5.4l-4.35 3.3a.6.6 0 0 1-.96-.48V17.5H5.5a2.75 2.75 0 0 1-2.75-2.75V6.5A2.75 2.75 0 0 1 5.5 3.75z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <path
      d="M11.3 6.9c.2-.53.95-.53 1.15 0l.62 1.62c.16.42.49.75.91.91l1.62.62c.53.2.53.95 0 1.15l-1.62.62a1.6 1.6 0 0 0-.91.91l-.62 1.62c-.2.53-.95.53-1.15 0l-.62-1.62a1.6 1.6 0 0 0-.91-.91l-1.62-.62c-.53-.2-.53-.95 0-1.15l1.62-.62c.42-.16.75-.49.91-.91z"
      fill="currentColor"
    />
    <circle cx="16.9" cy="7.4" r="1" fill="currentColor" />
  </svg>
)

export default function AssistantIcon(props) {
  return <Icon component={AssistantSvg} {...props} />
}
