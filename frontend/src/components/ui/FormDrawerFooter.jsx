import { Space } from 'antd'

/**
 * Footer Drawer form: tóm tắt bên trái (vd. số người / ngày công đã xếp), nút bên phải.
 * Mobile: tóm tắt một dòng, nút chia đều bên dưới (CSS .mnt-form-drawer).
 */
const FormDrawerFooter = ({ summary = null, children }) => (
  <div className="ui-drawer-footer">
    {summary ? <div className="ui-drawer-footer-summary">{summary}</div> : null}
    <Space wrap className="ui-drawer-footer-actions">{children}</Space>
  </div>
)

export default FormDrawerFooter
