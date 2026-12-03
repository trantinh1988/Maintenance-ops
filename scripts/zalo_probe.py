#!/usr/bin/env python3
"""GĐ0 — thử nghiệm Zalo Bot API trước khi tích hợp vào hệ thống.

Script độc lập (chỉ thư viện chuẩn Python 3.8+), KHÔNG đụng CSDL / Django.
Mọi kết quả ghi vào zalo_probe_log.jsonl + zalo_probe_state.json (cùng thư mục
chạy lệnh) để phân tích sau.

Token đọc từ biến môi trường ZALO_BOT_TOKEN (không ghi vào file, không in ra).

  PowerShell:  $env:ZALO_BOT_TOKEN = "123456789:abc..."
  Bash:        export ZALO_BOT_TOKEN="123456789:abc..."

Lệnh:
  python scripts/zalo_probe.py me                     # getMe + getWebhookInfo
  python scripts/zalo_probe.py listen [--minutes 10]  # nhận tin (getUpdates), lưu chat id, tải thử ảnh
  python scripts/zalo_probe.py chats                  # danh sách người đã nhắn bot
  python scripts/zalo_probe.py format <chat_id>       # gửi các mẫu định dạng (HTML, markdown, link, 2000 ký tự…)
  python scripts/zalo_probe.py card <chat_id>         # gửi thẻ việc mẫu dạng «mã trả lời»
  python scripts/zalo_probe.py photo <chat_id> <url>  # sendPhoto bằng link ảnh
  python scripts/zalo_probe.py burst <chat_id> [--n 30]  # gửi liên tiếp N tin, đo lỗi / giới hạn
  python scripts/zalo_probe.py proactive              # nhắn trước cho mọi người đã lưu, ghi số giờ từ tin cuối của họ
  python scripts/zalo_probe.py recheck-photos         # tải lại photo_url đã lưu (link ảnh sống bao lâu)
  python scripts/zalo_probe.py webhook-test           # testWebhook (khi đã đặt webhook)
  python scripts/zalo_probe.py report                 # tóm tắt kết quả đã ghi
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

API = 'https://bot-api.zaloplatforms.com/bot{token}/{method}'
LOG_FILE = 'zalo_probe_log.jsonl'
STATE_FILE = 'zalo_probe_state.json'


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')


def token():
    tok = (os.environ.get('ZALO_BOT_TOKEN') or '').strip()
    if not tok:
        sys.exit('Thiếu biến môi trường ZALO_BOT_TOKEN.')
    return tok


def redact(text):
    tok = os.environ.get('ZALO_BOT_TOKEN') or ''
    return str(text).replace(tok, '<TOKEN>') if tok else str(text)


def log(kind, **data):
    row = {'at': now_iso(), 'kind': kind, **data}
    with open(LOG_FILE, 'a', encoding='utf-8') as fh:
        fh.write(json.dumps(row, ensure_ascii=False) + '\n')
    return row


def load_state():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, encoding='utf-8') as fh:
            return json.load(fh)
    return {'chats': {}, 'photos': []}


def save_state(state):
    with open(STATE_FILE, 'w', encoding='utf-8') as fh:
        json.dump(state, fh, ensure_ascii=False, indent=2)


def call(method, payload=None, timeout=40):
    """POST JSON tới Bot API. Trả (http_status, body_dict, ms)."""
    url = API.format(token=token(), method=method)
    data = json.dumps(payload or {}).encode('utf-8')
    req = urllib.request.Request(url, data=data, method='POST',
                                 headers={'Content-Type': 'application/json'})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode('utf-8', 'replace')
            status = resp.status
    except urllib.error.HTTPError as exc:
        body = exc.read().decode('utf-8', 'replace')
        status = exc.code
    except Exception as exc:  # mạng, TLS, hết giờ
        ms = int((time.monotonic() - started) * 1000)
        log('call', method=method, error=redact(repr(exc)), ms=ms)
        return None, {'ok': False, 'description': redact(repr(exc))}, ms
    ms = int((time.monotonic() - started) * 1000)
    try:
        parsed = json.loads(body)
    except ValueError:
        parsed = {'ok': False, 'raw': body[:500]}
    log('call', method=method, status=status, ms=ms,
        request={k: (v if k != 'text' else f'{len(v)} ký tự') for k, v in (payload or {}).items()},
        response=parsed)
    return status, parsed, ms


def show(title, status, body, ms):
    ok = body.get('ok')
    mark = 'OK ' if ok else 'LỖI'
    print(f'[{mark}] {title}  (HTTP {status}, {ms} ms)')
    if not ok:
        print('      ', redact(json.dumps(body, ensure_ascii=False))[:400])
    return ok


# ---------------------------------------------------------------- lệnh

def cmd_me(_args):
    status, body, ms = call('getMe')
    show('getMe', status, body, ms)
    if body.get('ok'):
        print('      ', json.dumps(body.get('result'), ensure_ascii=False))
    status, body, ms = call('getWebhookInfo')
    show('getWebhookInfo', status, body, ms)
    if body.get('ok'):
        print('      ', json.dumps(body.get('result'), ensure_ascii=False))
        if (body.get('result') or {}).get('url'):
            print('       Đang có webhook → getUpdates sẽ không chạy. Gỡ: python scripts/zalo_probe.py delete-webhook')


def cmd_delete_webhook(_args):
    show('deleteWebhook', *call('deleteWebhook'))


def _events(result):
    if not result:
        return []
    if isinstance(result, list):
        return result
    return [result]


def _probe_photo(url):
    """Tải thử ảnh: kích thước, kiểu, host. Không lưu file."""
    info = {'host': urllib.parse.urlsplit(url).hostname}
    started = time.monotonic()
    try:
        with urllib.request.urlopen(url, timeout=30) as resp:
            data = resp.read(20 * 1024 * 1024)
            info.update(status=resp.status, bytes=len(data),
                        content_type=resp.headers.get('Content-Type'))
    except urllib.error.HTTPError as exc:
        info.update(status=exc.code, error=str(exc))
    except Exception as exc:
        info.update(error=repr(exc))
    info['ms'] = int((time.monotonic() - started) * 1000)
    return info


def cmd_listen(args):
    state = load_state()
    deadline = time.time() + args.minutes * 60
    print(f'Đang nghe {args.minutes} phút. Hãy nhắn chữ, gửi ảnh chụp, ảnh chuyển tiếp, sticker cho bot… (Ctrl+C để dừng)')
    try:
        while time.time() < deadline:
            status, body, ms = call('getUpdates', {'timeout': '25'}, timeout=40)
            if not body.get('ok'):
                desc = str(body.get('description') or body)
                if 'timeout' not in desc.lower() and status not in (408,):
                    print('[LỖI] getUpdates', redact(desc)[:300])
                    time.sleep(3)
                continue
            for ev in _events(body.get('result')):
                msg = ev.get('message') or {}
                chat = msg.get('chat') or {}
                frm = msg.get('from') or {}
                cid = str(chat.get('id') or '')
                print(f"  ← {ev.get('event_name')}  chat={cid} ({chat.get('chat_type')})  "
                      f"từ={frm.get('display_name')!r}  type={msg.get('message_type')}")
                if msg.get('text'):
                    print('     text:', msg['text'][:200])
                entry = state['chats'].setdefault(cid, {})
                entry.update(display_name=frm.get('display_name'), from_id=frm.get('id'),
                             chat_type=chat.get('chat_type'), last_in=now_iso(),
                             last_in_ts=time.time())
                extra = {}
                if msg.get('photo_url'):
                    extra['photo'] = _probe_photo(msg['photo_url'])
                    print('     ảnh:', extra['photo'])
                    state['photos'].append({'url': msg['photo_url'], 'got_at': time.time(),
                                            'chat': cid, 'caption': msg.get('caption')})
                log('event', event=ev, **extra)
                save_state(state)
    except KeyboardInterrupt:
        pass
    save_state(state)
    print(f"Đã lưu {len(state['chats'])} người vào {STATE_FILE}.")


def cmd_chats(_args):
    state = load_state()
    for cid, info in state['chats'].items():
        hours = (time.time() - info.get('last_in_ts', time.time())) / 3600
        print(f"{cid}  {info.get('display_name')!r}  tin cuối {hours:.1f} giờ trước")


def send(chat_id, text, parse_mode=None, title=''):
    payload = {'chat_id': chat_id, 'text': text}
    if parse_mode:
        payload['parse_mode'] = parse_mode
    return show(title or f'sendMessage {parse_mode or "thường"}', *call('sendMessage', payload))


FORMAT_CASES = [
    ('html: đậm / nghiêng / gạch / gạch ngang', 'html',
     '<b>Đậm</b> · <i>nghiêng</i> · <u>gạch chân</u> · <s>gạch ngang</s> — tiếng Việt: Bảo trì Điều phối'),
    ('html: link <a href>', 'html',
     'Mở việc: <a href="https://example.com/tasks?id=1">bấm vào đây</a>'),
    ('html: blockquote', 'html',
     '<b>Mô tả</b><blockquote>Đây là mô tả dài trong blockquote</blockquote>'),
    ('html: tiêu đề + danh sách', 'html',
     '<h3>🛠️ Bảo trì · Co.opmart Cống Quỳnh</h3><ul><li>Hệ thống camera</li><li>Đợt 3</li></ul>'),
    ('html: ký tự đặc biệt & < >', 'html', 'Giá trị: 5 &lt; 7 &amp; 9 &gt; 3'),
    ('thường: link trần (có tự bấm được không?)', None,
     'Link trần: https://example.com/tasks?source_type=repair&source_id=12&day=2026-12-03'),
    ('thường: emoji', None, '🗓️ 03/12 · Cả ngày  ⭐ Phụ trách  👥 Thực hiện: A, B  ✅ ▶️ 📷 📝 🌙 🚐'),
    ('markdown', 'markdown', '**Đậm** _nghiêng_ {red}đỏ{red}\n> trích dẫn'),
    ('thường: xuống dòng nhiều', None, 'Dòng 1\nDòng 2\n\nDòng 4 (sau dòng trống)'),
]


def cmd_format(args):
    for title, mode, text in FORMAT_CASES:
        send(args.chat_id, f'[{title}]\n{text}', mode, title)
        time.sleep(1)
    send(args.chat_id, 'x' * 2000, None, 'độ dài 2000 ký tự')
    time.sleep(1)
    send(args.chat_id, 'y' * 2001, None, 'độ dài 2001 ký tự (mong đợi lỗi)')
    time.sleep(1)
    viet = 'Đường dây điện ổn định. ' * 90  # ~2.160 ký tự có dấu
    send(args.chat_id, viet[:2000], None, '2000 ký tự tiếng Việt có dấu')
    print('→ Mở Zalo trên điện thoại, chụp màn hình từng tin để đối chiếu.')


CARD = (
    '<b>🛠️ Sửa chữa · Co.opmart Cống Quỳnh</b>\n'
    'SC-COP_CQ-26-001 · Hệ thống camera\n'
    '🗓️ Thứ Năm 03/12 · Cả ngày\n'
    '⭐ Bạn phụ trách\n'
    '👥 Thực hiện: Nguyễn Văn A, Trần Văn B\n'
    '\n'
    '<b>Trả lời bằng mã:</b>\n'
    'A1 = ▶️ Đang làm\n'
    'A2 = 📷 Gửi ảnh\n'
    'A3 = 📝 Ghi chú\n'
    '\n'
    'Mở trên web: https://example.com/tasks?source_type=repair&source_id=12'
)


def cmd_card(args):
    send(args.chat_id, CARD, 'html', 'thẻ việc mẫu (html)')
    print('→ Thử trả lời "A1" rồi chạy lệnh listen để xem bot nhận được gì.')


def cmd_photo(args):
    show('sendPhoto', *call('sendPhoto', {'chat_id': args.chat_id, 'photo': args.url,
                                          'caption': 'Ảnh thử — poster thông báo nghỉ lễ'}))


def cmd_burst(args):
    ok = fail = 0
    started = time.monotonic()
    for i in range(1, args.n + 1):
        status, body, ms = call('sendMessage', {'chat_id': args.chat_id,
                                                'text': f'Tin liên tiếp {i}/{args.n}'})
        if body.get('ok'):
            ok += 1
        else:
            fail += 1
            print(f'  tin {i}: HTTP {status}', redact(json.dumps(body, ensure_ascii=False))[:200])
        if args.delay:
            time.sleep(args.delay)
    total = time.monotonic() - started
    log('burst', n=args.n, ok=ok, fail=fail, seconds=round(total, 1), delay=args.delay)
    print(f'Gửi {args.n} tin: {ok} thành công, {fail} lỗi, {total:.1f} giây.')


def cmd_proactive(_args):
    state = load_state()
    if not state['chats']:
        sys.exit('Chưa có ai — chạy lệnh listen và nhờ người nhắn bot trước.')
    for cid, info in state['chats'].items():
        hours = (time.time() - info.get('last_in_ts', time.time())) / 3600
        status, body, ms = call('sendMessage', {
            'chat_id': cid,
            'text': f'🔔 Tin chủ động thử nghiệm lúc {datetime.now():%H:%M %d/%m} '
                    f'(bạn nhắn bot lần cuối {hours:.1f} giờ trước). Không cần trả lời.'})
        log('proactive', chat=cid, hours_since_last_in=round(hours, 2),
            ok=bool(body.get('ok')), status=status, response=body)
        show(f'nhắn trước {info.get("display_name")!r} — {hours:.1f} giờ sau tin cuối', status, body, ms)
        time.sleep(1)


def cmd_recheck_photos(_args):
    state = load_state()
    for p in state['photos']:
        age_h = (time.time() - p['got_at']) / 3600
        info = _probe_photo(p['url'])
        log('photo_recheck', age_hours=round(age_h, 2), **info)
        print(f'ảnh {age_h:.1f} giờ tuổi →', info)


def cmd_webhook_test(_args):
    status, body, ms = call('testWebhook')
    show('testWebhook', status, body, ms)
    print('      ', json.dumps(body.get('result'), ensure_ascii=False))


def cmd_report(_args):
    if not os.path.exists(LOG_FILE):
        sys.exit('Chưa có nhật ký.')
    rows = [json.loads(line) for line in open(LOG_FILE, encoding='utf-8') if line.strip()]
    calls = [r for r in rows if r['kind'] == 'call']
    by_method = {}
    for r in calls:
        m = by_method.setdefault(r['method'], {'ok': 0, 'fail': 0, 'ms': []})
        if (r.get('response') or {}).get('ok'):
            m['ok'] += 1
        else:
            m['fail'] += 1
        m['ms'].append(r.get('ms') or 0)
    print('Lời gọi API:')
    for name, m in sorted(by_method.items()):
        avg = sum(m['ms']) / max(1, len(m['ms']))
        print(f'  {name:16} {m["ok"]:4} ok  {m["fail"]:4} lỗi  TB {avg:.0f} ms')
    errors = {}
    for r in calls:
        resp = r.get('response') or {}
        if not resp.get('ok'):
            key = f"{resp.get('error_code') or resp.get('errorCode') or r.get('status')} {resp.get('description', '')}"[:120]
            errors[key] = errors.get(key, 0) + 1
    if errors:
        print('Các lỗi gặp:')
        for k, v in errors.items():
            print(f'  {v:4} × {k}')
    pro = [r for r in rows if r['kind'] == 'proactive']
    if pro:
        print('Nhắn trước:')
        for r in pro:
            print(f"  {r['at']}  sau {r['hours_since_last_in']} giờ → {'được' if r['ok'] else 'KHÔNG'}")
    events = [r for r in rows if r['kind'] == 'event']
    kinds = {}
    for r in events:
        k = (r.get('event') or {}).get('event_name')
        kinds[k] = kinds.get(k, 0) + 1
    if kinds:
        print('Sự kiện nhận được:', kinds)
    rec = [r for r in rows if r['kind'] == 'photo_recheck']
    if rec:
        print('Link ảnh sau thời gian:')
        for r in rec:
            print(f"  {r['age_hours']} giờ → {r.get('status') or r.get('error')}")


def main():
    parser = argparse.ArgumentParser(description='Thử nghiệm Zalo Bot API (GĐ0)')
    sub = parser.add_subparsers(dest='cmd', required=True)
    sub.add_parser('me')
    sub.add_parser('delete-webhook')
    p = sub.add_parser('listen'); p.add_argument('--minutes', type=float, default=10)
    sub.add_parser('chats')
    p = sub.add_parser('format'); p.add_argument('chat_id')
    p = sub.add_parser('card'); p.add_argument('chat_id')
    p = sub.add_parser('photo'); p.add_argument('chat_id'); p.add_argument('url')
    p = sub.add_parser('burst'); p.add_argument('chat_id')
    p.add_argument('--n', type=int, default=30); p.add_argument('--delay', type=float, default=0)
    sub.add_parser('proactive')
    sub.add_parser('recheck-photos')
    sub.add_parser('webhook-test')
    sub.add_parser('report')
    args = parser.parse_args()
    handler = globals()['cmd_' + args.cmd.replace('-', '_')]
    handler(args)


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    main()
