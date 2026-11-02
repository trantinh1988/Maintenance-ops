"""API công cụ chuyển PDF → Word / Excel (trang Công cụ kỹ thuật). Logic ở services/pdf_convert.py."""
from django.http import FileResponse
from rest_framework import status as http_status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action
from .services import doc_translate, gemini_translate, pdf_convert, pdf_ocr

# Trang Công cụ không có module quyền riêng: ai xem được một mục Tài nguyên thì dùng được
# (khớp accessAny của menu trong navigationConfig.js).
TOOL_ACCESS_MODULES = ('resources_operation', 'resources_technical', 'resources_system')

CONTENT_TYPES = {
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}


class CanUseTools(BasePermission):
    message = 'Bạn không có quyền dùng Công cụ kỹ thuật.'

    def has_permission(self, request, view):
        user = request.user
        if getattr(user, 'role', None) == 'admin':
            return True
        return any(user_has_module_action(user, module, 'view') for module in TOOL_ACCESS_MODULES)


def _owned_job(request, job_id):
    path = pdf_convert.job_dir(job_id)
    data = pdf_convert.read_status(path) if path else None
    if not data or data.get('owner') != request.user.pk:
        return None, None
    return path, data


class PdfConvertOptionsView(APIView):
    """Ngôn ngữ dịch, đã có Gemini API key chưa (không trả key), máy chủ có Tesseract OCR không."""

    permission_classes = [IsAuthenticated, CanUseTools]

    def get(self, request):
        from .services import gemini_ocr

        tesseract_ready = pdf_ocr.is_available()
        gemini_ready = gemini_translate.is_ready()
        return Response({
            'ocr_ready': tesseract_ready or gemini_ready,
            'ocr_tesseract_ready': tesseract_ready,
            'ocr_gemini_ready': gemini_ready,
            'ocr_languages': pdf_ocr.available_languages(),
            'ocr_default_lang': pdf_ocr.DEFAULT_LANG,
            'ocr_default_engine': 'gemini' if (gemini_ready and not tesseract_ready) else 'tesseract',
            'max_ocr_pages': pdf_ocr.MAX_OCR_PAGES,
            'max_ocr_pages_gemini': gemini_ocr.MAX_OCR_PAGES,
            'ocr_engines': [
                {
                    'value': 'tesseract',
                    'label': 'Tesseract (nhanh)',
                    'ready': tesseract_ready,
                    'max_pages': pdf_ocr.MAX_OCR_PAGES,
                },
                {
                    'value': 'gemini',
                    'label': 'Gemini (layout chuẩn hơn)',
                    'ready': gemini_ready,
                    'max_pages': gemini_ocr.MAX_OCR_PAGES,
                },
            ],
            'gemini_ready': gemini_ready,
            'languages': [{'value': code, 'label': label} for code, label in gemini_translate.LANGUAGES.items()],
            'can_configure': user_has_module_action(request.user, 'system_settings', 'edit'),
            # Lượt Gemini còn lại hôm nay (ước tính, gói miễn phí) — chỉ đọc cache, không gọi Google.
            'gemini_quota': gemini_translate.quota_summary(
                gemini_translate.cached_models(gemini_translate.api_key(gemini_translate.get_settings())),
            ) if gemini_ready else None,
            'max_mb': pdf_convert.MAX_BYTES // (1024 * 1024),
            'max_pages': pdf_convert.MAX_PAGES,
            'max_translate_chars': doc_translate.MAX_TRANSLATE_CHARS,
            'job_ttl_minutes': pdf_convert.JOB_TTL_SECONDS // 60,
        })


def _options(request):
    """Tùy chọn chuyển / dịch trong form-data (dùng chung cho API một lần và bước Chạy)."""
    data = request.data
    return {
        'target': str(data.get('target') or '').lower(),
        'excel_mode': str(data.get('excel_mode') or 'per_page'),
        'page_spec': str(data.get('pages') or ''),
        'translate': str(data.get('translate') or '').lower() in ('1', 'true', 'yes', 'on'),
        'source_lang': str(data.get('source_lang') or 'auto'),
        'target_lang': str(data.get('target_lang') or 'vi'),
        'ocr_mode': str(data.get('ocr_mode') or 'auto'),
        'ocr_lang': str(data.get('ocr_lang') or ''),
        'ocr_engine': str(data.get('ocr_engine') or 'tesseract').lower(),
    }


MISSING_LIBS = 'Máy chủ chưa cài thư viện chuyển PDF (pdf2docx, pdfplumber, openpyxl). Báo quản trị viên build lại backend.'
NOT_FOUND = 'Không tìm thấy việc chuyển đổi (file chỉ giữ 1 giờ).'


class PdfConvertView(APIView):
    """GET = các việc của tôi trong 1 giờ (mới nhất trước).
    POST file + tùy chọn = tải lên và chạy một lần → 202 kèm job_id.
    Tùy chọn: target docx|xlsx, excel_mode per_page|single, pages "1, 3, 5-10", translate 1|0,
    source_lang, target_lang, ocr_mode auto|force|off, ocr_lang vie+eng, ocr_engine tesseract|gemini.
    File Word / Excel: chỉ dịch (translate bắt buộc), ra cùng định dạng."""

    permission_classes = [IsAuthenticated, CanUseTools]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        return Response({'results': pdf_convert.list_jobs(request.user.pk)})

    def post(self, request):
        upload = request.FILES.get('file')
        if upload is None:
            return Response({'detail': 'Vui lòng chọn file PDF, Word hoặc Excel.'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            job = pdf_convert.create_job(upload, owner_id=request.user.pk, **_options(request))
        except pdf_convert.ConvertError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        except ImportError:
            return Response({'detail': MISSING_LIBS}, status=http_status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(job, status=http_status.HTTP_202_ACCEPTED)


class PdfConvertUploadView(APIView):
    """Bước 1: tải file lên → thông tin file (số trang, PDF scan, số ký tự) để chọn tùy chọn."""

    permission_classes = [IsAuthenticated, CanUseTools]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        upload = request.FILES.get('file')
        if upload is None:
            return Response({'detail': 'Vui lòng chọn file PDF, Word hoặc Excel.'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            job = pdf_convert.stage_upload(upload, owner_id=request.user.pk)
        except pdf_convert.ConvertError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        except ImportError:
            return Response({'detail': MISSING_LIBS}, status=http_status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(job, status=http_status.HTTP_201_CREATED)


class PdfConvertStartView(APIView):
    """Bước 2: chạy với tùy chọn. Việc đã xong / lỗi → việc mới cùng file gốc (trả job_id mới)."""

    permission_classes = [IsAuthenticated, CanUseTools]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, job_id):
        path, data = _owned_job(request, job_id)
        if data is None:
            return Response({'detail': NOT_FOUND}, status=http_status.HTTP_404_NOT_FOUND)
        try:
            job = pdf_convert.start_job(path, data, **_options(request))
        except pdf_convert.ConvertError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        except ImportError:
            return Response({'detail': MISSING_LIBS}, status=http_status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(job, status=http_status.HTTP_202_ACCEPTED)


class PdfConvertStatusView(APIView):
    permission_classes = [IsAuthenticated, CanUseTools]

    def get(self, request, job_id):
        _path, data = _owned_job(request, job_id)
        if data is None:
            return Response({'detail': NOT_FOUND}, status=http_status.HTTP_404_NOT_FOUND)
        return Response(pdf_convert.public_status(data))

    def delete(self, request, job_id):
        path, data = _owned_job(request, job_id)
        if data is None:
            return Response(status=http_status.HTTP_204_NO_CONTENT)
        try:
            pdf_convert.delete_job(path, data)
        except pdf_convert.ConvertError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_409_CONFLICT)
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class PdfConvertDownloadView(APIView):
    permission_classes = [IsAuthenticated, CanUseTools]

    def get(self, request, job_id):
        path, data = _owned_job(request, job_id)
        if data is None or data.get('state') != 'done':
            return Response({'detail': 'File chưa sẵn sàng hoặc đã hết hạn (file chỉ giữ 1 giờ).'}, status=http_status.HTTP_404_NOT_FOUND)
        target = data['target']
        output = path / f'output.{target}'
        if not output.is_file():
            return Response({'detail': 'File đã hết hạn.'}, status=http_status.HTTP_404_NOT_FOUND)
        return FileResponse(
            open(output, 'rb'),
            as_attachment=True,
            filename=data.get('output_name') or f'tai-lieu.{target}',
            content_type=CONTENT_TYPES[target],
        )
