#!/usr/bin/env python3
"""
Script to fix indentation issues in views.py PersonnelTaskViewSet.update method
"""

import re

def fix_indentation():
    file_path = 'backend/app/views.py'
    
    with open(file_path, 'r', encoding='utf-8') as f:
        lines = f.readlines()
    
    # Find the problematic section (around line 2370-2515)
    # Lines that need to be indented by 8 more spaces (2 levels)
    in_fix_zone = False
    fix_start = 2369  # Line with "try:"
    fix_end = 2515    # Line with "except Exception as e:"
    
    fixed_lines = []
    for i, line in enumerate(lines):
        line_num = i + 1
        
        # Lines 2370-2514 need extra indentation (inside the try block)
        if line_num >= 2370 and line_num <= 2514:
            # Check current indentation level
            stripped = line.lstrip()
            if stripped:  # Not an empty line
                current_indent = len(line) - len(stripped)
                # Add 8 spaces (2 levels) if not already properly indented
                # Lines should start with at least 24 spaces (6 levels)
                if current_indent < 24 and not line.strip().startswith('#'):
                    line = '        ' + line  # Add 8 spaces
        
        fixed_lines.append(line)
    
    # Write back
    with open(file_path, 'w', encoding='utf-8') as f:
        f.writelines(fixed_lines)
    
    print(f"✅ Fixed indentation in {file_path}")
    print(f"   Affected lines: {fix_start}-{fix_end}")

if __name__ == '__main__':
    fix_indentation()
