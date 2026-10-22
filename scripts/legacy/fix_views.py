#!/usr/bin/env python3
"""
Fix indentation in PersonnelTaskViewSet.update method
"""

def fix_views():
    file_path = 'backend/app/views.py'
    
    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # The problematic section starts at line 2427
    # Everything from line 2427 to 2514 needs to be indented by 4 more spaces
    # (they're currently at 28 spaces, should be at 32)
    
    lines = content.split('\n')
    
    # Fix lines 2426-2520 (0-indexed: 2425-2519)
    for i in range(2426, 2520):
        if i < len(lines):
            line = lines[i]
            # Skip empty lines
            if not line.strip():
                continue
            # Check if line needs indentation
            if line.startswith('                            ') and not line.startswith('                                '):
                # Line has 28 spaces, needs 32
                lines[i] = '    ' + line
    
    content = '\n'.join(lines)
    
    with open(file_path, 'w', encoding='utf-8') as f:
        f.write(content)
    
    print("[OK] Fixed indentation")

if __name__ == '__main__':
    fix_views()
