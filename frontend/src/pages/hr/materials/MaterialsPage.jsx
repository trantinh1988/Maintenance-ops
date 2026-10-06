import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Form, Space, Tabs, message } from 'antd'
import {
  FileExcelOutlined,
  FilePdfOutlined,
  FolderOutlined,
  HistoryOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData } from '../../../utils/api'
import useModulePermission from '../../../hooks/useModulePermission'
import { useIsMobile } from '../../../hooks/useIsMobile'
import useMaterialsData from './hooks/useMaterialsData'
import MaterialsHero from './components/MaterialsHero'
import MaterialsStats from './components/MaterialsStats'
import InventoryTab from './components/InventoryTab'
import HistoryTab from './components/HistoryTab'
import OverdueTab from './components/OverdueTab'
import CategoryFormModal from './components/modals/CategoryFormModal'
import AssetFormModal from './components/modals/AssetFormModal'
import CheckoutModal from './components/modals/CheckoutModal'
import TransferModal from './components/modals/TransferModal'
import CheckinModal from './components/modals/CheckinModal'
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
import { compareAssetsByActionPriority } from './constants'
import './materialsPage.css'

const MATERIALS_TABS = new Set(['assets', 'history', 'overdue'])

const MaterialsPage = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('materials')
  const isMobile = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTab = MATERIALS_TABS.has(searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'assets'
  const [activeTab, setActiveTab] = useState(initialTab)
  const [historySubTab, setHistorySubTab] = useState('borrow')
  const {
    stats,
    treeData,
    categories,
    overdue,
    overdueTotal,
    loading,
    filters,
    setFilters,
    applyCategoryStatFilter,
    movementHistory,
    historyLoading,
    historyFilters,
    setHistoryFilters,
    ensureOverdueLoaded,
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
  } = useMaterialsData()

  const [categoryModal, setCategoryModal] = useState({ open: false, editing: null })
  const [assetModal, setAssetModal] = useState({ open: false, categoryId: null, editing: null })
  const [checkoutModal, setCheckoutModal] = useState({ open: false, asset: null })
  const [checkinModal, setCheckinModal] = useState({ open: false, asset: null })
  const [transferModal, setTransferModal] = useState({ open: false, asset: null })
  const [historyModal, setHistoryModal] = useState({ open: false, asset: null, rows: [], loading: false })
  const [slipModal, setSlipModal] = useState({ open: false, loading: false, data: null })
  const [borrowerHint, setBorrowerHint] = useState(null)
  const [selectedAssetKeys, setSelectedAssetKeys] = useState([])

  const [categoryForm] = Form.useForm()
  const [assetForm] = Form.useForm()
  const [checkoutForm] = Form.useForm()
  const [checkinForm] = Form.useForm()
  const [transferForm] = Form.useForm()

  const tableRows = useMemo(
    () =>
      treeData.map((cat) => ({
        ...cat,
        key: cat.key || cat.id,
        children: [...(cat.children || [])]
          .sort(compareAssetsByActionPriority)
          .map((a) => ({
            ...a,
            key: `asset-${a.id}`,
            is_category: false,
          })),
      })),
    [treeData]
  )

  const flatAssets = useMemo(() => tableRows.flatMap((cat) => cat.children || []), [tableRows])

  const selectedAssets = useMemo(
    () => flatAssets.filter((a) => selectedAssetKeys.includes(a.key)),
    [flatAssets, selectedAssetKeys]
  )

  const fetchBorrowerContext = async (
    borrowerId,
    destinationType,
    targetForm = checkoutForm,
    minCheckoutAt = null,
  ) => {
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
      if (Object.keys(patch).length) {
        targetForm.setFieldsValue(patch)
      }
      setBorrowerHint(res.data)
      return res.data
    } catch (err) {
      setBorrowerHint(null)
      const data = err?.response?.data
      const msg = data?.borrower_id
        ? Array.isArray(data.borrower_id)
          ? data.borrower_id[0]
          : data.borrower_id
        : null
      if (msg) message.warning(msg)
    }
  }

  const openSlipModal = async (slipCode, slipType = 'borrow') => {
    if (!slipCode) {
      message.warning('Không có số phiếu')
      return
    }
    setSlipModal({ open: true, loading: true, data: null })
    try {
      const res = await api.get('/equipment-movements/slip/', {
        params: { slip_code: slipCode, slip_type: slipType },
      })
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
      const sorted = [...rows].sort((a, b) => {
        const ta = a.checkout_at ? dayjs(a.checkout_at).valueOf() : a.id || 0
        const tb = b.checkout_at ? dayjs(b.checkout_at).valueOf() : b.id || 0
        return tb - ta
      })
      setHistoryModal({ open: true, asset, rows: sorted, loading: false })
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
          : `Đã xóa phiếu mượn ${task.slip_code} — thiết bị về kho`
      )
      refreshAfterMovement()
    } catch (err) {
      const data = err?.response?.data
      const msg =
        data?.detail ||
        (typeof data === 'object' ? Object.values(data).flat().join(' ') : null) ||
        'Xóa task thất bại'
      message.error(msg)
    }
  }

  const handleSaveCategory = async () => {
    try {
      const values = await categoryForm.validateFields()
      const payload = {
        name: values.name.trim(),
        code: values.code?.trim() || null,
        description: values.description || '',
      }
      if (categoryModal.editing) {
        await api.patch(`/equipment-asset-categories/${categoryModal.editing.id}/`, payload)
        message.success('Đã cập nhật loại')
      } else {
        await api.post('/equipment-asset-categories/', payload)
        message.success('Đã thêm loại vật tư')
      }
      setCategoryModal({ open: false, editing: null })
      categoryForm.resetFields()
      refreshInventory()
    } catch (err) {
      if (err?.errorFields) return
      const data = err?.response?.data
      message.error(data?.name?.[0] || data?.detail || 'Không lưu được loại')
    }
  }

  const handleDeleteCategory = async (cat) => {
    try {
      await api.delete(`/equipment-asset-categories/${cat.category_id}/`)
      message.success('Đã xóa loại')
      refreshInventory()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không xóa được loại')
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
      const data = err?.response?.data
      const msg =
        typeof data === 'object' && data
          ? Object.values(data).flat().join(' ')
          : data?.detail || 'Không lưu được thiết bị'
      message.error(msg)
    }
  }

  const handleCheckout = async () => {
    try {
      const values = await checkoutForm.validateFields()
      const uiDest = values.destination_type
      const siteRef = values.site_ref

      let destinationType = uiDest
      let projectId = values.project_id || undefined
      let constructionWorkId = values.construction_work_id || undefined
      let repairId = values.repair_id || undefined

      if (uiDest === 'construction_site') {
        if (typeof siteRef === 'string' && siteRef.startsWith('project:')) {
          destinationType = 'project'
          projectId = Number(siteRef.split(':')[1]) || projectId
          constructionWorkId = undefined
          repairId = undefined
        } else if (typeof siteRef === 'string' && siteRef.startsWith('construction:')) {
          destinationType = 'construction'
          constructionWorkId = Number(siteRef.split(':')[1]) || constructionWorkId
          projectId = undefined
          repairId = undefined
        } else if (projectId) {
          destinationType = 'project'
          constructionWorkId = undefined
          repairId = undefined
        } else if (constructionWorkId) {
          destinationType = 'construction'
          projectId = undefined
          repairId = undefined
        } else {
          message.warning('Chọn công trình')
          return
        }
      } else if (uiDest === 'incident_repair') {
        if (typeof siteRef === 'string' && siteRef.startsWith('repair:')) {
          destinationType = 'repair'
          repairId = Number(siteRef.split(':')[1]) || repairId
          projectId = undefined
          constructionWorkId = undefined
        } else if (typeof siteRef === 'string' && siteRef.startsWith('incident:')) {
          destinationType = 'incident'
          repairId = undefined
          projectId = undefined
          constructionWorkId = undefined
        } else if (repairId) {
          destinationType = 'repair'
          projectId = undefined
          constructionWorkId = undefined
        } else {
          message.warning('Chọn công trình')
          return
        }
      } else if (uiDest === 'maintenance' || uiDest === 'personal') {
        destinationType = uiDest
        projectId = undefined
        constructionWorkId = undefined
        repairId = undefined
      }

      const payload = {
        asset_id: checkoutModal.asset.id,
        destination_type: destinationType,
        borrower_id: values.borrower_id,
        project_id: projectId,
        construction_work_id: constructionWorkId,
        repair_id: repairId,
        checkout_at: values.checkout_at ? values.checkout_at.toISOString() : undefined,
        expected_return_at: values.expected_return_at ? values.expected_return_at.toISOString() : undefined,
        condition_out: values.condition_out || 'good',
        handover_notes_out: values.handover_notes_out || '',
        purpose_label: values.purpose_label || '',
        location_locked: Boolean(values.location_locked) && destinationType !== 'personal',
      }
      await api.post('/equipment-movements/checkout/', payload)
      message.success('Đã xuất kho')
      setCheckoutModal({ open: false, asset: null })
      setBorrowerHint(null)
      checkoutForm.resetFields()
      refreshAfterMovement()
    } catch (err) {
      if (err?.errorFields) return
      const data = err?.response?.data
      message.error(typeof data === 'object' ? Object.values(data).flat().join(' ') : 'Xuất kho thất bại')
    }
  }

  const handleCheckin = async () => {
    try {
      const values = await checkinForm.validateFields()
      const movementId = checkinModal.asset?.current_movement
      if (!movementId) {
        message.error('Không tìm thấy phiếu mượn đang mở')
        return
      }
      const res = await api.post(`/equipment-movements/${movementId}/checkin/`, {
        condition_in: values.condition_in || 'good',
        damage_flag: Boolean(values.damage_flag),
        replace_flag: Boolean(values.replace_flag),
        handover_notes_in: values.handover_notes_in || '',
      })
      const repairId = res.data?.created_repair_id
      message.success(repairId ? `Đã trả kho — tạo phiếu sửa chữa #${repairId}` : 'Đã trả kho')
      setCheckinModal({ open: false, asset: null })
      checkinForm.resetFields()
      refreshAfterMovement()
    } catch (err) {
      if (err?.errorFields) return
      const data = err?.response?.data
      message.error(typeof data === 'object' ? Object.values(data).flat().join(' ') : 'Trả kho thất bại')
    }
  }

  const handleTransfer = async () => {
    try {
      const values = await transferForm.validateFields()
      const movementId = transferModal.asset?.current_movement
      if (!movementId) {
        message.error('Không tìm thấy phiếu mượn đang mở')
        return
      }
      await api.post(`/equipment-movements/${movementId}/transfer/`, {
        destination_type: values.destination_type,
        borrower_id: values.borrower_id,
        project_id: values.project_id || undefined,
        construction_work_id: values.construction_work_id || undefined,
        expected_return_at: values.expected_return_at ? values.expected_return_at.toISOString() : undefined,
        purpose_label: values.purpose_label || '',
        handover_notes: values.handover_notes || '',
        location_locked: Boolean(values.location_locked) && values.destination_type !== 'personal',
      })
      message.success('Đã chuyển thiết bị')
      setTransferModal({ open: false, asset: null })
      setBorrowerHint(null)
      transferForm.resetFields()
      refreshAfterMovement()
    } catch (err) {
      if (err?.errorFields) return
      const data = err?.response?.data
      message.error(typeof data === 'object' ? Object.values(data).flat().join(' ') : 'Chuyển thất bại')
    }
  }

  const handleToggleLocationLock = async (asset) => {
    const movementId = asset?.current_movement
    if (!movementId) {
      message.error('Không tìm thấy phiếu mượn đang mở')
      return
    }
    const next = !asset.location_locked
    try {
      await api.post(`/equipment-movements/${movementId}/location-lock/`, {
        location_locked: next,
      })
      message.success(
        next
          ? 'Đã cố định thiết bị tại công trình trên phiếu'
          : 'Đã bỏ cố định. Thiết bị đi theo người giữ giữa các công trình cùng loại.',
      )
      refreshAfterMovement()
    } catch (err) {
      const data = err?.response?.data
      message.error(typeof data === 'object' ? Object.values(data).flat().join(' ') : 'Không cập nhật được')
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
      const data = err?.response?.data
      message.error(typeof data === 'object' ? Object.values(data).flat().join(' ') : 'Cập nhật thất bại')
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

  // Deep-link: /materials?id=
  useEffect(() => {
    const raw = searchParams.get('id')
    if (!raw) return
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return

    let cancelled = false
    ;(async () => {
      try {
        const { data } = await api.get(`/equipment-assets/${id}/`)
        if (cancelled || !data) return
        setActiveTab('assets')
        openEditAsset(data)
      } catch {
        message.error('Không tải được vật tư')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          setSearchParams(next, { replace: true })
        }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleUpdateNotes = async (asset, notes) => {
    const next = (notes || '').trim()
    const normalized = next === '—' ? '' : next
    if ((asset.notes || '') === normalized) return
    try {
      await api.patch(`/equipment-assets/${asset.id}/`, { notes: normalized })
      message.success('Đã cập nhật ghi chú')
      refreshInventory()
    } catch (err) {
      const data = err?.response?.data
      message.error(
        typeof data === 'object' && data
          ? Object.values(data).flat().join(' ')
          : data?.detail || 'Không cập nhật được ghi chú',
      )
    }
  }

  const handleSelectedEdit = () => {
    if (selectedAssets.length !== 1) {
      message.warning('Chọn đúng 1 thiết bị để sửa')
      return
    }
    openEditAsset(selectedAssets[0])
  }

  const handleSelectedDelete = async () => {
    const deletable = selectedAssets.filter((a) => a.lifecycle_status === 'in_stock')
    if (!deletable.length) {
      message.warning('Chỉ xóa được thiết bị đang trong kho')
      return
    }
    if (deletable.length < selectedAssets.length) {
      message.warning('Bỏ qua thiết bị không ở trạng thái trong kho')
    }
    try {
      await Promise.all(deletable.map((a) => api.delete(`/equipment-assets/${a.id}/`)))
      message.success(deletable.length === 1 ? 'Đã xóa thiết bị' : `Đã xóa ${deletable.length} thiết bị`)
      setSelectedAssetKeys([])
      refreshInventory()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không xóa được thiết bị')
    }
  }

  const openEditCategory = (row) => {
    const cat = categories.find((c) => c.id === row.category_id)
    categoryForm.setFieldsValue({
      name: row.name,
      code: row.code || cat?.code,
      description: cat?.description,
    })
    setCategoryModal({ open: true, editing: { id: row.category_id, name: row.name } })
  }

  const openCheckoutModal = (row) => {
    checkoutForm.resetFields()
    setBorrowerHint(null)
    checkoutForm.setFieldsValue({
      destination_type: 'construction_site',
      condition_out: 'good',
      checkout_at: dayjs(),
      location_locked: false,
    })
    setCheckoutModal({ open: true, asset: row })
    ensureLookups()
  }

  const openCheckinModal = (row) => {
    checkinForm.resetFields()
    checkinForm.setFieldsValue({
      condition_in: 'good',
      damage_flag: false,
      replace_flag: false,
    })
    setCheckinModal({ open: true, asset: row })
  }

  /** Mở modal trả từ dòng movement trên tab Lịch sử (id = movement đang open). */
  const openCheckinFromMovement = (mov) => {
    openCheckinModal({
      name: mov.asset_name,
      code: mov.asset_code,
      current_movement: mov.id,
    })
  }

  const openTransferModal = (row) => {
    transferForm.resetFields()
    setBorrowerHint(null)
    transferForm.setFieldsValue({
      destination_type: 'maintenance',
      borrower_id: row.current_holder,
      location_locked: Boolean(row.location_locked),
    })
    setTransferModal({ open: true, asset: row })
    ensureLookups()
    if (row.current_holder) {
      fetchBorrowerContext(row.current_holder, 'maintenance', transferForm, row.checkout_at)
    }
  }

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (MATERIALS_TABS.has(tab) && tab !== activeTab) {
      setActiveTab(tab)
    }
  }, [searchParams, activeTab])

  useEffect(() => {
    if (activeTab === 'overdue') ensureOverdueLoaded()
    if (activeTab === 'history') ensureHistoryLoaded()
  }, [activeTab, ensureOverdueLoaded, ensureHistoryLoaded])

  const handleTabChange = (key) => {
    setActiveTab(key)
    if (key === 'overdue') ensureOverdueLoaded()
    if (key === 'history') ensureHistoryLoaded()
    const next = new URLSearchParams(searchParams)
    if (key === 'assets') next.delete('tab')
    else next.set('tab', key)
    setSearchParams(next, { replace: true })
  }

  const historyExportRows = useMemo(() => {
    const tasks = groupHistoryTasks(movementHistory, historySubTab)
    return tasks.flatMap((t) => t.items || [])
  }, [movementHistory, historySubTab])

  const isBorrowHistory = historySubTab === 'borrow'
  const historyExportPrefix = isBorrowHistory ? 'VatTu_PhieuMuon' : 'VatTu_PhieuTra'
  const historyExportTitle = isBorrowHistory
    ? 'LỊCH SỬ PHIẾU MƯỢN VẬT TƯ'
    : 'LỊCH SỬ PHIẾU TRẢ VẬT TƯ'

  const historyTabExtra = !isMobile && activeTab === 'history' ? (
    <Space size={8} className="materials-tabs-extra">
      <Button
        icon={<FileExcelOutlined />}
        onClick={() => exportMovementsExcel(historyExportRows, historyExportPrefix)}
      >
        Xuất Excel
      </Button>
      <Button
        icon={<FilePdfOutlined />}
        onClick={() => exportMovementsPdf(historyExportRows, historyExportTitle)}
      >
        Xuất PDF
      </Button>
    </Space>
  ) : null

  const tabItems = [
    {
      key: 'assets',
      label: (
        <span>
          <FolderOutlined style={{ marginRight: 6 }} />
          Danh sách vật tư
        </span>
      ),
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
          onEditSelected={handleSelectedEdit}
          onDeleteSelected={handleSelectedDelete}
          onAddAsset={openAddAsset}
          onEditCategory={openEditCategory}
          onDeleteCategory={handleDeleteCategory}
          onOpenCheckout={openCheckoutModal}
          onOpenCheckin={openCheckinModal}
          onOpenTransfer={openTransferModal}
          onLifecycleAction={handleLifecycleAction}
          onOpenAssetHistory={openAssetHistory}
          onToggleLocationLock={handleToggleLocationLock}
          onUpdateNotes={handleUpdateNotes}
        />
      ),
    },
    {
      key: 'history',
      label: (
        <span>
          <HistoryOutlined style={{ marginRight: 6 }} />
          Lịch sử mượn / trả
        </span>
      ),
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
          onOpenCheckin={openCheckinFromMovement}
          historySubTab={historySubTab}
          setHistorySubTab={setHistorySubTab}
        />
      ),
    },
    {
      key: 'overdue',
      label: (
        <span>
          <WarningOutlined style={{ marginRight: 6 }} />
          Cảnh báo quá hạn{' '}
          {(stats?.overdue ?? overdueTotal) > 0 && (
            <Badge count={stats?.overdue ?? overdueTotal} size="small" overflowCount={999} />
          )}
        </span>
      ),
      children: <OverdueTab overdue={overdue} overdueTotal={overdueTotal} />,
    },
  ]

  return (
    <div className="materials-page">
      <MaterialsHero
        canCreate={canCreate}
        onExportExcel={() => exportAssetListExcel(tableRows)}
        onExportPdf={() => exportAssetListPdf(tableRows)}
        onRefresh={refreshAll}
        onAddCategory={() => {
          categoryForm.resetFields()
          setCategoryModal({ open: true, editing: null })
        }}
        onAddAsset={() => openAddAsset(null)}
      />

      <MaterialsStats
        categories={categories}
        stats={stats}
        filters={filters}
        onFilterChange={(categoryId, stockScope) => {
          applyCategoryStatFilter(categoryId, stockScope)
          if (activeTab !== 'assets') {
            setActiveTab('assets')
            setSearchParams(
              (prev) => {
                const next = new URLSearchParams(prev)
                next.set('tab', 'assets')
                return next
              },
              { replace: true },
            )
          }
        }}
      />

      <Card className="materials-panel">
        <Tabs
          className="materials-tabs"
          activeKey={activeTab}
          items={tabItems}
          onChange={handleTabChange}
          tabBarExtraContent={historyTabExtra}
        />
      </Card>

      <SlipModal
        open={slipModal.open}
        loading={slipModal.loading}
        data={slipModal.data}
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
        open={checkoutModal.open}
        asset={checkoutModal.asset}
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
          setCheckoutModal({ open: false, asset: null })
          setBorrowerHint(null)
        }}
      />

      <TransferModal
        open={transferModal.open}
        asset={transferModal.asset}
        form={transferForm}
        projects={projects}
        constructionWorks={constructionWorks}
        borrowerUsers={borrowerUsers}
        borrowerHint={borrowerHint}
        setBorrowerHint={setBorrowerHint}
        onFetchBorrowerContext={(id, type) =>
          fetchBorrowerContext(id, type, transferForm, transferModal.asset?.checkout_at)
        }
        onOk={handleTransfer}
        onCancel={() => {
          setTransferModal({ open: false, asset: null })
          setBorrowerHint(null)
        }}
      />

      <CheckinModal
        open={checkinModal.open}
        asset={checkinModal.asset}
        form={checkinForm}
        onOk={handleCheckin}
        onCancel={() => setCheckinModal({ open: false, asset: null })}
      />
    </div>
  )
}

export default MaterialsPage
