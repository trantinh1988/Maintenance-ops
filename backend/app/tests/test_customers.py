"""Khách hàng (GĐ1) — services/customers.py, customer_views.py."""
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import Workbook
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Customer, CustomerContact, CustomerGroup, User
from app.services import customers as cs
from app.services.role_permissions import apply_permission_defaults


def _user(username, role=UserRole.ADMIN):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456', full_name=username.title(), role=role,
    )


def _xlsx(rows, sheet='Khách hàng'):
    wb = Workbook()
    ws = wb.active
    ws.title = sheet
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


DRAFT_HEADERS = ['Mã KH (tạm)', 'Tên khách hàng', 'Nhóm', 'Địa chỉ', 'Người liên hệ', 'SĐT', 'SĐT khác', 'Email',
                 'Mã số thuế', 'Các cách viết đã gộp (số lần)', 'Gộp vào mã KH', 'Bỏ']


class CustomerApiTests(TestCase):
    def setUp(self):
        self.admin = _user('admin1')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.coop = CustomerGroup.objects.get(name='Siêu thị Co.opmart')

    def test_default_groups_seeded(self):
        names = set(CustomerGroup.objects.values_list('name', flat=True))
        self.assertIn('Khách lẻ', names)
        self.assertIn('Khách sạn', names)

    def test_create_assigns_code_and_contacts(self):
        res = self.client.post('/api/customers/', {
            'name': ' Co.opmart  Chư Sê ', 'group': self.coop.id, 'phone': '+84 909 123 456',
            'contacts': [
                {'name': 'Anh Tùng', 'phone': '0909', 'position': 'Trưởng kỹ thuật'},
                {'name': 'Chị Lan', 'is_primary': True},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['code'], f'KH-{res.data["id"]:04d}')
        self.assertEqual(res.data['name'], 'Co.opmart Chư Sê')
        self.assertEqual(res.data['phone'], '0909123456')
        self.assertEqual(res.data['group_name'], 'Siêu thị Co.opmart')
        primary = [c['name'] for c in res.data['contacts'] if c['is_primary']]
        self.assertEqual(primary, ['Chị Lan'])
        res2 = self.client.post('/api/customers/', {'name': 'Khách sạn Rex'}, format='json')
        self.assertGreater(res2.data['code'], res.data['code'])

    def test_deleted_code_never_reused(self):
        first = self.client.post('/api/customers/', {'name': 'A1'}, format='json').data
        last = self.client.post('/api/customers/', {'name': 'A2'}, format='json').data
        self.client.delete(f'/api/customers/{last["id"]}/')
        again = self.client.post('/api/customers/', {'name': 'A3'}, format='json').data
        self.assertNotIn(again['code'], (first['code'], last['code']))
        self.assertGreater(again['code'], last['code'])

    def test_duplicate_name_rejected_ignoring_accents(self):
        self.client.post('/api/customers/', {'name': 'Khách Sạn Rex'}, format='json')
        res = self.client.post('/api/customers/', {'name': 'khach san  rex'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('name', res.data)

    def test_code_is_read_only_and_contacts_replaced(self):
        res = self.client.post('/api/customers/', {'name': 'BAT', 'contacts': [{'name': 'A'}, {'name': 'B'}]}, format='json')
        cid = res.data['id']
        res = self.client.patch(f'/api/customers/{cid}/', {'code': 'X-1', 'contacts': [{'name': 'C', 'phone': '0901'}]}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['code'], f'KH-{cid:04d}')
        self.assertEqual([c['name'] for c in res.data['contacts']], ['C'])
        self.assertTrue(res.data['contacts'][0]['is_primary'])
        self.assertEqual(CustomerContact.objects.count(), 1)

    def test_invalid_email(self):
        res = self.client.post('/api/customers/', {'name': 'Shell', 'email': 'abc'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_filters(self):
        cs.create_customer({'name': 'Co.opmart Bà Rịa', 'group': self.coop})
        cs.create_customer({'name': 'Anh Khoa', 'kind': 'person'}, [{'name': 'Anh Khoa', 'phone': '0912345678'}])
        res = self.client.get('/api/customers/', {'group': self.coop.id})
        self.assertEqual([r['name'] for r in res.data['results']], ['Co.opmart Bà Rịa'])
        res = self.client.get('/api/customers/', {'group': 'none'})
        self.assertEqual([r['name'] for r in res.data['results']], ['Anh Khoa'])
        res = self.client.get('/api/customers/', {'search': '0912345678'})
        self.assertEqual(res.data['count'], 1)

    def test_group_crud_and_delete_keeps_customers(self):
        res = self.client.post('/api/customer-groups/', {'name': 'Nhà thầu', 'color': '#123456'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        gid = res.data['id']
        dup = self.client.post('/api/customer-groups/', {'name': 'nha thau'}, format='json')
        self.assertEqual(dup.status_code, 400)
        row = cs.create_customer({'name': 'Nam Việt', 'group_id': gid})
        listed = {g['name']: g['customer_count'] for g in self.client.get('/api/customer-groups/').data}
        self.assertEqual(listed['Nhà thầu'], 1)
        self.assertEqual(self.client.delete(f'/api/customer-groups/{gid}/').status_code, 204)
        row.refresh_from_db()
        self.assertIsNone(row.group_id)

    def test_permission_matrix(self):
        keeper = _user('kho', 'warehouse_keeper')
        client = APIClient()
        client.force_authenticate(keeper)
        self.assertEqual(client.get('/api/customers/').status_code, 403)
        office = _user('vp', 'office')
        client.force_authenticate(office)
        self.assertEqual(client.get('/api/customers/').status_code, 200)
        self.assertEqual(client.post('/api/customers/', {'name': 'X'}, format='json').status_code, 403)

    def test_bulk_group_and_merge(self):
        hotel = CustomerGroup.objects.get(name='Khách sạn')
        a = cs.create_customer({'name': 'Khách sạn Equatorial'}, [{'name': 'Anh Bình', 'phone': '0901'}])
        b = cs.create_customer({'name': 'KS Equarorial', 'address': '242 Trần Bình Trọng', 'aliases': ['Equatorial HCM'],
                                'note': 'Cổng sau'}, [{'name': 'Anh Bình', 'phone': '0901'}, {'name': 'Chị Mai'}])
        res = self.client.post('/api/customers/bulk-group/', {'ids': [a.id, b.id], 'group': hotel.id}, format='json')
        self.assertEqual(res.data['updated'], 2)
        res = self.client.post(f'/api/customers/{a.id}/merge/', {'source_ids': [b.id, a.id]}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['merged'], 1)
        self.assertFalse(Customer.objects.filter(pk=b.id).exists())
        a.refresh_from_db()
        self.assertEqual(a.address, '242 Trần Bình Trọng')
        self.assertEqual(a.aliases, ['KS Equarorial', 'Equatorial HCM'])
        self.assertIn('Cổng sau', a.note)
        self.assertEqual(sorted(c.name for c in a.contacts.all()), ['Anh Bình', 'Chị Mai'])
        self.assertEqual(a.group_id, hotel.id)

    def test_saved_matrix_gets_customers_from_buildings(self):
        perms = apply_permission_defaults('custom', {'buildings': {'view': True, 'create': False, 'edit': True, 'delete': False}})
        self.assertEqual(perms['customers'], {'view': True, 'create': False, 'edit': True, 'delete': False})


class CustomerImportTests(TestCase):
    def setUp(self):
        self.admin = _user('admin1')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _post(self, data, dry_run=True):
        upload = SimpleUploadedFile('kh.xlsx', data, content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        return self.client.post('/api/customers/import/', {'file': upload, 'dry_run': '1' if dry_run else '0'}, format='multipart')

    def _draft(self):
        return _xlsx([
            DRAFT_HEADERS,
            ['KH-0001', 'Co.opmart Thắng Lợi', 'Siêu thị Co.opmart', '2 Thoại Ngọc Hầu', 'Anh Minh', '0901000001', '0901000009', '', '',
             'Co.opmart Thắng Lợi (6)\nCoopmart Thắng Lợi (1)', '', ''],
            ['KH-0002', 'BAT', 'Doanh nghiệp / Nhà máy / Kho', '', '', '', '', '', '', 'BAT (3)', '', ''],
            ['KH-0003', 'Nhà Máy BAT', 'Doanh nghiệp / Nhà máy / Kho', 'KCN Biên Hòa', 'Chị Hoa', '0902', '', '', '', '', 'KH-0002', ''],
            ['KH-0004', 'BAT - kho PMD', 'Doanh nghiệp / Nhà máy / Kho', '', '', '', '', '', '', '', 'KH-0003', ''],
            ['KH-0005', 'Dữ liệu thử', 'Khác (cần chọn nhóm)', '', '', '', '', '', '', '', '', 'x'],
            ['KH-0006', 'Nhà Anh Khoa', 'Khách lẻ', '', '', '0912', '', 'khoa@', '', '', '', ''],
            ['KH-0007', 'Nhà Chị Hạnh', 'Khách lẻ', '', '', '', '', '', '', '', '', ''],
            ['KH-0008', 'Nam Việt', 'Nhà thầu', '', '', '', '', '', '', '', '', ''],
            ['KH-0009', 'Lỗi gộp', '', '', '', '', '', '', '', '', 'KH-9999', ''],
        ])

    def test_preview_then_commit(self):
        cs.create_customer({'name': 'Nhà chị Hạnh'})
        res = self._post(self._draft())
        self.assertEqual(res.status_code, 200, res.data)
        by_name = {r['name']: r for r in res.data['rows']}
        self.assertEqual(by_name['Co.opmart Thắng Lợi']['status'], 'ok')
        self.assertEqual(by_name['BAT']['status'], 'ok')
        self.assertEqual(by_name['BAT']['merged_count'], 2)
        self.assertEqual(by_name['Nhà Máy BAT']['status'], 'merged')
        self.assertEqual(by_name['BAT - kho PMD']['status'], 'merged')  # chuỗi KH-0004 → KH-0003 → KH-0002
        self.assertEqual(by_name['Dữ liệu thử']['status'], 'skipped')
        self.assertEqual(by_name['Nhà Anh Khoa']['status'], 'error')  # email sai
        self.assertEqual(by_name['Nhà Chị Hạnh']['status'], 'duplicate')
        self.assertEqual(by_name['Lỗi gộp']['status'], 'error')
        self.assertTrue(by_name['Nam Việt']['new_group'])
        self.assertEqual(Customer.objects.count(), 1)  # xem trước không ghi

        res = self._post(self._draft(), dry_run=False)
        self.assertEqual(res.data['created'], 3)
        self.assertEqual(res.data['groups_created'], 1)
        bat = Customer.objects.get(name='BAT')
        self.assertEqual(bat.address, 'KCN Biên Hòa')  # lấy từ dòng gộp khi dòng đích trống
        self.assertEqual(set(bat.aliases), {'Nhà Máy BAT', 'BAT - kho PMD'})
        self.assertEqual([c.name for c in bat.contacts.all()], ['Chị Hoa'])
        coop = Customer.objects.get(name='Co.opmart Thắng Lợi')
        self.assertEqual(coop.group.name, 'Siêu thị Co.opmart')
        self.assertEqual(coop.aliases, ['Coopmart Thắng Lợi'])
        self.assertIn('0901000009', coop.note)
        self.assertEqual(coop.contacts.get().name, 'Anh Minh')
        self.assertEqual(Customer.objects.get(name='Nam Việt').group.name, 'Nhà thầu')

    def test_person_kind_from_group(self):
        data = _xlsx([['Tên khách hàng', 'Nhóm'], ['Anh Dũng', 'Khách lẻ'], ['Unknown', 'Khác (cần chọn nhóm)']])
        self._post(data, dry_run=False)
        self.assertEqual(Customer.objects.get(name='Anh Dũng').kind, 'person')
        self.assertIsNone(Customer.objects.get(name='Unknown').group)

    def test_bad_file(self):
        res = self._post(b'not an excel file')
        self.assertEqual(res.status_code, 400)
        res = self._post(_xlsx([['Cột lạ'], ['x']]))
        self.assertEqual(res.status_code, 400)
