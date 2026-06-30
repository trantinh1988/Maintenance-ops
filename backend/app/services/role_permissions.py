"""Default permission matrices for system roles."""

MODULE_ACTIONS = {
    'dashboard': ['view'],
    'projects': ['view', 'create', 'edit', 'delete'],
    'buildings': ['view', 'create', 'edit', 'delete'],
    'equipment': ['view', 'create', 'edit', 'delete'],
    'maintenance': ['view', 'create', 'edit', 'delete'],
    'incidents': ['view', 'create', 'edit', 'delete'],
    'assignments': ['view', 'create', 'edit', 'delete'],
    'reports': ['view'],
    'users_admin': ['view', 'create', 'edit', 'delete'],
    'users_employee': ['view', 'create', 'edit', 'delete'],
}


def build_module_permissions(enabled_actions):
    perms = {}
    for module, actions in MODULE_ACTIONS.items():
        perms[module] = {action: action in enabled_actions for action in actions}
    return perms


def full_permissions():
    """Admin / Manager — full access to all modules."""
    enabled = []
    for actions in MODULE_ACTIONS.values():
        enabled.extend(actions)
    return build_module_permissions(set(enabled))


def project_manager_permissions():
    perms = build_module_permissions(set())
    perms['projects'] = {'view': True, 'create': True, 'edit': True, 'delete': False}
    return perms


def technician_permissions():
    """Technician — UI uses legacy full-access fallback; store empty template."""
    return build_module_permissions(set())
