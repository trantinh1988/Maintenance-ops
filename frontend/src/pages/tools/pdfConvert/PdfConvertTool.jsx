import { Alert } from 'antd'
import usePdfConvert from './usePdfConvert'
import DropZone from './components/DropZone'
import FileCard from './components/FileCard'
import JobOptions from './components/JobOptions'
import JobProgress, { UploadProgress } from './components/JobProgress'
import { JobDone, JobError } from './components/JobResult'
import RecentJobs from './components/RecentJobs'

/**
 * Tab PDF sang Word / Excel: một ô nhận PDF, Word, Excel.
 * Tải lên → máy chủ đọc file → chỉ hiện tùy chọn hợp với file (PDF văn bản / PDF scan / dịch Word, Excel)
 * → chạy nền → tải về. Việc lưu trên máy chủ 1 giờ: chuyển trang rồi quay lại vẫn thấy ở "File gần đây".
 */
export default function PdfConvertTool() {
  const state = usePdfConvert()
  const { view, current, upload, requestError, options } = state

  return (
    <div className="pdfc">
      <div className="pdfc-main">
        <div className="pdfc-card">
          {view === 'empty' && (
            <>
              {requestError && <Alert type="error" showIcon message="Không tải được file" description={requestError} />}
              <DropZone onPick={state.pickFile} maxMb={options?.max_mb} maxPages={options?.max_pages} />
            </>
          )}

          {view === 'uploading' && <UploadProgress upload={upload} />}

          {view !== 'empty' && view !== 'uploading' && (
            <div className="pdfc-file">
              <FileCard
                job={current}
                showState={view !== 'configure'}
                onChange={view === 'running' ? undefined : state.newFile}
              />
              {view === 'configure' && <JobOptions state={state} />}
              {view === 'running' && (
                <JobProgress
                  job={current}
                  elapsed={state.elapsed}
                  estimate={state.estimate}
                  percent={state.percent}
                  languages={state.languages}
                />
              )}
              {view === 'done' && <JobDone state={state} />}
              {view === 'failed' && <JobError state={state} />}
            </div>
          )}
        </div>

        {view === 'empty' && (
          <div className="pdfc-tips">
            <div><b>PDF xuất từ phần mềm</b> (Word, Excel, AutoCAD): giữ bố cục tốt nhất.</div>
            <div><b>PDF scan / chụp</b>: tự đọc chữ bằng OCR — Gemini giữ đúng bảng, ô gộp, logo, con dấu.</div>
            <div><b>Word / Excel có sẵn</b>: thả vào để dịch, giữ nguyên định dạng.</div>
          </div>
        )}
      </div>

      <RecentJobs state={state} />
    </div>
  )
}
