#!/usr/bin/env python3
"""Chạy lần lượt các hạng mục trong .claude/roadmap.md bằng Claude Code (chế độ không tương tác).

Mỗi hạng mục: về `main` mới nhất → tạo nhánh `fix/<mã>-roadmap` → `claude -p "/fix-item <mã>"` →
nếu Claude trả `DONE <mã>` và có commit mới → đẩy nhánh (và mở PR nếu có `gh`). Dừng ngay ở hạng mục đầu
tiên không xong để người xem. Không bao giờ merge vào main — người duyệt PR rồi merge theo quy tắc Git
trong CLAUDE.md.

Ví dụ:
    python scripts/run_roadmap.py --list            # xem hàng đợi
    python scripts/run_roadmap.py --only C1         # chạy một hạng mục
    python scripts/run_roadmap.py                   # chạy hết hàng đợi
    python scripts/run_roadmap.py --no-push         # chỉ commit trên nhánh local

Yêu cầu: đã cài Claude Code (lệnh `claude`), đứng ở thư mục gốc repo, cây làm việc sạch, MySQL test chạy
(localhost:3307 như backend/.env) để hook kiểm tra chạy được test.
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROADMAP = ROOT / '.claude' / 'roadmap.md'
ALLOWED_TOOLS = ','.join([
    'Read', 'Edit', 'Write', 'Grep', 'Glob',
    'Bash(python manage.py test *)', 'Bash(python manage.py check*)',
    'Bash(python manage.py makemigrations*)', 'Bash(npm run build*)',
    'Bash(git status*)', 'Bash(git diff*)', 'Bash(git add *)', 'Bash(git commit *)',
])


def sh(*cmd, check=True, capture=True):
    proc = subprocess.run(cmd, cwd=ROOT, text=True, capture_output=capture)
    if check and proc.returncode != 0:
        sys.exit(f'Lỗi khi chạy {" ".join(cmd)}:\n{proc.stdout}{proc.stderr}')
    return (proc.stdout or '').strip()


def queue():
    text = ROADMAP.read_text(encoding='utf-8')
    order = re.search(r'^## Thứ tự chạy\s*\n+([^\n]+)', text, re.M)
    if not order:
        sys.exit('Không thấy mục «Thứ tự chạy» trong .claude/roadmap.md')
    items = []
    for code in [c.strip() for c in order.group(1).split(',') if c.strip()]:
        block = re.search(rf'^### {re.escape(code)} · (.+?)\n(.*?)(?=^### |^---|\Z)', text, re.M | re.S)
        if not block:
            print(f'! {code}: không thấy mục chi tiết, bỏ qua')
            continue
        body = block.group(2)
        auto = re.search(r'Tự động:\s*(\S+)', body)
        status = re.search(r'Trạng thái:\s*([^\n]+)', body)
        items.append({
            'code': code,
            'title': block.group(1).strip(),
            'auto': bool(auto and auto.group(1).startswith('có')),
            'status': status.group(1).strip() if status else '',
        })
    return items


def runnable(item):
    return item['auto'] and item['status'].startswith('chưa làm')


def run_item(item, push):
    code = item['code']
    branch = f'fix/{code.lower()}-roadmap'
    print(f'\n=== {code} · {item["title"]} → nhánh {branch}')
    sh('git', 'checkout', 'main')
    sh('git', 'pull', '--ff-only', 'origin', 'main')
    if sh('git', 'branch', '--list', branch):
        sys.exit(f'Nhánh {branch} đã có — xóa hoặc xử lý tay rồi chạy lại.')
    sh('git', 'checkout', '-b', branch)
    base = sh('git', 'rev-parse', 'HEAD')

    proc = subprocess.run(
        ['claude', '-p', f'/fix-item {code}', '--permission-mode', 'acceptEdits', '--allowedTools', ALLOWED_TOOLS],
        cwd=ROOT, text=True, capture_output=True,
    )
    out = (proc.stdout or '') + (proc.stderr or '')
    last = [line for line in out.strip().splitlines() if line.strip()][-1:] or ['']
    print(out[-3000:])

    if not last[0].startswith(f'DONE {code}'):
        print(f'→ Dừng ở {code}: {last[0] or "Claude không báo kết quả"}. Nhánh {branch} giữ nguyên để xem.')
        return False
    if sh('git', 'rev-parse', 'HEAD') == base:
        print(f'→ {code} báo DONE nhưng không có commit — dừng để xem.')
        return False
    if sh('git', 'status', '--porcelain'):
        print(f'→ {code} còn thay đổi chưa commit — dừng để xem.')
        return False
    if push:
        sh('git', '-c', 'push.negotiate=true', 'push', '-u', 'origin', branch)
        if shutil.which('gh'):
            sh('gh', 'pr', 'create', '--base', 'main', '--head', branch,
               '--title', f'{item["title"]} ({code})',
               '--body', f'Hạng mục {code} trong `.claude/roadmap.md`, do Claude Code sửa qua `/fix-item {code}`.',
               check=False)
    print(f'→ {code} xong.')
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true', help='chỉ in hàng đợi')
    ap.add_argument('--only', help='chỉ chạy một mã hạng mục')
    ap.add_argument('--no-push', action='store_true', help='không đẩy nhánh / mở PR')
    args = ap.parse_args()

    items = queue()
    if args.list:
        for it in items:
            mark = 'chạy' if runnable(it) else 'bỏ qua'
            print(f'{it["code"]:5} [{mark:6}] {it["status"]:12} {it["title"]}')
        return
    if not shutil.which('claude'):
        sys.exit('Chưa có lệnh `claude` (Claude Code) trong PATH.')
    if sh('git', 'status', '--porcelain'):
        sys.exit('Cây làm việc chưa sạch — commit hoặc cất thay đổi trước.')

    todo = [it for it in items if runnable(it) and (not args.only or it['code'] == args.only)]
    if not todo:
        print('Không còn hạng mục nào để chạy.')
        return
    for it in todo:
        if not run_item(it, push=not args.no_push):
            sys.exit(1)
    sh('git', 'checkout', 'main')
    print('\nĐã chạy hết hàng đợi. Duyệt từng PR rồi merge vào main.')


if __name__ == '__main__':
    main()
