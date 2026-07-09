const ModuleActionBar = ({ left, center, right }) => {
  return (
    <div className="page-action-bar page-action-bar-with-year">
      <div className="page-pill-toolbar page-pill-toolbar-left">{left}</div>
      <div className="page-pill-toolbar page-pill-toolbar-center">{center}</div>
      <div className="page-pill-toolbar page-pill-toolbar-right">{right}</div>
    </div>
  )
}

export default ModuleActionBar
