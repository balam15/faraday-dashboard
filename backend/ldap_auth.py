from typing import Optional, Tuple
from ldap3 import Server, Connection, ALL, SUBTREE, Tls
from ldap3.core.exceptions import LDAPException
from ldap3.utils.conv import escape_filter_chars
import logging
import re
import ssl

from models import LdapConfig, LdapGroupMapping
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def get_ldap_config(db: Session) -> Optional[LdapConfig]:
    return db.query(LdapConfig).filter(LdapConfig.id == 1).first()


def build_tls(db: Session, cfg: LdapConfig) -> Optional[Tls]:
    """Build the ldap3 Tls object for a connection.

    When certificate verification is on, any CA/SSL certificates imported
    under Settings → Certificates (usage 'ldap' or 'all') are supplied as
    trust anchors so LDAPS to an internal AD with a private CA works without
    disabling verification.
    """
    if not cfg.use_ssl or not cfg.tls_verify:
        raise ValueError("LDAP requires LDAPS and certificate verification. Import the trusted CA first.")

    from models import Certificate  # local import to avoid a cycle
    pems = [
        c.pem
        for c in db.query(Certificate).filter(Certificate.usage.in_(("ldap", "all"))).all()
        if c.pem
    ]
    ca_data = "\n".join(pems) if pems else None
    return Tls(validate=ssl.CERT_REQUIRED, ca_certs_data=ca_data)


def _build_login_search_filter(cfg: LdapConfig, safe_username: str) -> str:
    """Build the filter that locates the ONE user signing in.

    The admin's configured `user_filter` serves two purposes at once:
    restricting who may log in (e.g. only members of a specific AD group) and
    locating the account. It may contain a `{username}` placeholder — which is
    substituted directly — or be a membership/objectClass restriction with no
    placeholder, in which case we AND a username match onto it so the search
    resolves to a single user instead of every member of the group.

    `safe_username` must already be escaped with escape_filter_chars.
    """
    attr = cfg.username_attr or "sAMAccountName"
    raw = cfg.user_filter or f"({attr}={{username}})"
    if "{username}" in raw:
        search_filter = raw.replace("{username}", safe_username)
    else:
        # No placeholder → restriction-only filter; require the username too.
        search_filter = f"(&{raw}({attr}={safe_username}))"
    if not search_filter.startswith("("):
        raise ValueError("Invalid LDAP login filter")
    return search_filter


def _login_filter_group_dns(cfg: Optional[LdapConfig]) -> list[str]:
    """Group DNs referenced by `memberOf=<DN>` clauses in the login filter.

    Lets the directory-groups browser show only the groups that actually gate
    login, instead of every group in the directory. Returns [] when the filter
    has no such clause (then the browser falls back to listing all groups).
    """
    if not cfg or not cfg.user_filter:
        return []
    # An AD DN never contains an unescaped ')', so stop the match there.
    return [m.strip() for m in re.findall(r"memberOf=([^)]+)", cfg.user_filter, re.IGNORECASE)]


def verify_user_mapping(username: str, db: Session, cfg: Optional[LdapConfig] = None) -> dict:
    """Look a user up in the directory (service-account bind, no password
    check) and report the attributes and the role they would be granted.

    `cfg` may be a transient (unsaved) config so the admin can verify against
    the values currently in the form. Falls back to the saved config.

    Raises ValueError with a human-readable message on any failure so the
    UI can explain exactly what went wrong.
    """
    if cfg is None:
        cfg = get_ldap_config(db)
    if not cfg or not cfg.host:
        raise ValueError("LDAP is not configured yet. Fill in the connection details and save first.")
    if not cfg.bind_dn or not cfg.bind_password:
        raise ValueError("No service account (Bind DN / password) is set — it is required to search for users.")
    if not cfg.base_dn:
        raise ValueError("Base DN is empty. Set it (e.g. DC=example,DC=com) so the directory can be searched.")

    try:
        tls = build_tls(db, cfg)
        server = Server(cfg.host, port=cfg.port, use_ssl=cfg.use_ssl, tls=tls, get_info=ALL, connect_timeout=10)
        conn = Connection(server, user=cfg.bind_dn, password=cfg.bind_password, auto_bind=True, auto_referrals=False, receive_timeout=15)
    except LDAPException as e:
        raise ValueError(f"Could not bind with the service account: {e}") from e
    except Exception as e:  # TLS / DNS / socket errors
        raise ValueError(f"Could not reach the LDAP server: {e}") from e

    try:
        safe_username = escape_filter_chars(username)
        search_filter = _build_login_search_filter(cfg, safe_username)

        conn.search(
            search_base=cfg.base_dn,
            search_filter=search_filter,
            search_scope=SUBTREE,
            attributes=[cfg.username_attr, cfg.email_attr, cfg.display_name_attr,
                        "memberOf", "distinguishedName"],
        )
        if not conn.entries:
            raise ValueError(
                f"User '{username}' was not found under {cfg.base_dn}. "
                "Check the username attribute and search filter."
            )

        entry = conn.entries[0]

        def attr(name: str) -> str:
            try:
                v = getattr(entry, name)
                return str(v) if v else ""
            except Exception:
                return ""

        groups: list[str] = []
        try:
            if entry.memberOf:
                groups = [str(g) for g in entry.memberOf]
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")

        role, apps = resolve_role_from_groups(groups, db)
        return {
            "dn": entry.entry_dn,
            "username": attr(cfg.username_attr) or username,
            "email": attr(cfg.email_attr),
            "display_name": attr(cfg.display_name_attr),
            "groups": groups,
            "resolved_role": role,
            "allowed_apps": apps,
        }
    finally:
        try:
            conn.unbind()
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")


def ldap_authenticate(
    username: str,
    password: str,
    db: Session,
) -> Tuple[bool, Optional[dict]]:
    """
    Attempt to authenticate username/password against LDAP.
    Returns (success, user_info_dict).
    user_info contains: username, email, display_name, groups (list of DNs)
    """
    cfg = get_ldap_config(db)
    if not username.strip() or not password or not cfg or not cfg.host:
        return False, None

    bind_conn = None
    user_conn = None
    try:
        # TLS setup (uses any imported CA certs when verification is on)
        tls = build_tls(db, cfg)

        server = Server(
            cfg.host,
            port=cfg.port,
            use_ssl=cfg.use_ssl,
            tls=tls,
            get_info=ALL,
            connect_timeout=10,
        )

        # Bind with service account to search for the user
        bind_conn = Connection(
            server,
            user=cfg.bind_dn,
            password=cfg.bind_password,
            auto_bind=True,
            auto_referrals=False,
            receive_timeout=15,
        )

        # Build search filter. Escape the username so it can't inject LDAP
        # filter syntax (e.g. "*", ")(uid=*") — an auth bypass otherwise.
        # When the configured filter is a membership restriction with no
        # {username} placeholder (e.g. gating login to one AD group), a
        # username match is AND-ed on so the search resolves to the single
        # user signing in instead of the first member of the group.
        safe_username = escape_filter_chars(username)
        search_filter = _build_login_search_filter(cfg, safe_username)

        bind_conn.search(
            search_base=cfg.base_dn,
            search_filter=search_filter,
            search_scope=SUBTREE,
            attributes=[
                cfg.username_attr,
                cfg.email_attr,
                cfg.display_name_attr,
                "memberOf",
                "distinguishedName",
            ],
        )

        if len(bind_conn.entries) != 1:
            return False, None

        user_entry = bind_conn.entries[0]
        user_dn = user_entry.entry_dn

        # Now try to bind as the user to verify password
        user_conn = Connection(
            server,
            user=user_dn,
            password=password,
            auto_bind=True,
            auto_referrals=False,
            receive_timeout=15,
        )

        # Extract attributes safely
        def get_attr(entry, attr: str) -> str:
            try:
                val = getattr(entry, attr)
                return str(val) if val else ""
            except Exception:
                return ""

        groups: list[str] = []
        try:
            member_of = user_entry.memberOf
            if member_of:
                groups = [str(g) for g in member_of]
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")

        user_info = {
            "username": get_attr(user_entry, cfg.username_attr) or username,
            "email": get_attr(user_entry, cfg.email_attr),
            "display_name": get_attr(user_entry, cfg.display_name_attr),
            "groups": groups,
        }
        return True, user_info

    except (LDAPException, ValueError):
        logger.warning("LDAP authentication or configuration failed")
        return False, None
    except Exception:
        logger.warning("Unexpected LDAP authentication failure")
        return False, None
    finally:
        for connection in (user_conn, bind_conn):
            if connection is not None:
                try:
                    connection.unbind()
                except (LDAPException, OSError):
                    logger.warning("LDAP connection cleanup failed")


def resolve_role_from_groups(groups: list[str], db: Session) -> Tuple[str, Optional[list]]:
    """Given the user's AD group DNs, return the best matching role (system OR
    custom) and its allowed apps.

    When several groups match, the role granting the most permissions wins
    (admin, which holds everything, always ranks highest). If no group matches,
    the user gets `viewer` with no app access until an admin grants some.
    """
    role, apps, _matched = resolve_role_from_groups_ex(groups, db)
    return role, apps


def resolve_role_from_groups_ex(
    groups: list[str], db: Session
) -> Tuple[str, Optional[list], bool]:
    """Like :func:`resolve_role_from_groups`, but also reports whether an AD
    group mapping actually matched.

    Returns ``(role, apps, matched)``. When ``matched`` is False no group
    mapping applied and the role falls back to ``viewer`` — callers can use this
    to decide whether AD should overwrite an existing (possibly admin-edited)
    role or leave it alone.
    """
    from models import Role

    def normalize(name: str) -> str:
        return (name or "").strip().lower().replace(" ", "_")

    # permission-count per role name (admin => everything)
    role_rank: dict = {}
    for r in db.query(Role).all():
        role_rank[r.name] = 10_000 if r.name == "admin" else len(r.permissions or [])

    matched = []  # (rank, role_name, apps)
    for mapping in db.query(LdapGroupMapping).all():
        if any(g.lower() == mapping.group_dn.lower() for g in groups):
            role = normalize(mapping.role)
            if role in role_rank:  # ignore mappings to roles that no longer exist
                matched.append((role_rank[role], role, mapping.apps))

    if not matched:
        return "viewer", [], False  # deny-by-default: no app access until granted

    matched.sort(key=lambda x: x[0], reverse=True)
    _, best_role, best_apps = matched[0]
    return best_role, best_apps, True


# ─────────────────────────────────────────────
# Live directory enumeration (browse AD without waiting for logins)
# ─────────────────────────────────────────────

def _connect(db: Session, cfg: LdapConfig) -> Connection:
    """Bind with the service account. Raises ValueError with a clear message."""
    if not cfg or not cfg.host:
        raise ValueError("LDAP is not configured yet. Fill in the connection details and save first.")
    if not cfg.bind_dn or not cfg.bind_password:
        raise ValueError("No service account (Bind DN / password) is set — it is required to browse the directory.")
    if not cfg.base_dn:
        raise ValueError("Base DN is empty. Set it (e.g. DC=example,DC=com) so the directory can be searched.")
    try:
        tls = build_tls(db, cfg)
        server = Server(cfg.host, port=cfg.port, use_ssl=cfg.use_ssl, tls=tls, get_info=ALL, connect_timeout=10)
        return Connection(server, user=cfg.bind_dn, password=cfg.bind_password, auto_bind=True, auto_referrals=False, receive_timeout=15)
    except LDAPException as e:
        raise ValueError(f"Could not bind with the service account: {e}") from e
    except Exception as e:
        raise ValueError(f"Could not reach the LDAP server: {e}") from e


def _attr(entry, name: str) -> str:
    try:
        v = getattr(entry, name)
        return str(v) if v else ""
    except Exception:
        return ""


def _entry_groups(entry) -> list[str]:
    try:
        if entry.memberOf:
            return [str(g) for g in entry.memberOf]
    except Exception:
        logger.warning("LDAP metadata or connection cleanup failed")
    return []


def list_directory_users(db: Session, limit: int = 200, cfg: Optional[LdapConfig] = None) -> list[dict]:
    """Enumerate the users allowed to sign in (the login filter), live from AD.

    `cfg` may be a transient (unsaved) config so an admin can preview the
    result of the values currently in the form. Returns each user's attributes
    plus the role they would be granted from their group memberships. Read-only
    preview — no accounts are created.
    """
    if cfg is None:
        cfg = get_ldap_config(db)
    conn = _connect(db, cfg)
    try:
        # Use the configured login filter so the list matches exactly who can
        # authenticate. Replace the {username} placeholder with a wildcard.
        base_filter = cfg.user_filter or "(&(objectClass=user)(objectCategory=person))"
        search_filter = base_filter.replace("{username}", "*") if "{username}" in base_filter else base_filter
        if not search_filter.startswith("("):
            search_filter = f"({cfg.username_attr}=*)"

        conn.search(
            search_base=cfg.base_dn,
            search_filter=search_filter,
            search_scope=SUBTREE,
            attributes=[cfg.username_attr, cfg.email_attr, cfg.display_name_attr, "memberOf"],
            paged_size=limit,
            size_limit=limit,
        )
        users = []
        for e in list(conn.entries)[:limit]:
            groups = _entry_groups(e)
            role, apps = resolve_role_from_groups(groups, db)
            users.append({
                "username": _attr(e, cfg.username_attr),
                "email": _attr(e, cfg.email_attr),
                "display_name": _attr(e, cfg.display_name_attr),
                "groups_count": len(groups),
                "resolved_role": role,
                "allowed_apps": apps,
                "dn": e.entry_dn,
            })
        # Stable, human-friendly ordering.
        users.sort(key=lambda u: (u["display_name"] or u["username"] or "").lower())
        return users
    finally:
        try:
            conn.unbind()
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")


def list_directory_groups(db: Session, limit: int = 200) -> list[dict]:
    """Enumerate security groups live from AD (name, DN, member count, and the
    platform role mapped to them if any)."""
    cfg = get_ldap_config(db)
    conn = _connect(db, cfg)
    try:
        # If the login filter gates on group membership (memberOf=<DN> clauses),
        # show only those groups; otherwise fall back to listing every group.
        allowed_dns = _login_filter_group_dns(cfg)
        if allowed_dns:
            clauses = "".join(
                f"(distinguishedName={escape_filter_chars(dn)})" for dn in allowed_dns
            )
            group_filter = f"(&(objectClass=group)(|{clauses}))"
        else:
            group_filter = "(objectClass=group)"

        conn.search(
            search_base=cfg.base_dn,
            search_filter=group_filter,
            search_scope=SUBTREE,
            attributes=["cn", "member"],
            paged_size=limit,
            size_limit=limit,
        )
        # Map DN → mapped platform role (lowercased) for a quick lookup.
        mapped = {}
        for m in db.query(LdapGroupMapping).all():
            mapped[m.group_dn.lower()] = (m.role or "").strip().lower().replace(" ", "_")

        groups = []
        for e in list(conn.entries)[:limit]:
            dn = e.entry_dn
            try:
                members = list(e.member) if e.member else []
            except Exception:
                members = []
            groups.append({
                "dn": dn,
                "name": _attr(e, "cn") or dn,
                "member_count": len(members),
                "mapped_role": mapped.get(dn.lower()),
            })
        groups.sort(key=lambda g: (g["name"] or "").lower())
        return groups
    finally:
        try:
            conn.unbind()
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")


def list_group_members(db: Session, group_dn: str, limit: int = 200) -> list[dict]:
    """List the users that belong to a given group DN, live from AD."""
    cfg = get_ldap_config(db)
    conn = _connect(db, cfg)
    try:
        safe_dn = escape_filter_chars(group_dn)
        conn.search(
            search_base=cfg.base_dn,
            search_filter=f"(&({cfg.username_attr}=*)(memberOf={safe_dn}))",
            search_scope=SUBTREE,
            attributes=[cfg.username_attr, cfg.email_attr, cfg.display_name_attr],
            paged_size=limit,
            size_limit=limit,
        )
        members = [{
            "username": _attr(e, cfg.username_attr),
            "email": _attr(e, cfg.email_attr),
            "display_name": _attr(e, cfg.display_name_attr),
        } for e in list(conn.entries)[:limit]]
        members.sort(key=lambda m: (m["display_name"] or m["username"] or "").lower())
        return members
    finally:
        try:
            conn.unbind()
        except Exception:
            logger.warning("LDAP metadata or connection cleanup failed")
