"""Lưu file Excel tạm để trình duyệt tải bằng URL HTTP thật.

Chrome chặn lượt tải `blob:http://...` trên trang không dùng HTTPS.
"""
import os
import re
import tempfile
import time
import uuid
from pathlib import Path
from urllib.parse import quote

from django.http import HttpResponse
from rest_framework.parsers import BaseParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

MAX_BYTES = 8 * 1024 * 1024
TICKET_TTL_SECONDS = 120
XLSX_MAGIC = b'PK\x03\x04'
TICKET_RE = re.compile(r'^[0-9a-f]{32}$')


class OctetStreamParser(BaseParser):
    media_type = 'application/octet-stream'

    def parse(self, stream, media_type=None, parser_context=None):
        return stream.read()


def ticket_dir():
    path = Path(tempfile.gettempdir()) / 'mnt_xlsx_tickets'
    path.mkdir(parents=True, exist_ok=True)
    return path


def safe_filename(name):
    base = os.path.basename(str(name or 'download.xlsx')).replace('\x00', '')
    base = re.sub(r'[^\w.\- ]+', '_', base, flags=re.UNICODE).strip(' ._') or 'download'
    if not base.lower().endswith('.xlsx'):
        base = f'{base}.xlsx'
    return base[:80]


def sweep(directory):
    now = time.time()
    for child in directory.glob('*'):
        try:
            if child.is_file() and now - child.stat().st_mtime > TICKET_TTL_SECONDS:
                child.unlink()
        except OSError:
            continue


def save_ticket(payload, filename):
    if not isinstance(payload, (bytes, bytearray)):
        raise ValueError('Không nhận được nội dung file.')
    payload = bytes(payload)
    if len(payload) > MAX_BYTES:
        raise ValueError('File vượt quá 8 MB.')
    if not payload.startswith(XLSX_MAGIC):
        raise ValueError('File không phải Excel .xlsx.')
    directory = ticket_dir()
    sweep(directory)
    ticket = uuid.uuid4().hex
    (directory / ticket).write_bytes(payload)
    (directory / f'{ticket}.name').write_text(safe_filename(filename), encoding='utf-8')
    return ticket


def pop_ticket(ticket):
    if not TICKET_RE.fullmatch(ticket or ''):
        return None
    directory = ticket_dir()
    path = directory / ticket
    meta = directory / f'{ticket}.name'
    if not path.is_file():
        return None
    try:
        expired = time.time() - path.stat().st_mtime > TICKET_TTL_SECONDS
    except OSError:
        return None
    if expired:
        path.unlink(missing_ok=True)
        meta.unlink(missing_ok=True)
        return None
    data = path.read_bytes()
    filename = 'download.xlsx'
    if meta.is_file():
        filename = safe_filename(meta.read_text(encoding='utf-8') or filename)
    path.unlink(missing_ok=True)
    meta.unlink(missing_ok=True)
    return data, filename


def _attachment(data, filename):
    response = HttpResponse(
        data,
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    ascii_name = filename.encode('ascii', 'ignore').decode().strip() or 'download.xlsx'
    ascii_name = ascii_name.replace('"', '')
    response['Content-Disposition'] = (
        f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"
    )
    response['Cache-Control'] = 'no-store'
    response['Content-Length'] = str(len(data))
    return response


class XlsxDownloadTicketView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [OctetStreamParser]

    def post(self, request):
        raw = request.data if isinstance(request.data, (bytes, bytearray)) else b''
        filename = request.query_params.get('filename') or 'download.xlsx'
        try:
            ticket = save_ticket(raw, filename)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response({'ticket': ticket})


class XlsxDownloadFileView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, ticket):
        found = pop_ticket(ticket)
        if not found:
            return Response({'detail': 'Link tải đã hết hạn.'}, status=404)
        data, filename = found
        return _attachment(data, filename)
