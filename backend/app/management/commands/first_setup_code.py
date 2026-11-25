"""In mã khởi tạo quản trị viên (trang Đăng nhập → «Khởi tạo quản trị»). Xem services/first_setup.py."""
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'In mã khởi tạo quản trị viên lần đầu (chỉ khi DB chưa có admin)'

    def handle(self, *args, **options):
        from app.services import first_setup

        if first_setup.has_admin():
            self.stdout.write('Đã có quản trị viên — màn khởi tạo đã đóng.')
            return
        problem = first_setup.secret_problem()
        if problem:
            self.stderr.write(problem)
            return
        self.stdout.write(f'MÃ KHỞI TẠO: {first_setup.setup_code()}')
