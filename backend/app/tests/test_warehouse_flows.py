"""Quản lý công cụ - dụng cụ: xuất / trả nhiều thiết bị, kiểm tra nghiệp vụ và tin Telegram xác nhận."""
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import (
    Building,
    EquipmentAsset,
    EquipmentMovement,
    Incident,
    Organization,
    Repair,
    SystemType,
    TelegramMessageLog,
    TelegramSettings,
    User,
)
from app.secret_box import encrypt_secret

SEND = 'app.services.telegram_service.send_text'


class WarehouseFlowTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.suffix = suffix
        self.admin = User.objects.create_user(
            username=f'wh_admin_{suffix}', email=f'wh_admin_{suffix}@test.com',
            password='test', full_name='Thủ kho', role='admin',
        )
        self.worker = User.objects.create_user(
            username=f'wh_worker_{suffix}', email=f'wh_worker_{suffix}@test.com',
            password='test', full_name='Thợ A', role='technician', telegram_chat_id=501,
        )
        self.worker2 = User.objects.create_user(
            username=f'wh_worker2_{suffix}', email=f'wh_worker2_{suffix}@test.com',
            password='test', full_name='Thợ B', role='technician', telegram_chat_id=502,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        TelegramSettings.objects.update_or_create(
            pk=1, defaults={'is_active': True, 'bot_token': encrypt_secret('123:abc')},
        )
        self.assets = [
            EquipmentAsset.objects.create(asset_code=f'T{suffix}-{i}', name=f'Máy khoan {i}')
            for i in range(3)
        ]

    def _checkout(self, assets, borrower=None, **extra):
        payload = {
            'asset_ids': [a.id for a in assets],
            'destination_type': 'personal',
            'borrower_id': (borrower or self.worker).id,
            **extra,
        }
        return self.client.post('/api/equipment-movements/checkout-batch/', payload, format='json')

    def test_batch_checkout_shares_one_slip_and_sends_one_message(self):
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self._checkout(self.assets[:2])
        self.assertEqual(resp.status_code, 201, resp.data)
        codes = set(EquipmentMovement.objects.values_list('slip_code', flat=True))
        self.assertEqual(codes, {resp.data['slip_code']})
        self.assertEqual(send.call_count, 1)
        chat_id, text = send.call_args.args[1], send.call_args.args[2]
        self.assertEqual(chat_id, 501)
        self.assertIn('Xác nhận mượn công cụ - dụng cụ', text)
        self.assertIn(self.assets[0].asset_code, text)
        self.assertIn(self.assets[1].asset_code, text)
        log = TelegramMessageLog.objects.get()
        self.assertEqual(log.kind, TelegramMessageLog.KIND_WAREHOUSE)
        self.assertEqual(log.status, TelegramMessageLog.STATUS_SENT)

    def test_open_loans_carry_borrower_team(self):
        """Tab Đang mượn tách Kỹ thuật / Đội ngoài theo phòng ban người mượn (luật Lịch công tác)."""
        self.worker2.department = 'Đội ngoài'
        self.worker2.save(update_fields=['department'])
        self.assertEqual(self._checkout(self.assets[:1]).status_code, 201)
        self.assertEqual(self._checkout(self.assets[1:2], borrower=self.worker2).status_code, 201)
        res = self.client.get('/api/equipment-movements/', {'status': 'open', 'page_size': 100})
        rows = res.data['results'] if isinstance(res.data, dict) else res.data
        teams = {r['borrower']: r['borrower_team'] for r in rows}
        self.assertEqual(teams[self.worker.id], 'tech')
        self.assertEqual(teams[self.worker2.id], 'external')

    def test_batch_checkout_is_all_or_nothing(self):
        busy = self.assets[2]
        busy.lifecycle_status = EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL
        busy.save()
        resp = self._checkout(self.assets)
        self.assertEqual(resp.status_code, 400)
        self.assertIn(busy.asset_code, str(resp.data))
        self.assertFalse(EquipmentMovement.objects.exists())
        self.assertEqual(
            EquipmentAsset.objects.filter(lifecycle_status=EquipmentAsset.LIFECYCLE_IN_STOCK).count(), 2,
        )

    def test_rejects_terminated_borrower(self):
        self.worker.is_terminated = True
        self.worker.save()
        resp = self._checkout(self.assets[:1])
        self.assertEqual(resp.status_code, 400)
        self.assertIn('borrower_id', resp.data)

    def test_repair_checkout_is_allocation_not_broken(self):
        repair = Repair.objects.create(
            equipment_name='Tủ điện', building_name='Nhà máy X', status='in_progress',
            receive_date=timezone.now(), created_by=self.admin,
        )
        resp = self._checkout(self.assets[:1], destination_type='repair', repair_id=repair.id)
        self.assertEqual(resp.status_code, 201, resp.data)
        asset = EquipmentAsset.objects.get(pk=self.assets[0].pk)
        self.assertEqual(asset.lifecycle_status, EquipmentAsset.LIFECYCLE_ALLOCATED_REPAIR)
        mov = EquipmentMovement.objects.get()
        resp = self.client.post(f'/api/equipment-movements/{mov.id}/checkin/', {}, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        asset.refresh_from_db()
        self.assertEqual(asset.lifecycle_status, EquipmentAsset.LIFECYCLE_IN_STOCK)

    def test_incident_checkout_uses_selected_incident_site(self):
        org = Organization.objects.create(name=f'Org {self.suffix}', code=f'O{self.suffix}')
        building = Building.objects.create(
            organization=org, name=f'Tòa {self.suffix}', code=f'B{self.suffix}', building_type='building',
        )
        system = SystemType.objects.create(code=f'EL-{self.suffix}', name='Điện')
        incident = Incident.objects.create(
            building=building, system_type=system, title='Mất điện tầng 3', status='open',
        )
        resp = self._checkout(self.assets[:1], destination_type='incident', incident_id=incident.id)
        self.assertEqual(resp.status_code, 201, resp.data)
        mov = EquipmentMovement.objects.get()
        self.assertEqual(mov.building_id, building.id)
        self.assertIn('Mất điện tầng 3', mov.purpose_label)

    def test_string_false_flags_do_not_create_repair(self):
        self._checkout(self.assets[:1])
        mov = EquipmentMovement.objects.get()
        resp = self.client.post(
            f'/api/equipment-movements/{mov.id}/checkin/',
            {'damage_flag': 'false', 'replace_flag': 'false'},
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertFalse(Repair.objects.exists())
        self.assertEqual(
            EquipmentAsset.objects.get(pk=self.assets[0].pk).lifecycle_status,
            EquipmentAsset.LIFECYCLE_IN_STOCK,
        )

    def test_return_before_checkout_rejected(self):
        self._checkout(self.assets[:1])
        mov = EquipmentMovement.objects.get()
        early = (mov.checkout_at - timedelta(days=1)).isoformat()
        resp = self.client.post(
            f'/api/equipment-movements/{mov.id}/checkin/', {'actual_return_at': early}, format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn('actual_return_at', resp.data)

    def test_batch_checkin_one_slip_per_borrower_and_lists_remaining(self):
        self._checkout(self.assets[:2])
        self._checkout(self.assets[2:], borrower=self.worker2)
        first, second, third = EquipmentMovement.objects.order_by('id')
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post('/api/equipment-movements/checkin-batch/', {
                'movement_ids': [first.id, third.id],
                'items': [{'movement_id': third.id, 'condition_in': 'damaged', 'damage_flag': True}],
            }, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(len(resp.data['return_slip_codes']), 2)
        self.assertEqual(len(resp.data['created_repair_ids']), 1)
        texts = {call.args[1]: call.args[2] for call in send.call_args_list}
        self.assertEqual(set(texts), {501, 502})
        self.assertIn('Xác nhận trả công cụ - dụng cụ', texts[501])
        self.assertIn('Còn đang mượn (1)', texts[501])
        self.assertIn(second.asset.asset_code, texts[501])
        self.assertIn('phiếu sửa chữa', texts[502])
        self.assertIn('Không còn công cụ - dụng cụ nào đang mượn', texts[502])

    def test_transfer_notifies_new_and_old_holder(self):
        self._checkout(self.assets[:1])
        mov = EquipmentMovement.objects.get()
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post(f'/api/equipment-movements/{mov.id}/transfer/', {
                'destination_type': 'personal', 'borrower_id': self.worker2.id,
            }, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        texts = {call.args[1]: call.args[2] for call in send.call_args_list}
        self.assertIn('Nhận bàn giao công cụ - dụng cụ', texts[502])
        self.assertIn('Đã chuyển công cụ - dụng cụ', texts[501])
        self.assertEqual(EquipmentAsset.objects.get(pk=self.assets[0].pk).current_holder_id, self.worker2.id)

    def test_no_message_when_bot_inactive(self):
        TelegramSettings.objects.filter(pk=1).update(is_active=False)
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            self._checkout(self.assets[:1])
        send.assert_not_called()

    def test_telegram_failure_does_not_break_checkout(self):
        with patch(SEND, side_effect=RuntimeError('mạng lỗi')), self.captureOnCommitCallbacks(execute=True):
            resp = self._checkout(self.assets[:1])
        self.assertEqual(resp.status_code, 201)
        log = TelegramMessageLog.objects.get()
        self.assertEqual(log.status, TelegramMessageLog.STATUS_FAILED)

    def test_status_cannot_be_changed_through_asset_form(self):
        asset = self.assets[0]
        resp = self.client.patch(f'/api/equipment-assets/{asset.id}/', {'status': 'disposed'}, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        asset.refresh_from_db()
        self.assertEqual(asset.status, 'active')

    def test_cannot_dispose_twice(self):
        asset = self.assets[0]
        asset.lifecycle_status = EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT
        asset.status = 'disposed'
        asset.save()
        resp = self.client.post(
            f'/api/equipment-assets/{asset.id}/lifecycle-action/', {'action': 'dispose'}, format='json',
        )
        self.assertEqual(resp.status_code, 400)

    def test_form_options_for_warehouse_keeper(self):
        from app.models import Role
        from app.services.role_permissions import warehouse_keeper_permissions

        Role.objects.update_or_create(
            code='warehouse_keeper',
            defaults={'name': 'Thủ kho', 'permissions': warehouse_keeper_permissions(), 'status': 'active'},
        )
        keeper = User.objects.create_user(
            username=f'wh_keeper_{self.suffix}', email=f'wh_keeper_{self.suffix}@test.com',
            password='test', full_name='Thủ kho 2', role='warehouse_keeper',
            permissions=warehouse_keeper_permissions(),
        )
        self.worker.employee_code = f'NV{self.suffix}'
        self.worker.department = 'Kỹ thuật '
        self.worker.save()
        self.worker2.employee_code = f'NX{self.suffix}'
        self.worker2.department = 'Kế toán'
        self.worker2.save()
        client = APIClient()
        client.force_authenticate(keeper)
        resp = client.get('/api/equipment-movements/form-options/')
        self.assertEqual(resp.status_code, 200, resp.data)
        ids = {b['id'] for b in resp.data['borrowers']}
        self.assertIn(self.worker.id, ids)
        self.assertNotIn(self.worker2.id, ids)
        self.assertTrue(next(b for b in resp.data['borrowers'] if b['id'] == self.worker.id)['telegram_linked'])

    def test_no_message_when_warehouse_switch_off(self):
        TelegramSettings.objects.filter(pk=1).update(notify_warehouse=False)
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self._checkout(self.assets[:1])
        self.assertEqual(resp.status_code, 201)
        send.assert_not_called()

    def test_settings_api_saves_warehouse_switch(self):
        resp = self.client.put('/api/system/telegram/', {'notify_warehouse': False}, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertFalse(resp.data['notify_warehouse'])
        self.assertFalse(TelegramSettings.objects.get(pk=1).notify_warehouse)

    # ---- Đợt 1: phiếu là nguồn sự thật, lịch chỉ gợi ý ----
    def _building(self, name):
        org, _ = Organization.objects.get_or_create(code=f'O{self.suffix}', defaults={'name': f'Org {self.suffix}'})
        return Building.objects.create(
            organization=org, name=f'{name} {self.suffix}', code=f'B{uuid4().hex[:10]}', building_type='building',
        )

    def test_manual_site_checkout_without_dispatch_assignment(self):
        site = self._building('Tòa A')
        resp = self._checkout(self.assets[:1], destination_type='maintenance', building_id=site.id)
        self.assertEqual(resp.status_code, 201, resp.data)
        mov = EquipmentMovement.objects.get()
        self.assertEqual(mov.building_id, site.id)
        self.assertIsNone(mov.personnel_task_id)

    def test_extend_moves_due_and_keeps_trail(self):
        self._checkout(self.assets[:2])
        ids = list(EquipmentMovement.objects.values_list('id', flat=True))
        due = (timezone.now() + timedelta(days=10)).isoformat()
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post('/api/equipment-movements/extend/', {
                'movement_ids': ids, 'expected_return_at': due, 'note': 'Còn làm tiếp',
            }, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        for mov in EquipmentMovement.objects.all():
            self.assertIn('gia hạn', mov.handover_notes_out)
            self.assertIn('Còn làm tiếp', mov.handover_notes_out)
        self.assertEqual(send.call_count, 1)
        self.assertIn('Gia hạn trả công cụ - dụng cụ', send.call_args.args[2])

    def test_extend_rejects_past_due(self):
        self._checkout(self.assets[:1])
        mov = EquipmentMovement.objects.get()
        resp = self.client.post('/api/equipment-movements/extend/', {
            'movement_ids': [mov.id], 'expected_return_at': (timezone.now() - timedelta(days=1)).isoformat(),
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_work_done_flag_and_notice_without_touching_slip(self):
        from app.models import PersonnelTask
        from app.services.warehouse_service import advance_assets_after_personnel_task_completed

        site = self._building('Tòa B')
        task = PersonnelTask.objects.create(
            building=site, work_type='maintenance', execution_date=timezone.now() - timedelta(days=1),
            end_date=timezone.now() + timedelta(days=1), status='active', leader=self.worker,
        )
        resp = self._checkout(self.assets[:1], destination_type='maintenance')
        self.assertEqual(resp.status_code, 201, resp.data)
        mov = EquipmentMovement.objects.get()
        self.assertEqual(mov.personnel_task_id, task.id)
        due_before = mov.expected_return_at
        task.status = 'completed'
        task.save()
        with patch(SEND) as send, self.captureOnCommitCallbacks(execute=True):
            advance_assets_after_personnel_task_completed(task)
        mov.refresh_from_db()
        self.assertEqual(mov.building_id, site.id)
        self.assertEqual(mov.expected_return_at, due_before)
        self.assertIn('nhớ trả công cụ - dụng cụ', send.call_args.args[2])
        rows = self.client.get('/api/equipment-movements/', {'status': 'open'}).data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertIn('work_done', rows[0]['attention'])
        stats = self.client.get('/api/equipment-assets/stats/').data
        self.assertEqual(stats['attention']['work_done'], 1)

    def test_due_defaults_to_current_task_not_last(self):
        from app.models import PersonnelTask

        now = timezone.now()
        current = PersonnelTask.objects.create(
            building=self._building('Tòa C'), work_type='maintenance', execution_date=now - timedelta(hours=2),
            end_date=now + timedelta(days=1), status='active', leader=self.worker,
        )
        PersonnelTask.objects.create(
            building=self._building('Tòa D'), work_type='maintenance', execution_date=now + timedelta(days=5),
            end_date=now + timedelta(days=40), status='active', leader=self.worker,
        )
        resp = self._checkout(self.assets[:1], destination_type='maintenance')
        self.assertEqual(resp.status_code, 201, resp.data)
        mov = EquipmentMovement.objects.get()
        self.assertEqual(mov.personnel_task_id, current.id)
        self.assertLess(mov.expected_return_at, now + timedelta(days=2))

    def test_same_site_from_several_sources_is_not_ambiguous(self):
        from app.services.staff_presence_service import _pick_with_conflict_rules

        loc = {'building_id': 7, 'project_id': None, 'building_name': 'Co.opmart Long Xuyên'}
        picked, amb = _pick_with_conflict_rules([dict(loc), dict(loc), dict(loc)], None)
        self.assertEqual(picked['building_name'], 'Co.opmart Long Xuyên')
        self.assertEqual(amb, [])

    # ---- Đợt 2: loại «Để tại công trình», nhật ký phiếu, nhắc trả ----
    def test_stays_on_site_category_locks_by_default(self):
        from app.models import EquipmentAssetCategory

        ladder = EquipmentAssetCategory.objects.create(name=f'Thang {self.suffix}', stays_on_site=True)
        for a in self.assets[:2]:
            a.category = ladder
            a.save()
        site = self._building('Tòa E')
        resp = self._checkout(self.assets[:1], destination_type='maintenance', building_id=site.id)
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertTrue(EquipmentMovement.objects.get(asset=self.assets[0]).location_locked)
        resp = self._checkout(
            self.assets[1:2], destination_type='maintenance', building_id=site.id, location_mode='follow',
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertFalse(EquipmentMovement.objects.get(asset=self.assets[1]).location_locked)
        resp = self._checkout(self.assets[2:], destination_type='personal')
        self.assertFalse(EquipmentMovement.objects.get(asset=self.assets[2]).location_locked)

    def test_movement_events_trail(self):
        site = self._building('Tòa F')
        self._checkout(self.assets[:1], destination_type='maintenance', building_id=site.id)
        mov = EquipmentMovement.objects.get()
        self.client.post(f'/api/equipment-movements/{mov.id}/location-lock/', {'location_locked': True}, format='json')
        self.client.post('/api/equipment-movements/extend/', {
            'movement_ids': [mov.id], 'expected_return_at': (timezone.now() + timedelta(days=3)).isoformat(),
        }, format='json')
        self.client.post(f'/api/equipment-movements/{mov.id}/transfer/', {
            'destination_type': 'personal', 'borrower_id': self.worker2.id,
        }, format='json')
        self.client.post(f'/api/equipment-movements/{mov.id}/checkin/', {}, format='json')
        kinds = list(mov.events.values_list('kind', flat=True))
        self.assertEqual(kinds, ['checkout', 'lock', 'extend', 'transfer', 'checkin'])
        resp = self.client.get(f'/api/equipment-assets/{self.assets[0].id}/movements/')
        rows = resp.data['results'] if isinstance(resp.data, dict) else resp.data
        self.assertEqual(len(rows[0]['events']), 5)
        transfer = mov.events.get(kind='transfer')
        self.assertEqual(transfer.data['to_holder'], self.worker2.id)

    def _overdue_loan(self):
        self._checkout(self.assets[:1])
        mov = EquipmentMovement.objects.get()
        EquipmentMovement.objects.filter(pk=mov.pk).update(expected_return_at=timezone.now() - timedelta(days=2))
        return mov

    def test_daily_reminder_once_per_day(self):
        from app.models import WarehouseSettings
        from app.services.warehouse_notify import run_due_reminders

        TelegramSettings.objects.filter(pk=1).update(send_time='00:00:00')
        self._overdue_loan()
        with patch(SEND) as send:
            self.assertEqual(run_due_reminders()['reason'], 'off')
            WarehouseSettings.objects.update_or_create(pk=1, defaults={'reminder_enabled': True})
            self.assertEqual(run_due_reminders()['sent'], 1)
            self.assertEqual(run_due_reminders()['sent'], 0)
        self.assertEqual(send.call_count, 1)
        self.assertIn('Nhắc trả công cụ - dụng cụ', send.call_args.args[2])
        self.assertIn('quá hạn', send.call_args.args[2])

    def test_reminder_waits_for_send_time(self):
        from app.models import WarehouseSettings
        from app.services.warehouse_notify import run_due_reminders

        WarehouseSettings.objects.update_or_create(pk=1, defaults={'reminder_enabled': True})
        TelegramSettings.objects.filter(pk=1).update(send_time='23:59:00')
        self._overdue_loan()
        early = timezone.localtime().replace(hour=6, minute=0)
        with patch(SEND) as send:
            self.assertEqual(run_due_reminders(now=early)['reason'], 'waiting')
        send.assert_not_called()

    def test_settings_api_saves_reminder_switch(self):
        from app.models import WarehouseSettings

        resp = self.client.put('/api/system/telegram/', {'warehouse_reminder': True}, format='json')
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertTrue(resp.data['warehouse_reminder'])
        self.assertTrue(WarehouseSettings.objects.get(pk=1).reminder_enabled)
