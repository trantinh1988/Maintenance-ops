import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Upload, message } from 'antd'
import api from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { readToolDraft, writeToolDraft } from '../../../utils/toolDraft'
import { apiErrorMessage } from '../../resources/constants'
import { triggerBlobDownload } from '../../resources/fileActions'
import {
  DEFAULT_LANGUAGES,
  MAX_MB,
  POLL_MS,
  countPages,
  estimateSeconds,
  fileKind,
  isActive,
  languageLabel,
  maxOcrPages,
  pageSpecError,
  progressPercent,
  recommendedEngine,
} from './pdfConvertModel'

const DRAFT_SLICE = 'pdf-job'

const DEFAULT_FORM = {
  target: 'docx',
  excelMode: 'per_page',
  pageMode: 'all',
  pageSpec: '',
  // Excel: số thứ tự sheet cần dịch (từ 1) khi pageMode = 'pick'.
  sheetPick: [],
  ocrMode: 'auto',
  ocrEngine: 'tesseract',
  ocrLang: 'vie+eng',
  translate: false,
  sourceLang: 'auto',
  targetLang: 'vi',
}

/**
 * State + API cho tab PDF sang Word / Excel.
 *
 * Việc nằm trên máy chủ (GET /tools/pdf-convert/ = các việc của tôi trong 1 giờ), nên chuyển trang
 * rồi quay lại vẫn thấy tiến trình và file kết quả: khi mở tab, nạp danh sách, chọn lại việc đang
 * xem (id lưu trong phiên) hoặc việc đang chạy, rồi hỏi trạng thái tiếp.
 *
 * view: empty → uploading → configure (đã tải lên, chọn tùy chọn) → running → done | failed
 */
export default function usePdfConvert() {
  const userId = useAuthStore((state) => state.user?.id)
  const [options, setOptions] = useState(null)
  const [jobs, setJobs] = useState([])
  const [jobsLoaded, setJobsLoaded] = useState(false)
  const [current, setCurrent] = useState(null)
  // Chọn lại tùy chọn cho việc đã xong / lỗi (máy chủ tạo việc mới từ cùng file gốc).
  const [editing, setEditing] = useState(false)
  const [upload, setUpload] = useState(null)
  const [requestError, setRequestError] = useState('')
  const [starting, setStarting] = useState(false)
  const [downloadingId, setDownloadingId] = useState(null)
  const [form, setForm] = useState(DEFAULT_FORM)
  const [now, setNow] = useState(Date.now())
  const startedAtRef = useRef({})
  const pollRef = useRef(null)
  const aliveRef = useRef(true)

  useEffect(() => () => {
    aliveRef.current = false
    clearTimeout(pollRef.current)
  }, [])

  const setField = useCallback((name, value) => setForm((prev) => ({ ...prev, [name]: value })), [])

  const remember = useCallback((jobId) => writeToolDraft(userId, DRAFT_SLICE, jobId || null), [userId])

  const mergeJob = useCallback((job) => {
    if (!job?.job_id) return
    setJobs((prev) => [job, ...prev.filter((item) => item.job_id !== job.job_id)]
      .sort((a, b) => (b.created || 0) - (a.created || 0)))
  }, [])

  const show = useCallback((job, { edit = false } = {}) => {
    setCurrent(job || null)
    setEditing(edit)
    setRequestError('')
    remember(job?.job_id)
  }, [remember])

  const loadOptions = useCallback(async () => {
    try {
      const { data } = await api.get('/tools/pdf-convert/options/')
      if (aliveRef.current) setOptions(data)
    } catch {
      if (aliveRef.current) setOptions((prev) => prev || { gemini_ready: false, languages: DEFAULT_LANGUAGES })
    }
  }, [])

  const loadJobs = useCallback(async () => {
    try {
      const { data } = await api.get('/tools/pdf-convert/')
      if (!aliveRef.current) return []
      const list = data?.results || []
      setJobs(list)
      setJobsLoaded(true)
      return list
    } catch {
      if (aliveRef.current) setJobsLoaded(true)
      return []
    }
  }, [])

  // Mở tab: nạp tùy chọn + việc gần đây, khôi phục việc đang xem / đang chạy.
  useEffect(() => {
    loadOptions()
    loadJobs().then((list) => {
      if (!aliveRef.current) return
      const savedId = readToolDraft(userId, DRAFT_SLICE)
      const restored = list.find((item) => item.job_id === savedId) || list.find(isActive)
      if (restored) setCurrent(restored)
    })
  }, [loadJobs, loadOptions, userId])

  // Hỏi trạng thái khi việc đang xem còn chạy.
  const currentId = current?.job_id
  const currentActive = isActive(current)
  useEffect(() => {
    clearTimeout(pollRef.current)
    if (!currentId || !currentActive) return undefined
    const tick = async () => {
      try {
        const { data } = await api.get(`/tools/pdf-convert/${currentId}/`)
        if (!aliveRef.current) return
        setCurrent((prev) => (prev?.job_id === currentId ? data : prev))
        mergeJob(data)
        if (isActive(data)) {
          pollRef.current = setTimeout(tick, POLL_MS)
        } else if (data.state === 'done') {
          message.success(`Đã xong: ${data.output_name}`)
        }
      } catch (err) {
        if (!aliveRef.current) return
        if (err?.response?.status === 404) {
          setCurrent(null)
          loadJobs()
          return
        }
        // Mất mạng tạm thời: thử lại chậm hơn, không báo lỗi việc.
        pollRef.current = setTimeout(tick, POLL_MS * 4)
      }
    }
    pollRef.current = setTimeout(tick, POLL_MS)
    return () => clearTimeout(pollRef.current)
  }, [currentActive, currentId, loadJobs, mergeJob])

  // Việc đang chạy không phải việc đang xem (vd. mở xem file cũ trong lúc chờ): cập nhật danh sách chậm hơn.
  const backgroundActive = jobs.some((job) => isActive(job) && job.job_id !== currentId)
  useEffect(() => {
    if (!backgroundActive) return undefined
    const timer = setInterval(loadJobs, POLL_MS * 3)
    return () => clearInterval(timer)
  }, [backgroundActive, loadJobs])

  // Đồng hồ cho "đã chờ" và "còn X phút".
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), currentActive ? 1000 : 30000)
    return () => clearInterval(timer)
  }, [currentActive])

  // Gợi ý tùy chọn theo file vừa tải lên: PDF scan → bật OCR với engine nên dùng; Word / Excel → dịch.
  const presetFor = useCallback((job) => {
    setForm((prev) => {
      const next = { ...prev, pageMode: 'all', pageSpec: '', sheetPick: [] }
      if (job.source_kind === 'pdf') {
        next.translate = false
        next.ocrMode = 'auto'
        next.ocrEngine = recommendedEngine(options, job.pages)
      } else {
        next.translate = true
        if (next.targetLang === 'vi' && next.sourceLang === 'vi') next.sourceLang = 'auto'
      }
      return next
    })
  }, [options])

  const pickFile = useCallback((picked) => {
    const kind = fileKind(picked)
    if (kind === 'legacy') {
      message.error('File .doc / .xls đời cũ: mở bằng Word / Excel, Lưu thành .docx / .xlsx rồi tải lên lại')
      return Upload.LIST_IGNORE
    }
    if (!kind) {
      message.error('Chỉ nhận file PDF, Word (.docx) hoặc Excel (.xlsx)')
      return Upload.LIST_IGNORE
    }
    const maxMb = options?.max_mb || MAX_MB
    if (picked.size > maxMb * 1024 * 1024) {
      message.error(`File tối đa ${maxMb} MB`)
      return Upload.LIST_IGNORE
    }
    const body = new FormData()
    body.append('file', picked)
    setRequestError('')
    setCurrent(null)
    setEditing(false)
    setUpload({ name: picked.name, size: picked.size, percent: 0, kind })
    api.post('/tools/pdf-convert/upload/', body, {
      skipConcurrencyQueue: true,
      onUploadProgress: (event) => {
        if (event.total) setUpload((prev) => prev && { ...prev, percent: Math.round((event.loaded / event.total) * 100) })
      },
    }).then(({ data }) => {
      if (!aliveRef.current) return
      setUpload(null)
      mergeJob(data)
      presetFor(data)
      show(data)
      loadOptions()
    }).catch((err) => {
      if (!aliveRef.current) return
      setUpload(null)
      setRequestError(apiErrorMessage(err, 'Không tải được file lên.'))
    })
    return false
  }, [loadOptions, mergeJob, options, presetFor, show])

  const pageCount = useMemo(() => {
    if (!current?.pages) return null
    return form.pageMode === 'pick' ? countPages(form.pageSpec) : current.pages
  }, [current?.pages, form.pageMode, form.pageSpec])

  const kind = current?.source_kind || 'pdf'
  const isPdf = kind === 'pdf'
  const needsOcr = isPdf && current?.has_text === false
  const usesOcr = isPdf && (needsOcr || form.ocrMode === 'force')
  const languages = options?.languages?.length ? options.languages : DEFAULT_LANGUAGES
  const wantsTranslate = !isPdf || form.translate
  const geminiReady = Boolean(options?.gemini_ready)
  const engines = options?.ocr_engines || []
  const engineReady = engines.some((item) => item.value === form.ocrEngine && item.ready)
  const ocrLimit = maxOcrPages(options, form.ocrEngine)
  // Word chọn trang được khi file lưu vị trí ngắt trang; Excel chọn sheet.
  const canPickPages = isPdf || (kind === 'docx' && Boolean(current?.page_marks) && (current?.pages || 0) > 1)
  const canPickSheets = kind === 'xlsx' && (current?.sheets?.length || 0) > 1
  const picking = form.pageMode === 'pick' && (canPickPages || canPickSheets)
  let specError = ''
  if (picking && canPickPages) specError = pageSpecError(form.pageSpec, current?.pages)
  else if (picking && !form.sheetPick.length) specError = 'Chọn ít nhất một sheet'

  const blockers = []
  if (specError) blockers.push(specError)
  if (wantsTranslate && options && !geminiReady) blockers.push('Chưa nhập Gemini API Key')
  if (wantsTranslate && form.sourceLang === form.targetLang) blockers.push('Ngôn ngữ gốc và đích giống nhau')
  if (usesOcr && options && !engineReady) blockers.push('Engine OCR chưa sẵn sàng')
  if (usesOcr && pageCount && pageCount > ocrLimit) {
    blockers.push(`OCR ${form.ocrEngine === 'gemini' ? 'Gemini' : 'Tesseract'} tối đa ${ocrLimit} trang mỗi lần — chọn trang cụ thể`)
  }

  const start = useCallback(async () => {
    if (!current || blockers.length) return
    const body = new FormData()
    body.append('target', isPdf ? form.target : kind)
    if (picking) {
      body.append('pages', canPickSheets ? [...form.sheetPick].sort((a, b) => a - b).join(', ') : form.pageSpec.trim())
    }
    if (isPdf) {
      if (form.target === 'xlsx') body.append('excel_mode', form.excelMode)
      body.append('ocr_mode', form.ocrMode)
      body.append('ocr_engine', form.ocrEngine)
      if (form.ocrEngine === 'tesseract' && (options?.ocr_languages || []).some((item) => item.value === form.ocrLang)) {
        body.append('ocr_lang', form.ocrLang)
      }
    }
    if (wantsTranslate) {
      body.append('translate', '1')
      body.append('source_lang', form.sourceLang)
      body.append('target_lang', form.targetLang)
    }
    setStarting(true)
    setRequestError('')
    try {
      const { data } = await api.post(`/tools/pdf-convert/${current.job_id}/start/`, body, { skipConcurrencyQueue: true })
      if (!aliveRef.current) return
      startedAtRef.current[data.job_id] = Date.now()
      mergeJob(data)
      show(data)
    } catch (err) {
      if (!aliveRef.current) return
      setRequestError(apiErrorMessage(err, 'Không bắt đầu được.'))
      if (err?.response?.status === 404) loadJobs()
    } finally {
      if (aliveRef.current) setStarting(false)
    }
  }, [blockers.length, canPickSheets, current, form, isPdf, kind, loadJobs, mergeJob, options, picking, show, wantsTranslate])

  const download = useCallback(async (job) => {
    if (!job) return
    setDownloadingId(job.job_id)
    try {
      const response = await api.get(`/tools/pdf-convert/${job.job_id}/download/`, {
        responseType: 'blob',
        skipConcurrencyQueue: true,
      })
      triggerBlobDownload(new Blob([response.data]), job.output_name)
    } catch (err) {
      message.error(apiErrorMessage(err, 'Không tải được file. File chỉ giữ 1 giờ — hãy chuyển lại.'))
      loadJobs()
    } finally {
      if (aliveRef.current) setDownloadingId(null)
    }
  }, [loadJobs])

  const remove = useCallback(async (job) => {
    try {
      await api.delete(`/tools/pdf-convert/${job.job_id}/`)
      setJobs((prev) => prev.filter((item) => item.job_id !== job.job_id))
      if (current?.job_id === job.job_id) show(null)
    } catch (err) {
      message.error(apiErrorMessage(err, 'Không xóa được.'))
    }
  }, [current?.job_id, show])

  /** Mở lại một việc trong "File gần đây". */
  const open = useCallback((job) => show(job), [show])

  /** Chạy lại cùng file với tùy chọn khác (giữ tùy chọn cũ làm mặc định). */
  const editAgain = useCallback(() => {
    if (!current) return
    setForm((prev) => ({
      ...prev,
      target: current.target || prev.target,
      excelMode: current.excel_mode || prev.excelMode,
      pageMode: current.page_spec ? 'pick' : 'all',
      pageSpec: current.page_spec || '',
      sheetPick: current.source_kind === 'xlsx' && current.page_spec
        ? current.page_spec.split(',').map((part) => Number(part.trim())).filter(Boolean)
        : [],
      ocrEngine: current.ocr_engine || prev.ocrEngine,
      translate: current.source_kind === 'pdf' ? current.translate : true,
      sourceLang: current.source_lang || prev.sourceLang,
      targetLang: current.target_lang || prev.targetLang,
    }))
    setEditing(true)
    setRequestError('')
  }, [current])

  /** PDF vừa ra Word / Excel → chạy tiếp sang định dạng còn lại. */
  const convertOther = useCallback(() => {
    if (!current?.target) return
    editAgain()
    setField('target', current.target === 'docx' ? 'xlsx' : 'docx')
  }, [current, editAgain, setField])

  const newFile = useCallback(() => show(null), [show])

  let view = 'empty'
  if (upload) view = 'uploading'
  else if (current) {
    if (editing || current.state === 'uploaded') view = 'configure'
    else if (isActive(current)) view = 'running'
    else view = current.state === 'done' ? 'done' : 'failed'
  }

  const startedAt = startedAtRef.current[current?.job_id] || (current?.started || current?.created || 0) * 1000
  const elapsed = view === 'running' && startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0
  const estimate = estimateSeconds(current)

  return {
    view,
    options,
    jobs,
    jobsLoaded,
    current,
    upload,
    requestError,
    starting,
    downloadingId,
    form,
    setField,
    kind,
    isPdf,
    needsOcr,
    usesOcr,
    wantsTranslate,
    geminiReady,
    engines,
    ocrLimit,
    pageCount,
    canPickPages,
    canPickSheets,
    specError,
    blockers,
    languages,
    languageLabel: (code) => languageLabel(languages, code),
    elapsed,
    estimate,
    percent: progressPercent(current, elapsed, estimate),
    now,
    pickFile,
    start,
    download,
    remove,
    open,
    editAgain,
    convertOther,
    newFile,
    loadOptions,
  }
}
