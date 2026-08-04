import { Button, Col, Image, Row, Spin } from 'antd'
import { DeleteOutlined } from '@ant-design/icons'
import { AFTER_IMAGE_FIELDS, BEFORE_IMAGE_FIELDS } from '../utils'

function ImageGroup({
  label,
  fields,
  serverUrls,
  localFiles,
  removedSlots,
  deleted,
  inputRef,
  onInputChange,
  onRemoveServer,
  onRemoveLocal,
  onClearAll,
  disabled,
}) {
  return (
    <div>
      <div style={{ marginBottom: 8, fontWeight: 600 }}>{label}</div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={onInputChange}
        disabled={disabled}
      />
      <Button
        size="small"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        style={{ marginBottom: 8 }}
      >
        Chọn ảnh
      </Button>
      {deleted ? (
        <div style={{ color: '#8c8c8c', fontSize: 12 }}>Đã đánh dấu xóa toàn bộ ảnh nhóm này</div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {fields.map(([field, slotIdx]) => {
            const url = serverUrls[field]
            if (!url || removedSlots[slotIdx]) return null
            return (
              <div key={field} style={{ position: 'relative' }}>
                <Image src={url} width={96} height={72} style={{ objectFit: 'cover', borderRadius: 6 }} />
                {!disabled && (
                  <Button
                    type="text"
                    danger
                    size="small"
                    icon={<DeleteOutlined />}
                    style={{ position: 'absolute', top: 0, right: 0 }}
                    onClick={() => onRemoveServer(slotIdx)}
                  />
                )}
              </div>
            )
          })}
          {localFiles.map((f, idx) => (
            <div key={`local-${idx}`} style={{ position: 'relative' }}>
              <Image src={f.preview} width={96} height={72} style={{ objectFit: 'cover', borderRadius: 6 }} />
              {!disabled && (
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  style={{ position: 'absolute', top: 0, right: 0 }}
                  onClick={() => onRemoveLocal(idx)}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {!disabled && (
        <Button type="link" danger size="small" onClick={onClearAll} style={{ paddingLeft: 0, marginTop: 4 }}>
          Xóa hết ảnh nhóm này
        </Button>
      )}
    </div>
  )
}

export default function RepairImagesSection({
  loading,
  disabled,
  showBefore = true,
  showAfter = true,
  beforeLabel = 'Ảnh trước sửa chữa (tối đa 3)',
  afterLabel = 'Ảnh sau sửa chữa (tối đa 3)',
  serverImageBlobUrls,
  beforeImageFiles,
  afterImageFiles,
  beforeImageRemovedSlots,
  afterImageRemovedSlots,
  beforeImageDeleted,
  afterImageDeleted,
  beforeInputRef,
  afterInputRef,
  onBeforeInputChange,
  onAfterInputChange,
  onBeforeRemoveServer,
  onAfterRemoveServer,
  onBeforeRemoveLocal,
  onAfterRemoveLocal,
  onBeforeClearAll,
  onAfterClearAll,
}) {
  const colSpan = showBefore && showAfter ? 12 : 24

  return (
    <Spin spinning={loading}>
      <Row gutter={[16, 16]}>
        {showBefore && (
          <Col span={24} md={colSpan}>
            <ImageGroup
              label={beforeLabel}
              fields={BEFORE_IMAGE_FIELDS}
              serverUrls={serverImageBlobUrls}
              localFiles={beforeImageFiles}
              removedSlots={beforeImageRemovedSlots}
              deleted={beforeImageDeleted}
              inputRef={beforeInputRef}
              onInputChange={onBeforeInputChange}
              onRemoveServer={onBeforeRemoveServer}
              onRemoveLocal={onBeforeRemoveLocal}
              onClearAll={onBeforeClearAll}
              disabled={disabled}
            />
          </Col>
        )}
        {showAfter && (
          <Col span={24} md={colSpan}>
            <ImageGroup
              label={afterLabel}
              fields={AFTER_IMAGE_FIELDS}
              serverUrls={serverImageBlobUrls}
              localFiles={afterImageFiles}
              removedSlots={afterImageRemovedSlots}
              deleted={afterImageDeleted}
              inputRef={afterInputRef}
              onInputChange={onAfterInputChange}
              onRemoveServer={onAfterRemoveServer}
              onRemoveLocal={onAfterRemoveLocal}
              onClearAll={onAfterClearAll}
              disabled={disabled}
            />
          </Col>
        )}
      </Row>
    </Spin>
  )
}
