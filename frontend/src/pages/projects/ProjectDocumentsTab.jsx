import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Drawer, Empty, Form, Input, Select, Space, Table, Tag, Upload, message } from 'antd'
import { LinkOutlined, PaperClipOutlined, PlusOutlined, SearchOutlined, UploadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData, getApiErrorMessage } from '../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../utils/documentUrl'
import { PageToolbar, ReloadButton, RowActions } from '../../components/ui'
import { DOC_TYPE_OPTIONS, getOptionLabel } from './constants'

const PROJECT_SCOPE = '__project__'

/**
 * Tab Tài liệu: gom tài liệu cấp dự án (project-files) và tài liệu theo công việc
 * (project-task-documents). Người sửa được dự án tải lên / thêm liên kết / xóa ngay tại đây.
 */
const ProjectDocumentsTab = ({ projectId, tasks = [], phases = [], canEdit, isMobile, refreshToken }) => {
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [fileList, setFileList] = useState([])
  const [form] = Form.useForm()
  const mode = Form.useWatch('mode', form)

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])

  const load = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    try {
      const [projectFiles, taskDocs] = await Promise.all([
        getAllPaginatedData('/project-files/', { project: projectId }, { maxPages: 20 }),
        getAllPaginatedData('/project-task-documents/', { task__project: projectId }, { maxPages: 20 }),
      ])
      setDocs([
        ...projectFiles.map((f) => ({
          ...f,
          key: `p-${f.id}`,
          doc_type: 'file',
          scope: PROJECT_SCOPE,
          _downloadEndpoint: 'project-files',
        })),
        ...taskDocs.map((d) => ({ ...d, key: `t-${d.id}`, scope: d.task })),
      ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))))
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không tải được tài liệu'))
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    load()
  }, [load, refreshToken])

  const where = (doc) => {
    if (doc.scope === PROJECT_SCOPE) return { label: 'Cấp dự án', phaseId: null }
    const task = taskById.get(doc.task)
    return {
      label: [task?.phase_name, doc.task_name || task?.name].filter(Boolean).join(' › ') || 'Công việc',
      phaseId: task?.phase || null,
    }
  }

  const scopeOptions = [
    { value: PROJECT_SCOPE, label: 'Cấp dự án' },
    ...phases.map((p) => ({ value: `phase-${p.id}`, label: `Giai đoạn: ${p.name}` })),
  ]

  const filtered = docs.filter((d) => {
    if (scope === PROJECT_SCOPE && d.scope !== PROJECT_SCOPE) return false
    if (scope?.startsWith?.('phase-') && String(where(d).phaseId) !== scope.slice(6)) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return [d.name, where(d).label, d.uploaded_by_name].some((x) => String(x || '').toLowerCase().includes(q))
    }
    return true
  })

  const remove = async (doc) => {
    try {
      const endpoint = doc.scope === PROJECT_SCOPE ? 'project-files' : 'project-task-documents'
      await api.delete(`/${endpoint}/${doc.id}/`)
      message.success('Đã xóa tài liệu')
      load()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không xóa được tài liệu'))
    }
  }

  const openDrawer = () => {
    form.resetFields()
    form.setFieldsValue({ mode: 'file', task: undefined, doc_type: 'link' })
    setFileList([])
    setDrawerOpen(true)
  }

  const submit = async (values) => {
    setSaving(true)
    try {
      if (values.mode === 'link') {
        await api.post('/project-task-documents/', {
          task: values.task,
          doc_type: values.doc_type,
          name: values.name.trim(),
          url: values.url.trim(),
          notes: values.notes || '',
        })
      } else {
        if (!fileList.length) {
          message.warning('Chọn ít nhất một file')
          setSaving(false)
          return
        }
        let failed = 0
        for (const item of fileList) {
          const file = item.originFileObj || item
          const fd = new FormData()
          fd.append('name', file.name)
          fd.append('file', file)
          try {
            if (values.task) {
              fd.append('task', values.task)
              fd.append('doc_type', 'file')
              await api.post('/project-task-documents/', fd)
            } else {
              fd.append('project', projectId)
              await api.post('/project-files/', fd)
            }
          } catch {
            failed += 1
          }
        }
        if (failed === fileList.length) throw new Error('upload')
        if (failed) message.warning(`${failed}/${fileList.length} file tải lên thất bại`)
      }
      message.success('Đã lưu tài liệu')
      setDrawerOpen(false)
      load()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không lưu được tài liệu'))
    } finally {
      setSaving(false)
    }
  }

  const actionsFor = (doc) => [
    {
      key: 'open',
      label: 'Mở',
      icon: <LinkOutlined />,
      onClick: () => openProjectDocument(doc, api, message),
      hidden: !canOpenProjectDocument(doc),
    },
    {
      key: 'delete',
      label: 'Xóa',
      danger: true,
      confirm: `Xóa tài liệu "${doc.name}"?`,
      onClick: () => remove(doc),
      hidden: !canEdit,
    },
  ]

  const taskOptions = tasks.map((t) => ({
    value: t.id,
    label: [t.phase_name, t.name].filter(Boolean).join(' › '),
  }))

  return (
    <div className="pdoc-tab">
      <PageToolbar
        left={
          <>
            {canEdit && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openDrawer}>
                {isMobile ? null : 'Thêm tài liệu'}
              </Button>
            )}
            <Input
              prefix={<SearchOutlined />}
              allowClear
              placeholder="Tìm tên, công việc, người tải…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: isMobile ? 170 : 260 }}
            />
            <Select
              allowClear
              placeholder="Mọi phạm vi"
              value={scope ?? undefined}
              onChange={(v) => setScope(v ?? null)}
              options={scopeOptions}
              style={{ width: isMobile ? 150 : 220 }}
            />
          </>
        }
        right={<ReloadButton onClick={load} loading={loading} />}
      />

      {isMobile ? (
        filtered.length === 0 ? (
          <Empty description={loading ? 'Đang tải…' : 'Chưa có tài liệu'} />
        ) : (
          <div className="pdoc-cards">
            {filtered.map((d) => (
              <div key={d.key} className="pdoc-card">
                <div className="pdoc-card-title">{d.name || '—'}</div>
                <div className="pdoc-card-meta">
                  <Tag>{getOptionLabel(DOC_TYPE_OPTIONS, d.doc_type)}</Tag>
                  <span>{where(d).label}</span>
                  <span>{d.created_at ? dayjs(d.created_at).format('DD/MM/YYYY') : ''}</span>
                </div>
                <RowActions actions={actionsFor(d)} />
              </div>
            ))}
          </div>
        )
      ) : (
        <Table
          size="small"
          rowKey="key"
          loading={loading}
          dataSource={filtered}
          pagination={filtered.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
          locale={{ emptyText: 'Chưa có tài liệu' }}
          columns={[
            {
              title: 'Tên',
              dataIndex: 'name',
              ellipsis: true,
              render: (name, d) =>
                canOpenProjectDocument(d) ? (
                  <Button type="link" className="pdoc-name" onClick={() => openProjectDocument(d, api, message)}>
                    {d.doc_type === 'file' ? <PaperClipOutlined /> : <LinkOutlined />} {name}
                  </Button>
                ) : (
                  name
                ),
            },
            { title: 'Loại', dataIndex: 'doc_type', width: 120, render: (t) => getOptionLabel(DOC_TYPE_OPTIONS, t) },
            { title: 'Thuộc', key: 'where', width: 280, ellipsis: true, render: (_, d) => where(d).label },
            { title: 'Người tải', dataIndex: 'uploaded_by_name', width: 160, render: (v) => v || '—' },
            {
              title: 'Ngày',
              dataIndex: 'created_at',
              width: 110,
              render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
            },
            { title: '', key: 'actions', width: 90, render: (_, d) => <RowActions actions={actionsFor(d)} /> },
          ]}
        />
      )}

      <Drawer
        title="Thêm tài liệu"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '80%' : undefined}
        width={isMobile ? '100%' : 'min(520px, 96vw)'}
        destroyOnClose
        footer={
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setDrawerOpen(false)}>Đóng</Button>
            <Button type="primary" loading={saving} onClick={() => form.submit()}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item name="mode" label="Loại">
            <Select
              options={[
                { value: 'file', label: 'Tải file lên' },
                { value: 'link', label: 'Liên kết / biên bản họp' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="task"
            label="Gắn vào công việc"
            extra={mode === 'link' ? 'Liên kết luôn gắn với một công việc' : 'Để trống = tài liệu cấp dự án'}
            rules={mode === 'link' ? [{ required: true, message: 'Chọn công việc' }] : []}
          >
            <Select allowClear showSearch optionFilterProp="label" options={taskOptions} placeholder="Cấp dự án" />
          </Form.Item>
          {mode === 'link' ? (
            <>
              <Form.Item name="doc_type" label="Kiểu">
                <Select options={DOC_TYPE_OPTIONS.filter((o) => o.value !== 'file')} />
              </Form.Item>
              <Form.Item name="name" label="Tên" rules={[{ required: true, whitespace: true, message: 'Nhập tên' }]}>
                <Input />
              </Form.Item>
              <Form.Item
                name="url"
                label="Đường dẫn"
                rules={[{ required: true, whitespace: true, message: 'Nhập đường dẫn' }]}
              >
                <Input placeholder="https://…" />
              </Form.Item>
              <Form.Item name="notes" label="Ghi chú">
                <Input.TextArea rows={2} />
              </Form.Item>
            </>
          ) : (
            <Form.Item label="File">
              <Upload
                multiple
                beforeUpload={() => false}
                fileList={fileList}
                onChange={({ fileList: next }) => setFileList(next)}
              >
                <Button icon={<UploadOutlined />}>Chọn file</Button>
              </Upload>
            </Form.Item>
          )}
        </Form>
      </Drawer>
    </div>
  )
}

export default ProjectDocumentsTab
