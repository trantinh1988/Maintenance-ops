import { Link } from 'react-router-dom'
import { Alert, Button, Checkbox, Collapse, Input, Segmented, Select, Switch } from 'antd'
import { PlayCircleOutlined, TranslationOutlined } from '@ant-design/icons'
import { TARGETS } from '../pdfConvertModel'
import TargetPicker from './TargetPicker'

function KeyAlert({ canConfigure, onReload, compact }) {
  return (
    <Alert
      type="warning"
      showIcon
      message="Chưa nhập Gemini API Key"
      description={canConfigure ? (
        <>
          Vào <Link to="/system/settings">Hệ thống → Cài đặt</Link>, dán key rồi quay lại đây
          {compact ? '.' : ' — file đang chọn vẫn giữ nguyên.'}{' '}
          <Button type="link" size="small" onClick={onReload}>Đã nhập, kiểm tra lại</Button>
        </>
      ) : 'Báo quản trị viên nhập Gemini API Key ở Hệ thống → Cài đặt.'}
    />
  )
}

function LanguageFields({ state }) {
  const { form, setField, languages } = state
  return (
    <div className="pdfc-option pdfc-lang">
      <label>
        <span>Ngôn ngữ gốc</span>
        <Select value={form.sourceLang} onChange={(value) => setField('sourceLang', value)} options={languages} popupMatchSelectWidth={false} />
      </label>
      <label>
        <span>Dịch sang</span>
        <Select
          value={form.targetLang}
          onChange={(value) => setField('targetLang', value)}
          options={languages.filter((item) => item.value !== 'auto')}
          popupMatchSelectWidth={false}
        />
      </label>
    </div>
  )
}

function Field({ label, children, note, error }) {
  return (
    <div className="pdfc-field">
      <div className="pdfc-field-label">{label}</div>
      <div className="pdfc-field-body">
        {children}
        {(error || note) && <small className={error ? 'pdfc-field-error' : 'pdfc-field-note'}>{error || note}</small>}
      </div>
    </div>
  )
}

/** "Hôm nay còn khoảng N trang OCR / lượt dịch" (ước tính từ hạn mức gói miễn phí). */
function QuotaNote({ options, task, need }) {
  const quota = options?.gemini_quota
  if (!quota) return null
  const left = task === 'ocr' ? quota.ocr_left : quota.translate_left
  const unit = task === 'ocr' ? 'trang OCR Gemini' : 'lượt dịch'
  if (need && left < need) {
    return (
      <Alert
        type="warning"
        showIcon
        message={`Hôm nay chỉ còn khoảng ${left} ${unit}, file cần ${need}.`}
        description={`Hạn mức gói miễn phí đặt lại lúc ${quota.reset_at}. Chọn ít trang hơn, hoặc dùng Tesseract cho phần còn lại.`}
      />
    )
  }
  return <small className="pdfc-field-note">Hôm nay còn khoảng {left} {unit} (gói miễn phí, đặt lại lúc {quota.reset_at}).</small>
}

function OcrFields({ state }) {
  const { form, setField, engines, options, ocrLimit, pageCount, needsOcr } = state
  const ocrLanguages = options?.ocr_languages || []
  const noEngine = engines.length > 0 && !engines.some((item) => item.ready)
  return (
    <>
      {noEngine && (
        <Alert
          type="warning"
          showIcon
          message="Chưa có engine OCR nào sẵn sàng"
          description={<>Cần Tesseract trên máy chủ hoặc Gemini API key ở <Link to="/system/settings">Hệ thống → Cài đặt</Link>.</>}
        />
      )}
      <Field
        label="Đọc chữ bằng"
        note={form.ocrEngine === 'gemini'
          ? `Gemini nhìn cả trang: giữ bảng, ô gộp, căn lề, chèn lại logo / chữ ký / con dấu. Tối đa ${ocrLimit} trang mỗi lần, ~10 giây / trang, nội dung gửi tới Google.`
          : `Tesseract chạy trên máy chủ, nhanh (~5 giây / trang, tối đa ${ocrLimit} trang); bảng phức tạp, ô gộp dễ lệch cột.`}
        error={pageCount && pageCount > ocrLimit ? `Đang chọn ${pageCount} trang — chọn trang cụ thể (tối đa ${ocrLimit}).` : ''}
      >
        <Segmented
          value={form.ocrEngine}
          onChange={(value) => setField('ocrEngine', value)}
          options={engines.map((item) => ({
            value: item.value,
            disabled: !item.ready,
            label: item.value === 'gemini' ? 'Gemini (bảng chuẩn)' : 'Tesseract (nhanh)',
          }))}
        />
      </Field>
      {form.ocrEngine === 'tesseract' && ocrLanguages.length > 1 && (
        <Field label="Ngôn ngữ trong ảnh">
          <Select value={form.ocrLang} onChange={(value) => setField('ocrLang', value)} options={ocrLanguages} popupMatchSelectWidth={false} />
        </Field>
      )}
      {form.ocrEngine === 'gemini' && <QuotaNote options={options} task="ocr" need={pageCount} />}
      {needsOcr && form.ocrEngine === 'gemini' && (
        <small className="pdfc-field-note">Mẹo: scan thẳng, rõ (≥ 200 dpi) cho kết quả chuẩn nhất; luôn soát lại số liệu.</small>
      )}
    </>
  )
}

/** Chọn trang: PDF (chuyển + dịch các trang này), Word (chỉ dịch các trang này, phần còn lại giữ nguyên). */
function PageFields({ state }) {
  const { form, setField, current, specError, isPdf } = state
  const total = current?.pages || '?'
  return (
    <Field
      label="Trang"
      error={form.pageMode === 'pick' && form.pageSpec ? specError : ''}
      note={form.pageMode === 'pick'
        ? `Vd. 1, 3, 5-10 · file có ${total} trang${isPdf ? '' : ' — trang khác giữ nguyên bản gốc'}`
        : ''}
    >
      <Segmented
        value={form.pageMode}
        onChange={(value) => setField('pageMode', value)}
        options={[
          { label: `Toàn bộ (${total} trang)`, value: 'all' },
          { label: 'Chọn trang', value: 'pick' },
        ]}
      />
      {form.pageMode === 'pick' && (
        <Input
          value={form.pageSpec}
          onChange={(event) => setField('pageSpec', event.target.value)}
          placeholder="1, 3, 5-10"
          status={form.pageSpec && specError ? 'error' : undefined}
          maxLength={200}
          allowClear
          autoFocus
        />
      )}
    </Field>
  )
}

/** Excel: dịch mọi sheet hoặc chỉ các sheet chọn. */
function SheetFields({ state }) {
  const { form, setField, current, specError } = state
  const sheets = current?.sheets || []
  return (
    <Field
      label="Sheet"
      error={form.pageMode === 'pick' ? specError : ''}
      note={form.pageMode === 'pick' ? 'Sheet không chọn giữ nguyên bản gốc.' : ''}
    >
      <Segmented
        value={form.pageMode}
        onChange={(value) => setField('pageMode', value)}
        options={[
          { label: `Tất cả (${sheets.length} sheet)`, value: 'all' },
          { label: 'Chọn sheet', value: 'pick' },
        ]}
      />
      {form.pageMode === 'pick' && (
        <Checkbox.Group
          className="pdfc-sheets"
          value={form.sheetPick}
          onChange={(value) => setField('sheetPick', value)}
          options={sheets.map((name, index) => ({ label: name, value: index + 1 }))}
        />
      )}
    </Field>
  )
}

/**
 * Tùy chọn theo đúng file đã tải lên:
 * - PDF văn bản: định dạng ra, trang, (Excel) cách xếp sheet, dịch; OCR nằm trong "Nâng cao".
 * - PDF scan: như trên + chọn engine OCR (bắt buộc OCR).
 * - Word / Excel: ngôn ngữ dịch + trang (Word) / sheet (Excel) cần dịch.
 */
export default function JobOptions({ state }) {
  const {
    form, setField, isPdf, needsOcr, current, options, wantsTranslate, geminiReady, specError,
    loadOptions, kind, languageLabel, canPickPages, canPickSheets,
  } = state
  const canConfigure = options?.can_configure
  const keyMissing = options && !geminiReady

  if (!isPdf) {
    return (
      <div className="pdfc-options">
        <div className="pdfc-section">
          <div className="pdfc-section-title"><TranslationOutlined /> Dịch tài liệu {kind === 'docx' ? 'Word' : 'Excel'}</div>
          <p className="pdfc-hint">
            {kind === 'docx'
              ? 'Giữ nguyên bố cục, bảng, hình, header / footer; chữ in đậm / nghiêng trong câu giữ đúng chỗ.'
              : 'Dịch ô chữ của mọi sheet; công thức, số, ô gộp và định dạng giữ nguyên.'}
            {current?.has_drawings ? ' File có hình / biểu đồ: bản dịch có thể không giữ được các đối tượng này.' : ''}
          </p>
          {keyMissing && <KeyAlert canConfigure={canConfigure} onReload={loadOptions} />}
          <LanguageFields state={state} />
          {canPickPages && <PageFields state={state} />}
          {canPickSheets && <SheetFields state={state} />}
          {kind === 'docx' && !canPickPages && (current?.pages || 0) > 1 && (
            <small className="pdfc-field-note">
              File không lưu vị trí ngắt trang (thường do tạo bằng phần mềm khác Word) nên chỉ dịch được toàn bộ.
              Muốn chọn trang: mở bằng Word, bấm Lưu rồi tải lên lại.
            </small>
          )}
          <QuotaNote options={options} task="translate" />
        </div>
        <StartBar state={state} label={`Dịch sang ${languageLabel(form.targetLang)}`} />
      </div>
    )
  }

  const info = TARGETS[form.target]
  return (
    <div className="pdfc-options">
      <div className="pdfc-section">
        <div className="pdfc-section-title">Chuyển sang</div>
        <TargetPicker value={form.target} onChange={(value) => setField('target', value)} />
        {form.target === 'xlsx' && (
          <Field label="Xếp bảng" note={form.excelMode === 'single' ? 'Bảng chạy qua nhiều trang (BOQ) được nối liền, không lặp tiêu đề.' : ''}>
            <Segmented
              value={form.excelMode}
              onChange={(value) => setField('excelMode', value)}
              options={[
                { label: 'Mỗi trang một sheet', value: 'per_page' },
                { label: 'Gộp vào một sheet', value: 'single' },
              ]}
            />
          </Field>
        )}
        <PageFields state={state} />
      </div>

      {needsOcr && (
        <div className="pdfc-section">
          <div className="pdfc-section-title">PDF scan — nhận dạng chữ (OCR)</div>
          <OcrFields state={state} />
        </div>
      )}

      <div className="pdfc-section">
        <div className="pdfc-section-title pdfc-section-switch">
          <span><TranslationOutlined /> Dịch luôn (Google Gemini)</span>
          <Switch
            checked={form.translate}
            onChange={(checked) => {
              setField('translate', checked)
              if (checked) loadOptions()
            }}
          />
        </div>
        {form.translate && keyMissing && <KeyAlert canConfigure={canConfigure} onReload={loadOptions} compact />}
        {form.translate && <LanguageFields state={state} />}
        {form.translate && <QuotaNote options={options} task="translate" />}
      </div>

      {!needsOcr && (
        <Collapse
          ghost
          size="small"
          className="pdfc-advanced"
          items={[{
            key: 'ocr',
            label: 'Nâng cao: chữ chuyển ra bị lỗi font / ô vuông?',
            children: (
              <>
                <Field label="Đọc lại bằng OCR" note="Bỏ lớp chữ hỏng của PDF, đọc chữ từ hình trang.">
                  <Switch
                    checked={form.ocrMode === 'force'}
                    onChange={(checked) => setField('ocrMode', checked ? 'force' : 'auto')}
                  />
                </Field>
                {form.ocrMode === 'force' && <OcrFields state={state} />}
              </>
            ),
          }]}
        />
      )}

      <StartBar
        state={state}
        label={wantsTranslate
          ? `Chuyển sang ${info.label} và dịch sang ${languageLabel(form.targetLang)}`
          : `Chuyển sang ${info.label}`}
      />
    </div>
  )
}

function StartBar({ state, label }) {
  const { blockers, starting, start, requestError } = state
  return (
    <div className="pdfc-start">
      {requestError && <Alert type="error" showIcon message={requestError} />}
      <Button
        type="primary"
        size="large"
        block
        icon={<PlayCircleOutlined />}
        loading={starting}
        disabled={blockers.length > 0}
        onClick={start}
      >
        {label}
      </Button>
      {blockers.length > 0 && <small className="pdfc-field-note">{blockers[0]}</small>}
    </div>
  )
}
