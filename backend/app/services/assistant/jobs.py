"""Chạy câu hỏi của Trợ lý tra cứu trong luồng nền (như công cụ PDF): một lượt có thể mất 10–40 giây vì
request Gemini được giãn theo hạn mức phút, không giữ worker gunicorn (4 worker sync) suốt thời gian đó.
Trình duyệt hỏi tiến trình mỗi giây qua `GET /api/assistant/jobs/<id>/`.

Giới hạn: mỗi người một câu đang chạy; mỗi tiến trình tối đa MAX_RUNNING câu cùng lúc.
"""
import logging
import threading

from django.db import connections
from django.utils import timezone

from app.services.assistant import engine, store

logger = logging.getLogger(__name__)

MAX_RUNNING = 2
_slots = threading.BoundedSemaphore(MAX_RUNNING)
# Test đặt True để chạy ngay trong luồng gọi.
RUN_INLINE = False


class Busy(Exception):
    pass


class Unavailable(Exception):
    """Cache (Redis) không đọc / ghi được — không lưu được tiến trình câu hỏi."""


def start(user, question, conversation_id):
    job_id = store.new_id()
    held = store.acquire_busy(user.id, job_id)
    if held is None:
        raise Unavailable('Máy chủ không ghi được bộ nhớ đệm (Redis) nên Trợ lý tạm không chạy. Báo quản trị viên kiểm tra Redis.')
    if not held:
        raise Busy('Câu hỏi trước vẫn đang được xử lý — chờ xong rồi hỏi tiếp.')
    if not _slots.acquire(blocking=False):
        store.release_busy(user.id)
        raise Busy('Trợ lý đang trả lời người khác — thử lại sau vài giây.')
    store.save_job(job_id, {
        'user_id': user.id,
        'conversation_id': conversation_id,
        'state': 'running',
        'step': 'Đang gửi câu hỏi…',
        'created': timezone.now().isoformat(),
    })
    store.append_ui(user.id, conversation_id, {'role': 'user', 'text': question, 'at': timezone.now().isoformat()})
    if RUN_INLINE:
        _run(job_id, user.id, question, conversation_id)
    else:
        threading.Thread(
            target=_run, args=(job_id, user.id, question, conversation_id), name=f'assistant-{job_id[:8]}', daemon=True,
        ).start()
    return job_id


def _run(job_id, user_id, question, conversation_id):
    from app.models import User

    try:
        user = User.objects.get(pk=user_id)
        turn = engine.run_turn(
            user, question, conversation_id,
            on_status=lambda text: store.update_job(job_id, step=text),
            is_cancelled=lambda: store.is_cancelled(job_id),
        )
        message = {
            'role': 'assistant',
            'text': turn.answer if turn.status == 'ok' else '',
            'error': '' if turn.status == 'ok' else turn.error,
            'status': turn.status,
            'tables': turn.tables,
            'model': turn.model,
            'at': timezone.now().isoformat(),
        }
        store.append_ui(user_id, conversation_id, message)
        if turn.status == 'ok':
            store.count_question(user_id)
        store.update_job(job_id, state='done' if turn.status == 'ok' else 'failed', message=message, step='')
    except Exception:
        logger.exception('assistant job %s failed', job_id)
        message = {'role': 'assistant', 'text': '', 'error': 'Trợ lý gặp lỗi khi xử lý câu hỏi.', 'status': 'error', 'tables': []}
        store.update_job(job_id, state='failed', message=message, step='')
    finally:
        store.release_busy(user_id)
        _slots.release()
        if not RUN_INLINE:
            connections.close_all()


def get(job_id, user):
    job = store.load_job(job_id)
    if not job or job.get('user_id') != user.id:
        return None
    return job


def cancel(job_id, user):
    job = get(job_id, user)
    if job and job.get('state') == 'running':
        store.request_cancel(job_id)
    return job
