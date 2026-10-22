#!/usr/bin/env python3
"""
Fix critical syntax errors in views.py
"""

def fix_critical():
    file_path = 'backend/app/views.py'
    
    with open(file_path, 'r', encoding='utf-8') as f:
        lines = f.readlines()
    
    # Fix line 2429 - needs proper indentation (should be 36 spaces)
    if len(lines) > 2428:
        line = lines[2428]  # 0-indexed, so line 2429
        if 'plan=plan,' in line:
            lines[2428] = '                                        plan=plan,\n'
    
    # Fix line 2430 - needs proper indentation (should be 36 spaces)
    if len(lines) > 2429:
        line = lines[2429]  # Line 2430
        if 'so_thu_tu_dot=' in line:
            lines[2429] = '                                        so_thu_tu_dot=so_thu_tu_dot,\n'
    
    # Fix line 2431 - needs proper indentation (should be 36 spaces)
    if len(lines) > 2430:
        line = lines[2430]  # Line 2431
        if 'defaults={' in line:
            lines[2430] = '                                        defaults={\n'
    
    # Fix lines 2438-2440 - remove extra indentation inconsistencies
    for i in range(2437, 2440):  # Lines 2438-2440
        if i < len(lines):
            line = lines[i]
            if line.strip() and not line.startswith('                                    '):
                # Needs 36 spaces
                stripped = line.lstrip()
                lines[i] = '                                    ' + stripped
    
    # Fix lines 2457-2476 - if/elif/else blocks need proper indentation
    for i in range(2456, 2477):  # Lines 2457-2477
        if i < len(lines):
            line = lines[i]
            stripped = line.lstrip()
            if stripped.startswith('if ') or stripped.startswith('elif ') or stripped.startswith('else:'):
                # These should have 36 spaces
                lines[i] = '                                    ' + stripped
            elif stripped and not stripped.startswith('#'):
                # Content inside if/elif/else should have 40 spaces
                lines[i] = '                                        ' + stripped
    
    # Fix lines 2486-2489 - if/else for created check
    for i in range(2485, 2490):  # Lines 2486-2490
        if i < len(lines):
            line = lines[i]
            stripped = line.lstrip()
            if stripped.startswith('if ') or stripped.startswith('else:'):
                lines[i] = '                                    ' + stripped
            elif stripped and 'logger.info' in stripped:
                lines[i] = '                                        ' + stripped
    
    # Fix lines 2498-2501 - MaintenancePlanItem query indentation
    for i in range(2497, 2502):  # Lines 2498-2502
        if i < len(lines):
            line = lines[i]
            stripped = line.lstrip()
            if stripped:
                lines[i] = '                                    ' + stripped
    
    # Fix lines 2504-2505 - for loop
    for i in range(2503, 2511):  # Lines 2504-2511
        if i < len(lines):
            line = lines[i]
            stripped = line.lstrip()
            if stripped.startswith('for ') or stripped.startswith('if '):
                lines[i] = '                                    ' + stripped
            elif stripped and 'next_' in stripped or '.save()' in stripped or 'break' in stripped:
                lines[i] = '                                        ' + stripped
    
    with open(file_path, 'w', encoding='utf-8') as f:
        f.writelines(lines)
    
    print("[OK] Fixed critical syntax errors")

if __name__ == '__main__':
    fix_critical()
