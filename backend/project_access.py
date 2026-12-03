"""Project grants extend existing application grants without a schema change."""
PROJECT_PREFIX = 'project:'


def unrestricted(user):
    return user.role == 'admin' or user.allowed_apps is None


def name_allowed(user, name):
    if unrestricted(user):
        return True
    if not isinstance(user.allowed_apps, list):
        return False
    grants = {grant for grant in user.allowed_apps if isinstance(grant, str)}
    project, separator, service = name.partition('/')
    return (name in grants and not name.startswith(PROJECT_PREFIX)) or bool(
        separator and project and service and PROJECT_PREFIX + project in grants
    )


def visible_names(user, names):
    if unrestricted(user):
        return None
    return {name for name in names if name_allowed(user, name)}
