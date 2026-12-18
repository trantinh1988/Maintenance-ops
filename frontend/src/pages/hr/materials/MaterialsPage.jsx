import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, Form, Tabs, message } from 'antd'
import {
  AlertOutlined,
  ClockCircleOutlined,
  FolderOutlined,
  HistoryOutlined,
  InboxOutlined,
  ToolOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage, getResponseData } from '../../../utils/api'
import useModulePermission from '../../../hooks/useModulePermission'
import useIsMobile from '../../../hooks/useIsMobile'
import { StatCards, TabLabel } from '../../../components/ui'
import useMaterialsData from './hooks/useMaterialsData'
import MaterialsHero from './components/MaterialsHero'
import InventoryTab from './components/InventoryTab'
import LoansTab from './components/LoansTab'
import HistoryTab from './components/HistoryTab'
import CategoryFormModal from './components/modals/CategoryFormModal'
import AssetFormModal from './components/modals/AssetFormModal'
import CheckoutModal from './components/modals/CheckoutModal'
import TransferModal from './components/modals/TransferModal'
import CheckinModal from './components/modals/CheckinModal'
import ExtendModal from './components/modals/ExtendModal'
import SlipModal from './components/modals/SlipModal'
import AssetHistoryModal from './components/modals/AssetHistoryModal'
import {
  exportAssetListExcel,
  exportAssetListPdf,
  exportMovementsExcel,
  exportMovementsPdf,
} from './utils/exportMaterials'
import { groupHistoryTasks } from './utils/groupHistoryTasks'
import { clampExpectedReturn } from './utils/expectedReturnRules'
import { assetToReturnItem, isDueSoon, movementToReturnItem, movementToTransferAsset } from './utils/returnItems'
import { LIFECYCLE_GROUP_EXCEPTION, compareAssetsByActionPriority, getCategoryColor } from './constants'
import './materialsPage.css'

/**
 * Tab theo việc hằng ngày của thủ kho: đang mượn (mặc định — ai giữ gì, cái nào cần thu về) → kho → phiếu đã lập.
 * `overdue` là link cũ → Đang mượn + lọc quá hạn.
 */
const MATERIALS_TABS = new Set(['assets', 'loans', 'history'])

const errorText = (err, fallback) => getApiErrorMessage(err, fallback)

const LOAN_FILTERS = new Set(['all', 'attention', 'overdue', 'due_soon'])

const MaterialsPage = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('materials')
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const isMobile = useIsMobile()
  const [activeTab, setActiveTab] = useState(
    rawTab === 'overdue' ? 'loans' : MATERIALS_TABS.has(rawTab) ? rawTab : 'loans',
  )
  // Tab Đang mượn: all | attention | overdue (link cũ ?tab=overdue → lọc quá hạn; Dashboard ?loan=attention)
  const [loanFilter, setLoanFilter] = useState(
    rawTab === 'overdue' ? 'overdue' : LOAN_FILTERS.has(searchParams.get('loan')) ? searchParams.get('loan') : 'all',
  )
  const [historySubTab, setHistorySubTab] = useState('borrow')
  const {
    stats,
    treeData,
    categories,
    loading,
    filters,
    setFilters,
    loans,
    loansLoading,
    overdueLoans,
    movementHistory,
    historyLoading,
    historyFilters,
    setHistoryFilters,
    ensureHistoryLoaded,
    ensureLookups,
    refreshInventory,
    refreshAfterMovement,
    refreshAll,
    projects,
    constructionWorks,
    repairs,
    incidents,
    borrowerUsers,
    buildings,
  } = useMaterialsData()

  const [categoryModal, setCategoryModal] = useState({ open: false, editing: null })
  const [assetModal, setAssetModal] = useState({ open: false, categoryId: null, editing: null })
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [checkinModal, setCheckinModal] = useState({ open: false, items: [] })
  const [extendModal, setExtendModal] = useState({ open: false, items: [] })
  const [transferModal, setTransferModal] = useState({ open: false, asset: null })
  const [historyModal, setHistoryModal] = useState({ open: false, asset: null, rows: [], loading: false })
  const [slipModal, setSlipModal] = useState({ open: false, loading: false, data: null })
  const [borrowerHint, setBorrowerHint] = useState(null)
  const [selectedAssetKeys, setSelectedAssetKeys] = useState([])
  const [submitting, setSubmitting] = useState(false)

  const [categoryForm] = Form.useForm()
  const [assetForm] = Form.useForm()
  const [checkoutForm] = Form.useForm()
  const [transferForm] = Form.useForm()

  const tableRows = useMemo(
    () =>
      treeData.map((cat, index) => {
        const color = getCategoryColor(cat.category_id ?? cat.id, index)?.ink
        return {
          ...cat,
          key: cat.key || cat.id,
          children: [...(cat.children || [])]
            .sort(compareAssetsByActionPriority)
            .map((a) => ({
              ...a,
              key: `asset-${a.id}`,
              is_category: false,
              category_name: cat.name,
              category_color: color,
            })),
        }
      }),
    [treeData],
  )

  const flatAssets = useMemo(() => tableRows.flatMap((cat) => cat.children || []), [tableRows])
  const selectedAssets = useMemo(
    () => flatAssets.filter((a) => selectedAssetKeys.includes(a.key)),
    [flatAssets, selectedAssetKeys],
  )

  // Thiết bị chọn được trong drawer Xuất kho: cây đang hiện có thể đang lọc, nên lấy riêng danh sách trong kho
  const [inStockAssets, setInStockAssets] = useState([])
  const loadInStockAssets = async () => {
    try {
      const res = await api.get('/equipment-assets/', { params: { lifecycle_status: 'in_stock', status: 'active' } })
      const data = getResponseData(res)
      setInStockAssets(Array.isArray(data) ? data : data?.results || [])
    } catch {
      setInStockAssets(flatAssets.filter((a) => a.lifecycle_status === 'in_stock'))
    }
  }

  const goTab = (key) => {
    setActiveTab(key)
    if (key === 'history') ensureHistoryLoaded()
    const next = new URLSearchParams(searchParams)
    if (key === 'loans') next.delete('tab')
    else next.set('tab', key)
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    const tab = searchParams.get('tab')
    const loan = searchParams.get('loan')
    if (tab === 'overdue') {
      setActiveTab('loans')
      setLoanFilter('overdue')
    } else if (MATERIALS_TABS.has(tab) && tab !== activeTab) {
      setActiveTab(tab)
    }
    if (tab === 'loans' && LOAN_FILTERS.has(loan)) setLoanFilter(loan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  useEffect(() => {
    if (activeTab === 'history') ensureHistoryLoaded()
  }, [activeTab, ensureHistoryLoaded])

  // ---------- Xuất kho ----------
  const fetchBorrowerContext = async (borrowerId, destinationType, targetForm = checkoutForm, minCheckoutAt = null) => {
    if (!borrowerId || !['maintenance', 'incident', 'construction'].includes(destinationType)) {
      setBorrowerHint(null)
      return null
    }
    try {
      const res = await api.get('/equipment-movements/borrower-context/', {
        params: { borrower_id: borrowerId, destination_type: destinationType },
      })
      const locked = targetForm.getFieldValue('location_locked')
      const rawDue = locked
        ? res.data?.current_expected_return_at || res.data?.expected_return_at
        : res.data?.expected_return_at
      const checkoutAt = targetForm.getFieldValue('checkout_at') || minCheckoutAt
      const patch = {}
      if (rawDue) {
        patch.expected_return_at = clampExpectedReturn(rawDue, checkoutAt)
        patch.purpose_label = res.data.purpose_label || undefined
      }
      if (destinationType === 'construction') {
        if (res.data?.construction_work_id) {
          patch.site_ref = `construction:${res.data.construction_work_id}`
          patch.construction_work_id = res.data.construction_work_id
          patch.project_id = undefined
          patch.repair_id = undefined
        } else if (res.data?.project_id) {
          patch.site_ref = `project:${res.data.project_id}`
          patch.project_id = res.data.project_id
          patch.construction_work_id = undefined
          patch.repair_id = undefined
        }
      }
      if (Object.keys(patch).length) targetForm.setFieldsValue(patch)
      setBorrowerHint(res.data)
      return res.data
    } catch (err) {
      setBorrowerHint(null)
      const msg = err?.response?.data?.borrower_id
      if (msg) message.warning(Array.isArray(msg) ? msg[0] : msg)
      return null
    }
  }

  /** assets: một dòng, nhiều dòng, hoặc không có (chọn trong drawer). */
  const openCheckout = (assets = []) => {
    const list = (Array.isArray(assets) ? assets : [assets]).filter((a) => a?.lifecycle_status === 'in_stock')
    checkoutForm.resetFields()
    setBorrowerHint(null)
    checkoutForm.setFieldsValue({
      asset_ids: list.map((a) => a.id),
      destination_type: 'construction_site',
      condition_out: 'good',
      checkout_at: dayjs(),
      location_mode: 'auto',
    })
    setInStockAssets(flatAssets.filter((a) => a.lifecycle_status === 'in_stock'))
    loadInStockAssets()
    setCheckoutOpen(true)
    ensureLookups()
  }

  const resolveCheckoutTarget = (values) => {
    const siteRef = typeof values.site_ref === 'string' ? values.site_ref : ''
    const [kind, idStr] = siteRef.split(':')
    const refId = Number(idStr) || undefined
    const target = { destination_type: values.destination_type }
    if (values.destination_type === 'construction_site') {
      if (kind === 'project' || (!kind && values.project_id)) {
        return { destination_type: 'project', project_id: refId || values.project_id }
      }
      if (kind === 'construction' || (!kind && values.construction_work_id)) {
        return { destination_type: 'construction', construction_work_id: refId || values.construction_work_id }
      }
      return null
    }
    if (values.destination_type === 'incident_repair') {
      if (kind === 'repair' || (!kind && values.repair_id)) {
        return { destination_type: 'repair', repair_id: refId || values.repair_id }
      }
      if (kind === 'incident') return { destination_type: 'incident', incident_id: refId }
      return null
    }
    return target
  }

  const handleCheckout = async () => {
    let values
    try {
      values = await checkoutForm.validateFields()
    } catch {
      return
    }
    const target = resolveCheckoutTarget(values)
    if (!target) {
      message.warning('Chọn công trình')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post('/equipment-movements/checkout-batch/', {
        ...target,
        asset_ids: values.asset_ids,
        borrower_id: values.borrower_id,
        checkout_at: values.checkout_at ? values.checkout_at.toISOString() : undefined,
        expected_return_at: values.expected_return_at ? values.expected_return_at.toISOString() : undefined,
        condition_out: values.condition_out || 'good',
        handover_notes_out: values.handover_notes_out || '',
        purpose_label: values.purpose_label || '',
        building_id: target.destination_type === 'maintenance' ? values.building_id || undefined : undefined,
        location_mode: target.destination_type === 'personal' ? 'follow' : values.location_mode || 'auto',
      })
      message.success(`Đã xuất ${res.data?.count || values.asset_ids.length} thiết bị — phiếu ${res.data?.slip_code || ''}`)
      setCheckoutOpen(false)
      setBorrowerHint(null)
      setSelectedAssetKeys([])
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Xuất kho thất bại'))
    } finally {
      setSubmitting(false)
    }
  }

  // ---------- Nhận trả ----------
  const openCheckin = (items = []) => {
    setCheckinModal({ open: true, items: items.filter((i) => i?.movement_id) })
  }

  const handleCheckin = async (payload) => {
    setSubmitting(true)
    try {
      const res = await api.post('/equipment-movements/checkin-batch/', payload)
      const repairIds = res.data?.created_repair_ids || []
      const slips = (res.data?.return_slip_codes || []).join(', ')
      message.success(
        `Đã nhận ${res.data?.count || payload.movement_ids.length} thiết bị${slips ? ` — phiếu ${slips}` : ''}${
          repairIds.length ? ` · lập phiếu sửa chữa #${repairIds.join(', #')}` : ''
        }`,
      )
      setCheckinModal({ open: false, items: [] })
      setSlipModal({ open: false, loading: false, data: null })
      setSelectedAssetKeys([])
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Nhận trả thất bại'))
    } finally {
      setSubmitting(false)
    }
  }

  // ---------- Gia hạn ----------
  const openExtend = (items = []) => {
    const list = items.filter((i) => i?.movement_id)
    if (!list.length) return
    setExtendModal({ open: true, items: list })
  }

  const handleExtend = async (payload) => {
    setSubmitting(true)
    try {
      const res = await api.post('/equipment-movements/extend/', payload)
      message.success(`Đã gia hạn ${res.data?.count || payload.movement_ids.length} thiết bị`)
      setExtendModal({ open: false, items: [] })
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Gia hạn thất bại'))
    } finally {
      setSubmitting(false)
    }
  }

  // ---------- Chuyển ----------
  const openTransfer = (row) => {
    transferForm.resetFields()
    setBorrowerHint(null)
    transferForm.setFieldsValue({
      destination_type: 'maintenance',
      borrower_id: row.current_holder,
      location_locked: Boolean(row.location_locked),
    })
    setTransferModal({ open: true, asset: row })
    ensureLookups()
    if (row.current_holder) fetchBorrowerContext(row.current_holder, 'maintenance', transferForm, row.checkout_at)
  }

  const handleTransfer = async () => {
    let values
    try {
      values = await transferForm.validateFields()
    } catch {
      return
    }
    const movementId = transferModal.asset?.current_movement
    if (!movementId) {
      message.error('Không tìm thấy phiếu mượn đang mở')
      return
    }
    setSubmitting(true)
    try {
      await api.post(`/equipment-movements/${movementId}/transfer/`, {
        destination_type: values.destination_type,
        borrower_id: values.borrower_id,
        project_id: values.project_id || undefined,
        construction_work_id: values.construction_work_id || undefined,
        building_id: ['maintenance', 'incident'].includes(values.destination_type)
          ? values.building_id || undefined
          : undefined,
        expected_return_at: values.expected_return_at ? values.expected_return_at.toISOString() : undefined,
        purpose_label: values.purpose_label || '',
        handover_notes: values.handover_notes || '',
        location_locked: Boolean(values.location_locked) && values.destination_type !== 'personal',
      })
      message.success('Đã chuyển thiết bị')
      setTransferModal({ open: false, asset: null })
      setBorrowerHint(null)
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Chuyển thất bại'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleLocationLock = async (asset) => {
    if (!asset?.current_movement) {
      message.error('Không tìm thấy phiếu mượn đang mở')
      return
    }
    const next = !asset.location_locked
    try {
      await api.post(`/equipment-movements/${asset.current_movement}/location-lock/`, { location_locked: next })
      message.success(
        next
          ? 'Đã cố định thiết bị tại công trình trên phiếu'
          : 'Đã bỏ cố định. Thiết bị đi theo người giữ giữa các công trình cùng loại.',
      )
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Không cập nhật được'))
    }
  }

  const handleLifecycleAction = async (asset, action) => {
    try {
      const res = await api.post(`/equipment-assets/${asset.id}/lifecycle-action/`, { action })
      const repairId = res.data?.created_repair_id
      const labels = {
        repair_done: 'Đã đưa về kho (sửa xong)',
        repair_failed: 'Đã chuyển sang Chờ thay thế',
        cancel_replacement: 'Đã hủy chờ thay — về kho',
        send_to_repair: repairId ? `Đã chuyển sang sửa chữa — phiếu #${repairId}` : 'Đã chuyển sang sửa chữa',
        dispose: 'Đã thanh lý / ghi nhận thay thế',
      }
      message.success(labels[action] || 'Đã cập nhật trạng thái')
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Cập nhật thất bại'))
    }
  }

  // ---------- Phiếu, lịch sử ----------
  const openSlipModal = async (slipCode, slipType = 'borrow') => {
    if (!slipCode) {
      message.warning('Không có số phiếu')
      return
    }
    setSlipModal({ open: true, loading: true, data: null })
    try {
      const res = await api.get('/equipment-movements/slip/', { params: { slip_code: slipCode, slip_type: slipType } })
      setSlipModal({ open: true, loading: false, data: res.data })
    } catch {
      message.error(slipType === 'return' ? 'Không tải được phiếu trả' : 'Không tải được phiếu mượn')
      setSlipModal({ open: false, loading: false, data: null })
    }
  }

  const openAssetHistory = async (asset) => {
    setHistoryModal({ open: true, asset, rows: [], loading: true })
    try {
      const res = await api.get(`/equipment-assets/${asset.id}/movements/`, { params: { page_size: 50 } })
      const data = getResponseData(res)
      const rows = Array.isArray(data) ? data : data?.results || []
      setHistoryModal({ open: true, asset, rows, loading: false })
    } catch {
      message.error('Không tải được lịch sử')
      setHistoryModal({ open: true, asset, rows: [], loading: false })
    }
  }

  const handleDeleteTask = async (task) => {
    if (!task?.slip_code) return
    try {
      await api.post('/equipment-movements/delete-slip/', {
        slip_code: task.slip_code,
        slip_type: task.task_type === 'return' ? 'return' : 'borrow',
      })
      message.success(
        task.task_type === 'return'
          ? `Đã xóa phiếu trả ${task.slip_code} — thiết bị mở lại trạng thái đang mượn`
          : `Đã xóa phiếu mượn ${task.slip_code} — thiết bị về kho`,
      )
      refreshAfterMovement()
    } catch (err) {
      message.error(errorText(err, 'Xóa phiếu thất bại'))
    }
  }

  // ---------- Loại / thiết bị ----------
  const handleSaveCategory = async () => {
    try {
      const values = await categoryForm.validateFields()
      const payload = {
        name: values.name.trim(),
        code: values.code?.trim() || null,
        description: values.description || '',
        stays_on_site: Boolean(values.stays_on_site),
      }
      if (categoryModal.editing) {
        await api.patch(`/equipment-asset-categories/${categoryModal.editing.id}/`, payload)
        message.success('Đã cập nhật loại')
      } else {
        await api.post('/equipment-asset-categories/', payload)
        message.success('Đã thêm loại công cụ - dụng cụ')
      }
      setCategoryModal({ open: false, editing: null })
      categoryForm.resetFields()
      refreshInventory()
    } catch (err) {
      if (err?.errorFields) return
      message.error(errorText(err, 'Không lưu được loại'))
    }
  }

  const handleDeleteCategory = async (cat) => {
    try {
      await api.delete(`/equipment-asset-categories/${cat.category_id}/`)
      message.success('Đã xóa loại')
      refreshInventory()
    } catch (err) {
      message.error(errorText(err, 'Không xóa được loại'))
    }
  }

  const handleSaveAsset = async () => {
    try {
      const values = await assetForm.validateFields()
      const payload = {
        name: values.name,
        category: values.category || assetModal.categoryId || null,
        notes: values.notes || '',
      }
      const code = (values.asset_code || '').trim()
      if (code) payload.asset_code = code
      if (assetModal.editing) {
        await api.patch(`/equipment-assets/${assetModal.editing.id}/`, payload)
        message.success('Đã cập nhật thiết bị')
      } else {
        await api.post('/equipment-assets/', payload)
        message.success('Đã thêm thiết bị')
      }
      setAssetModal({ open: false, categoryId: null, editing: null })
      assetForm.resetFields()
      refreshInventory()
    } catch (err) {
      if (err?.errorFields) return
      message.error(errorText(err, 'Không lưu được thiết bị'))
    }
  }

  const openAddAsset = (categoryId = null) => {
    assetForm.resetFields()
    if (categoryId) assetForm.setFieldsValue({ category: categoryId })
    setAssetModal({ open: true, categoryId, editing: null })
  }

  const openEditAsset = (asset) => {
    assetForm.setFieldsValue({
      category: asset.category,
      name: asset.name,
      asset_code: asset.asset_code,
      notes: asset.notes,
    })
    setAssetModal({ open: true, categoryId: asset.category, editing: asset })
  }

  const openAddCategory = () => {
    categoryForm.resetFields()
    setCategoryModal({ open: true, editing: null })
  }

  const openEditCategory = (row) => {
    const cat = categories.find((c) => c.id === row.category_id)
    categoryForm.setFieldsValue({
      name: row.name,
      code: row.code || cat?.code,
      description: cat?.description,
      stays_on_site: Boolean(cat?.stays_on_site),
    })
    setCategoryModal({ open: true, editing: { id: row.category_id, name: row.name } })
  }

  const handleUpdateNotes = async (asset, notes) => {
    const next = (notes || '').trim()
    const normalized = next === '—' ? '' : next
    if ((asset.notes || '') === normalized) return
    try {
      await api.patch(`/equipment-assets/${asset.id}/`, { notes: normalized })
      message.success('Đã cập nhật ghi chú')
      refreshInventory()
    } catch (err) {
      message.error(errorText(err, 'Không cập nhật được ghi chú'))
    }
  }

  /** Xóa lần lượt để biết chính xác cái nào lỗi (không dừng cả loạt khi một cái hỏng). */
  const handleDeleteAssets = async (assets) => {
    let ok = 0
    const failed = []
    for (const a of assets) {
      try {
        await api.delete(`/equipment-assets/${a.id}/`)
        ok += 1
      } catch (err) {
        failed.push(`${a.asset_code || a.name}: ${errorText(err, 'lỗi')}`)
      }
    }
    if (ok) message.success(ok === 1 ? 'Đã xóa thiết bị' : `Đã xóa ${ok} thiết bị`)
    if (failed.length) message.error(failed.join(' · '))
    setSelectedAssetKeys([])
    refreshInventory()
  }

  // Deep-link: /materials?id=<asset>
  useEffect(() => {
    const id = Number(searchParams.get('id'))
    if (!Number.isFinite(id) || id <= 0) return
    let cancelled = false
    ;(async () => {
      try {
        const { data } = await api.get(`/equipment-assets/${id}/`)
        if (cancelled || !data) return
        setActiveTab('assets')
        openEditAsset(data)
      } catch {
        message.error('Không tải được công cụ - dụng cụ')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          setSearchParams(next, { replace: true })
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // ---------- Thẻ số liệu ----------
  const statKey =
    activeTab === 'loans'
      ? loanFilter === 'all'
        ? 'loans'
        : loanFilter === 'due_soon'
          ? null
          : 'attention'
      : activeTab === 'assets'
        ? filters.lifecycle_status === 'in_stock'
          ? 'in_stock'
          : filters.lifecycle_group === LIFECYCLE_GROUP_EXCEPTION
            ? 'exception'
            : null
        : null

  const onStatClick = (key) => {
    if (key === 'loans' || key === 'attention') {
      setLoanFilter(key === 'attention' ? 'attention' : 'all')
      goTab('loans')
      return
    }
    const sameAgain = statKey === key
    setFilters((f) => ({
      ...f,
      category_id: undefined,
      lifecycle_status: !sameAgain && key === 'in_stock' ? 'in_stock' : undefined,
      lifecycle_group: !sameAgain && key === 'exception' ? LIFECYCLE_GROUP_EXCEPTION : undefined,
    }))
    goTab('assets')
  }

  // Cần thu hồi đứng đầu (việc phải làm); thẻ = 0 thì về màu trung tính, không gây chú ý
  const attentionAny = stats?.attention?.any ?? 0
  const exceptionCount = stats?.exception ?? 0
  const statItems = [
    {
      key: 'attention',
      label: 'Cần thu hồi',
      value: attentionAny,
      tone: attentionAny ? 'danger' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: stats?.attention
        ? attentionAny
          ? [
              stats.attention.overdue ? `${stats.attention.overdue} quá hạn` : null,
              stats.attention.work_done ? `${stats.attention.work_done} việc đã xong` : null,
              stats.attention.holder_inactive ? `${stats.attention.holder_inactive} người giữ đã nghỉ` : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Không có thiết bị cần thu về'
        : undefined,
    },
    {
      key: 'loans',
      label: 'Đang cho mượn',
      value: stats?.exported,
      tone: 'info',
      icon: <UserSwitchOutlined />,
      hint: stats?.borrower_count ? `${stats.borrower_count} người đang giữ` : undefined,
    },
    {
      key: 'in_stock',
      label: 'Sẵn trong kho',
      value: stats?.in_stock,
      suffix: stats?.total_active != null ? ` / ${stats.total_active}` : undefined,
      tone: 'success',
      icon: <InboxOutlined />,
      hint: stats?.total_active
        ? `${Math.round(((stats.in_stock || 0) / stats.total_active) * 100)}% thiết bị sẵn sàng xuất`
        : undefined,
    },
    {
      key: 'exception',
      label: 'Hỏng cần xử lý',
      value: exceptionCount,
      tone: exceptionCount ? 'warning' : 'neutral',
      icon: <ToolOutlined />,
      hint: 'Đang sửa / chờ thay',
    },
  ]

  // ---------- Xuất file theo tab ----------
  const historyRows = useMemo(
    () => groupHistoryTasks(movementHistory, historySubTab).flatMap((t) => t.items || []),
    [movementHistory, historySubTab],
  )
  const loansForExport =
    loanFilter === 'overdue'
      ? overdueLoans
      : loanFilter === 'attention'
        ? loans.filter((m) => (m.attention || []).length)
        : loanFilter === 'due_soon'
          ? loans.filter((m) => isDueSoon(m))
          : loans
  const loanExportName = { all: ['VatTu_DangMuon', 'VẬT TƯ ĐANG CHO MƯỢN'], due_soon: ['VatTu_SapToiHan', 'VẬT TƯ SẮP TỚI HẠN TRẢ'] }[loanFilter]
    || ['VatTu_CanThuHoi', 'VẬT TƯ CẦN THU HỒI']
  const exportItems =
    activeTab === 'loans'
      ? [
          { key: 'excel', label: 'Excel — đang mượn', onClick: () => exportMovementsExcel(loansForExport, loanExportName[0]) },
          { key: 'pdf', label: 'PDF — đang mượn', onClick: () => exportMovementsPdf(loansForExport, loanExportName[1]) },
        ]
      : activeTab === 'history'
        ? [
            {
              key: 'excel',
              label: 'Excel — lịch sử phiếu',
              onClick: () => exportMovementsExcel(historyRows, historySubTab === 'borrow' ? 'VatTu_PhieuMuon' : 'VatTu_PhieuTra'),
            },
            {
              key: 'pdf',
              label: 'PDF — lịch sử phiếu',
              onClick: () =>
                exportMovementsPdf(
                  historyRows,
                  historySubTab === 'borrow' ? 'LỊCH SỬ PHIẾU MƯỢN VẬT TƯ' : 'LỊCH SỬ PHIẾU TRẢ VẬT TƯ',
                ),
            },
          ]
        : [
            { key: 'excel', label: 'Excel — danh sách công cụ - dụng cụ', onClick: () => exportAssetListExcel(tableRows) },
            { key: 'pdf', label: 'PDF — danh sách công cụ - dụng cụ', onClick: () => exportAssetListPdf(tableRows) },
          ]

  const attentionCount = loans.filter((m) => (m.attention || []).length).length

  const tabItems = [
    {
      key: 'loans',
      label: (
        <TabLabel
          icon={attentionCount ? <AlertOutlined /> : <UserSwitchOutlined />}
          label="Đang mượn"
          count={attentionCount && !isMobile ? `${loans.length} · ${attentionCount} cần thu hồi` : loans.length}
          tone={attentionCount ? 'danger' : 'neutral'}
        />
      ),
      children: (
        <LoansTab
          loans={loans}
          loading={loansLoading}
          canEdit={canEdit}
          filterMode={loanFilter}
          setFilterMode={setLoanFilter}
          onCheckin={(rows) => openCheckin(rows.map(movementToReturnItem))}
          onExtend={(rows) => openExtend(rows.map(movementToReturnItem))}
          onTransfer={(row) => openTransfer(movementToTransferAsset(row))}
          onOpenSlip={openSlipModal}
        />
      ),
    },
    {
      key: 'assets',
      label: <TabLabel icon={<FolderOutlined />} label={isMobile ? 'Kho' : 'Kho thiết bị'} count={stats?.total_active} />,
      children: (
        <InventoryTab
          filters={filters}
          setFilters={setFilters}
          categories={categories}
          stats={stats}
          loading={loading}
          tableRows={tableRows}
          selectedAssetKeys={selectedAssetKeys}
          setSelectedAssetKeys={setSelectedAssetKeys}
          selectedAssets={selectedAssets}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          onBulkCheckout={openCheckout}
          onBulkCheckin={(assets) => openCheckin(assets.map(assetToReturnItem))}
          onDeleteAssets={handleDeleteAssets}
          onEditAsset={openEditAsset}
          onAddCategory={openAddCategory}
          onAddAsset={openAddAsset}
          onEditCategory={openEditCategory}
          onDeleteCategory={handleDeleteCategory}
          onOpenCheckout={(row) => openCheckout([row])}
          onOpenCheckin={(row) => openCheckin([assetToReturnItem(row)])}
          onOpenTransfer={openTransfer}
          onOpenExtend={(row) => openExtend([assetToReturnItem(row)])}
          onLifecycleAction={handleLifecycleAction}
          onOpenAssetHistory={openAssetHistory}
          onToggleLocationLock={handleToggleLocationLock}
          onUpdateNotes={handleUpdateNotes}
        />
      ),
    },
    {
      key: 'history',
      label: <TabLabel icon={<HistoryOutlined />} label={isMobile ? 'Lịch sử' : 'Phiếu mượn / trả'} />,
      children: (
        <HistoryTab
          historyFilters={historyFilters}
          setHistoryFilters={setHistoryFilters}
          historyLoading={historyLoading}
          movementHistory={movementHistory}
          treeData={treeData}
          categories={categories}
          canEdit={canEdit}
          canDelete={canDelete}
          onOpenSlip={openSlipModal}
          onDeleteTask={handleDeleteTask}
          onOpenCheckin={(mov) => openCheckin([movementToReturnItem(mov)])}
          historySubTab={historySubTab}
          setHistorySubTab={setHistorySubTab}
        />
      ),
    },
  ]

  return (
    <div className="materials-page">
      <MaterialsHero
        canCreate={canCreate}
        canEdit={canEdit}
        onCheckout={() => openCheckout([])}
        onCheckin={() => {
          openCheckin([])
          if (!loans.length) message.info('Hiện không có thiết bị nào đang cho mượn')
        }}
        onAddAsset={() => openAddAsset(null)}
        onAddCategory={openAddCategory}
        onRefresh={refreshAll}
        exportItems={exportItems}
      />

      <StatCards items={statItems} activeKey={statKey} onItemClick={onStatClick} loading={!stats} />

      <Card className="materials-panel">
        <Tabs className="materials-tabs" activeKey={activeTab} items={tabItems} onChange={goTab} />
      </Card>

      <SlipModal
        open={slipModal.open}
        loading={slipModal.loading}
        data={slipModal.data}
        canEdit={canEdit}
        onReturnOpen={(rows) => openCheckin(rows.map(movementToReturnItem))}
        onCancel={() => setSlipModal({ open: false, loading: false, data: null })}
      />

      <AssetHistoryModal
        open={historyModal.open}
        asset={historyModal.asset}
        rows={historyModal.rows}
        loading={historyModal.loading}
        onCancel={() => setHistoryModal({ open: false, asset: null, rows: [], loading: false })}
      />

      <CategoryFormModal
        open={categoryModal.open}
        editing={categoryModal.editing}
        form={categoryForm}
        onOk={handleSaveCategory}
        onCancel={() => setCategoryModal({ open: false, editing: null })}
      />

      <AssetFormModal
        open={assetModal.open}
        editing={assetModal.editing}
        categories={categories}
        form={assetForm}
        onOk={handleSaveAsset}
        onCancel={() => setAssetModal({ open: false, categoryId: null, editing: null })}
      />

      <CheckoutModal
        open={checkoutOpen}
        inStockAssets={inStockAssets}
        categories={categories}
        buildings={buildings}
        submitting={submitting}
        form={checkoutForm}
        projects={projects}
        constructionWorks={constructionWorks}
        repairs={repairs}
        incidents={incidents}
        borrowerUsers={borrowerUsers}
        borrowerHint={borrowerHint}
        setBorrowerHint={setBorrowerHint}
        onFetchBorrowerContext={(id, type) => fetchBorrowerContext(id, type, checkoutForm)}
        onOk={handleCheckout}
        onCancel={() => {
          setCheckoutOpen(false)
          setBorrowerHint(null)
        }}
      />

      <TransferModal
        open={transferModal.open}
        asset={transferModal.asset}
        form={transferForm}
        submitting={submitting}
        buildings={buildings}
        projects={projects}
        constructionWorks={constructionWorks}
        borrowerUsers={borrowerUsers}
        borrowerHint={borrowerHint}
        setBorrowerHint={setBorrowerHint}
        onFetchBorrowerContext={(id, type) => fetchBorrowerContext(id, type, transferForm, transferModal.asset?.checkout_at)}
        onOk={handleTransfer}
        onCancel={() => {
          setTransferModal({ open: false, asset: null })
          setBorrowerHint(null)
        }}
      />

      <ExtendModal
        open={extendModal.open}
        items={extendModal.items}
        submitting={submitting}
        onOk={handleExtend}
        onCancel={() => setExtendModal({ open: false, items: [] })}
      />

      <CheckinModal
        open={checkinModal.open}
        items={checkinModal.items}
        loans={loans}
        submitting={submitting}
        onOk={handleCheckin}
        onCancel={() => setCheckinModal({ open: false, items: [] })}
      />
    </div>
  )
}

export default MaterialsPage
