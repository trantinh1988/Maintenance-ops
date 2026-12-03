#!/usr/bin/env python3
"""Hook Stop của Claude Code: không cho kết thúc khi phần vừa sửa còn lỗi.

Kiểm theo file đã đổi so với HEAD (git diff + file mới chưa commit):
- có file .py trong backend/   → `python manage.py check` + `makemigrations --check --dry-run`
                                 + test của các file test đã đổi / thêm (nếu có MySQL test).
- có file trong frontend/      → `npm run build`.

Lỗi → in JSON {"decision": "block", "reason": ...} để Claude sửa tiếp. Đã chặn một lần trong lượt
(stop_hook_active) thì cho qua, tránh lặp vô hạn. Đặt CLAUDE_VERIFY_SKIP=1 để tắt tạm.
Chạy được trên Windows (không cần bash / jq).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TIMEOUT = 15 * 60


def run(cmd, cwd):
    try:
        proc = subprocess.run(
            cmd, cwd=cwd, capture_output=True, text=True, timeout=TIMEOUT,
            shell=(os.name == 'nt'),
        )
    except subprocess.TimeoutExpired:
        return False, f'quá {TIMEOUT // 60} phút: {" ".join(cmd)}'
    except FileNotFoundError as exc:
        return True, f'bỏ qua (không có lệnh): {exc}'
    out = (proc.stdout or '') + (proc.stderr or '')
    return proc.returncode == 0, out[-4000:]


def backend_python():
    """Python có cài Django của dự án: CLAUDE_PYTHON, venv trong backend/ hoặc gốc repo, rồi python đang chạy hook."""
    if os.environ.get('CLAUDE_PYTHON'):
        return os.environ['CLAUDE_PYTHON']
    for base in (ROOT / 'backend', ROOT):
        for name in ('venv', '.venv', 'env'):
            for rel in ('Scripts/python.exe', 'bin/python'):
                cand = base / name / rel
                if cand.exists():
                    return str(cand)
    return sys.executable or 'python'


def changed_files():
    files = set()
    for cmd in (['git', 'diff', '--name-only', 'HEAD'], ['git', 'ls-files', '--others', '--exclude-standard']):
        ok, out = run(cmd, ROOT)
        if ok:
            files.update(line.strip() for line in out.splitlines() if line.strip())
    return sorted(files)


def main():
    if os.environ.get('CLAUDE_VERIFY_SKIP') == '1':
        return 0
    try:
        payload = json.load(sys.stdin)
    except Exception:
        payload = {}
    if payload.get('stop_hook_active'):
        return 0

    files = changed_files()
    backend_py = [f for f in files if f.startswith('backend/') and f.endswith('.py')]
    frontend = [f for f in files if f.startswith('frontend/')]
    problems = []

    if backend_py:
        backend = ROOT / 'backend'
        py = backend_python()
        ok, out = run([py, 'manage.py', 'check'], backend)
        if not ok:
            problems.append('manage.py check lỗi:\n' + out)
        ok, out = run([py, 'manage.py', 'makemigrations', '--check', '--dry-run'], backend)
        if not ok:
            problems.append('Thiếu migration (makemigrations --check):\n' + out)
        tests = sorted({
            'app.tests.' + Path(f).stem for f in backend_py
            if f.startswith('backend/app/tests/test_') and (ROOT / f).exists()
        })
        if tests and os.environ.get('CLAUDE_VERIFY_NO_TESTS') != '1':
            ok, out = run([py, 'manage.py', 'test', *tests, '--keepdb', '--noinput'], backend)
            if not ok:
                problems.append('Test đỏ (' + ', '.join(tests) + '):\n' + out)

    if frontend:
        ok, out = run(['npm', 'run', 'build'], ROOT / 'frontend')
        if not ok:
            problems.append('npm run build lỗi:\n' + out)

    if problems:
        print(json.dumps({
            'decision': 'block',
            'reason': 'Chưa xong — sửa các lỗi sau rồi mới kết thúc:\n\n' + '\n\n'.join(problems),
        }, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
