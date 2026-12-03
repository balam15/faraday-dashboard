import os
import logging
import re as _re
from contextlib import asynccontextmanager
from threading import BoundedSemaphore
from fastapi import UploadFile, File, Form, Header, BackgroundTasks
from models import Application, ImageTag, Scan, Finding, ApiKey, ScanSnapshot
import parsers
import ingest
from classification import QUALITY
import serializers
import api_keys
from fastapi import FastAPI, Depends, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from typing import Optional
from datetime import datetime, timedelta

from models import (
    init_db, get_db, SessionLocal, User, SystemConfig, LdapConfig,
    LdapGroupMapping, Role, Activity, Certificate,
)
from auth import hash_password, verify_password, create_access_token, decode_token
from ldap_auth import ldap_authenticate, resolve_role_from_groups_ex
import permissions
import project_access
from display_time import WIB
import settings_store
import mailer

from fastapi.openapi.docs import get_redoc_html

# Disable the built-in ReDoc route so we can pin a stable CDN bundle below.
# FastAPI's default points at redoc@next, which is frequently broken.
@asynccontextmanager
async def lifespan(_app):
    startup()
    yield


app = FastAPI(title="Vulnera Dashboard API", version="1.0.0", redoc_url=None, lifespan=lifespan)


@app.get("/redoc", include_in_schema=False)
def custom_redoc():
    return get_redoc_html(
        openapi_url=app.openapi_url,
        title=f"{app.title} - ReDoc",
        redoc_js_url="https://cdn.jsdelivr.net/npm/redoc@2/bundles/redoc.standalone.js",
    )

# The frontend reaches the API through Next.js server-side rewrites (same
# origin), so cross-origin access is off by default. Set CORS_ORIGINS
# (comma-separated) only if a browser must call the API directly.
_cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
if _cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


def startup():
    init_db()
    db = SessionLocal()
    try:
        permissions.seed_system_roles(db)
    finally:
        db.close()


# ─────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────

def is_first_run(db: Session) -> bool:
    cfg = db.query(SystemConfig).filter(SystemConfig.key == "first_run_complete").first()
    return cfg is None


def _extract_token(request: Request) -> str:
    """Bearer header first, then the httpOnly cookie set at login."""
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        tok = header[len("Bearer "):].strip()
        if tok:
            return tok
    return (request.cookies.get("faraday_token") or "").strip()


_COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"


def _issue_session(response: Response, db: Session, user: User) -> str:
    """Create a JWT with the configured lifetime and set it as an httpOnly
    cookie. Honors the Security settings (session timeout, force HTTPS)."""
    st = settings_store.get_settings(db)
    minutes = int(st.get("session_timeout_minutes") or 480)
    secure = _COOKIE_SECURE or bool(st.get("force_https"))
    token = create_access_token(
        {"sub": user.username, "role": user.role},
        expires_delta=timedelta(minutes=minutes),
    )
    response.set_cookie(
        key="faraday_token",
        value=token,
        max_age=minutes * 60,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )
    return token


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = _extract_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    payload = decode_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = db.query(User).filter(User.username == payload.get("sub")).first()
    if not user or not user.active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return user


def require_admin(user: User = Depends(get_current_user)):
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


def require_permission(perm: str):
    """Dependency factory: allow the request only if the user's role grants
    `perm`. The admin role implicitly holds every permission."""
    def _dep(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
        if perm in {"manage_users", "manage_roles", "manage_settings"} and not project_access.unrestricted(user):
            raise HTTPException(status_code=403, detail="Global administration requires unrestricted scope")
        if not permissions.has_permission(db, user, perm):
            raise HTTPException(status_code=403, detail=f"Missing permission: {perm}")
        return user
    return _dep


def record_activity(db: Session, kind: str, message: str, actor: Optional[str] = None) -> None:
    """Append an event to the dashboard activity feed. Best-effort, and only
    when Audit Logging is enabled in Settings → Security."""
    try:
        if not settings_store.get_settings(db).get("audit_logging", True):
            return
        db.add(Activity(kind=kind, message=message[:512], actor=actor))
        db.commit()
    except Exception:
        db.rollback()


# ─────────────────────────────────────────────
# Schemas
# ─────────────────────────────────────────────

class SetupRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=128)
    email: Optional[str] = None
    display_name: Optional[str] = None


class LoginRequest(BaseModel):
    username: str
    password: str
    auth_type: str = "auto"    # "auto" | "local" | "ldap"


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class UserOut(BaseModel):
    id: str
    username: str
    email: Optional[str]
    display_name: Optional[str]
    role: str
    auth_type: str
    # None = all apps; [] = no access yet; [names] = specific apps.
    allowed_apps: Optional[list] = None
    is_active: bool = Field(validation_alias="active")
    last_login: Optional[datetime]
    created_at: datetime

    class Config:
        from_attributes = True


class LdapConfigIn(BaseModel):
    host: str
    port: int = 636
    base_dn: str
    bind_dn: str
    bind_password: Optional[str] = None
    user_filter: Optional[str] = None
    username_attr: str = "sAMAccountName"
    email_attr: str = "mail"
    display_name_attr: str = "displayName"
    tls_verify: bool = True
    use_ssl: bool = True


class GroupMappingIn(BaseModel):
    group_dn: str
    role: str
    apps: Optional[list[str]] = None


# ─────────────────────────────────────────────
# Routes: System
# ─────────────────────────────────────────────

@app.get("/api/system/status")
def system_status(db: Session = Depends(get_db)):
    """Returns whether first-run setup is needed."""
    return {"first_run": is_first_run(db)}


@app.post("/api/system/setup")
def first_run_setup(body: SetupRequest, response: Response, db: Session = Depends(get_db)):
    """Create the initial admin account. Can only be called once."""
    if not is_first_run(db):
        raise HTTPException(status_code=400, detail="Setup already completed")

    existing = db.query(User).filter(User.username == body.username).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username already taken")

    admin = User(
        username=body.username,
        email=body.email,
        display_name=body.display_name or body.username,
        hashed_password=hash_password(body.password),
        auth_type="local",
        role="admin",
        active=True,
    )
    db.add(admin)

    # Mark first run as complete
    db.add(SystemConfig(key="first_run_complete", value="true"))
    db.commit()

    token = _issue_session(response, db, admin)
    return TokenResponse(
        access_token=token,
        user={"username": admin.username, "role": admin.role, "auth_type": "local"},
    )


# ─────────────────────────────────────────────
# Routes: Auth
# ─────────────────────────────────────────────

def _try_local_login(db: Session, username: str, password: str) -> Optional[User]:
    """Return the user if local credentials are valid; None if there's no such
    local account. Raises 401 only when the account exists but is disabled."""
    user = db.query(User).filter(User.username == username).first()
    if not user or user.auth_type != "local" or not user.hashed_password:
        return None
    if not verify_password(password, user.hashed_password):
        return None
    if not user.active:
        raise HTTPException(status_code=401, detail="Account disabled")
    return user


def _try_ldap_login(db: Session, username: str, password: str) -> Optional[User]:
    """Authenticate against LDAP and upsert the user. None if LDAP rejects.

    Hybrid role resolution:
      * A matching AD group mapping is authoritative and is (re)applied on every
        login, taking precedence over any manual dashboard edit.
      * When NO group mapping matches, a new account defaults to viewer, but an
        existing account's role/app access are left untouched — so an admin can
        manually manage users who have no AD group mapping and the change sticks.
    Directory profile attributes (email, display name) are refreshed either way.
    """
    success, user_info = ldap_authenticate(username, password, db)
    if not success or not user_info:
        return None

    role, allowed_apps, matched = resolve_role_from_groups_ex(
        user_info.get("groups", []), db
    )
    user = db.query(User).filter(User.username == user_info["username"]).first()
    if not user:
        # First sign-in: role from the matching mapping, else viewer.
        user = User(
            username=user_info["username"],
            email=user_info.get("email"),
            display_name=user_info.get("display_name"),
            auth_type="ldap",
            role=role,
            allowed_apps=allowed_apps,
        )
        db.add(user)
    else:
        if user.auth_type != "ldap" or not user.active:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        # Only overwrite from AD when a group mapping actually matched; without
        # one, keep the admin-managed role/app access instead of resetting it.
        if matched:
            user.role = role
            user.allowed_apps = allowed_apps
        user.email = user_info.get("email") or user.email
        user.display_name = user_info.get("display_name") or user.display_name
    return user


@app.post("/api/auth/login", response_model=TokenResponse)
def login(body: LoginRequest, response: Response, db: Session = Depends(get_db)):
    if is_first_run(db):
        raise HTTPException(status_code=403, detail="Setup required")

    st = settings_store.get_settings(db)
    mode = (body.auth_type or "auto").lower()

    # Account lockout (Security setting) — checked against the local account.
    local_user = db.query(User).filter(User.username == body.username).first()
    now = datetime.utcnow()
    if local_user and local_user.locked_until and local_user.locked_until > now:
        mins = max(1, int((local_user.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(status_code=429, detail=f"Account locked. Try again in {mins} minute(s).")

    user: Optional[User] = None
    # Try local first (no network round-trip), then LDAP — so the login form
    # needs no "local vs AD" choice.
    if mode in ("auto", "local"):
        user = _try_local_login(db, body.username, body.password)
    if user is None and mode in ("auto", "ldap"):
        user = _try_ldap_login(db, body.username, body.password)

    if user is None:
        # Count the failed attempt against a known local account and lock it
        # once the configured threshold is reached.
        max_attempts = int(st.get("max_login_attempts") or 0)
        if local_user and max_attempts > 0:
            local_user.failed_login_attempts = (local_user.failed_login_attempts or 0) + 1
            if local_user.failed_login_attempts >= max_attempts:
                local_user.locked_until = now + timedelta(minutes=int(st.get("lockout_minutes") or 15))
                local_user.failed_login_attempts = 0
            db.commit()
        raise HTTPException(status_code=401, detail="Invalid credentials")

    # Success — clear any lockout counters and stamp last login.
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login = now
    db.commit()

    token = _issue_session(response, db, user)
    return TokenResponse(
        access_token=token,
        user={
            "username": user.username,
            "role": user.role,
            "display_name": user.display_name,
            "auth_type": user.auth_type,
            "allowed_apps": user.allowed_apps,
        },
    )


@app.get("/api/auth/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {
        "username": current_user.username,
        "email": current_user.email,
        "display_name": current_user.display_name,
        "role": current_user.role,
        "auth_type": current_user.auth_type,
        "allowed_apps": current_user.allowed_apps,
        "permissions": sorted(permissions.user_permissions(db, current_user)),
    }


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie("faraday_token", path="/")
    return {"ok": True}


@app.get("/api/activity")
def list_activity(
    limit: int = 30,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # The activity feed is an org-wide audit log (imports, deletes, user/role
    # changes across every application). Users restricted to specific apps —
    # i.e. app teams — must not see other teams' activity, so they get nothing.
    if not project_access.unrestricted(user):
        return []
    rows = (
        db.query(Activity)
        .order_by(Activity.created_at.desc())
        .limit(min(max(limit, 1), 100))
        .all()
    )
    return [
        {
            "id": r.id,
            "kind": r.kind,
            "message": r.message,
            "actor": r.actor,
            "created_at": serializers.iso(r.created_at),
        }
        for r in rows
    ]


# ─────────────────────────────────────────────
# Routes: System settings (Security + Notifications)
# ─────────────────────────────────────────────

@app.get("/api/settings")
def get_settings(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    return settings_store.public_settings(db)


@app.put("/api/settings")
def put_settings(
    body: dict,
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission("manage_settings")),
):
    settings_store.save_settings(db, body or {})
    record_activity(db, "settings", "Updated system settings", actor=actor.username)
    return settings_store.public_settings(db)


# ─────────────────────────────────────────────
# Routes: Users (admin only)
# ─────────────────────────────────────────────

@app.get("/api/users", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_users"))):
    return db.query(User).all()


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=128)
    email: Optional[str] = None
    display_name: Optional[str] = None
    role: str = "viewer"
    # App access: [] = no apps (deny-by-default), None = all apps,
    # [names] = specific apps. Defaults to no access — an admin grants it.
    allowed_apps: Optional[list[str]] = Field(default_factory=list)


@app.post("/api/users", response_model=UserOut)
def create_user(body: UserCreate, db: Session = Depends(get_db), actor: User = Depends(require_permission("manage_users"))):
    if not permissions.role_exists(db, body.role):
        raise HTTPException(status_code=400, detail="Invalid role")
    if db.query(User).filter(User.username == body.username).first():
        raise HTTPException(status_code=400, detail="Username already exists")
    user = User(
        username=body.username,
        email=body.email,
        display_name=body.display_name or body.username,
        hashed_password=hash_password(body.password),
        auth_type="local",
        role=body.role,
        allowed_apps=body.allowed_apps,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    record_activity(db, "user", f"Created user {user.username} ({user.role})", actor=actor.username)
    return user


class UserAppsUpdate(BaseModel):
    # Explicit null = all apps; [] = no access; names or project:<name> = grants.
    allowed_apps: Optional[list[str]] = Field(...)


@app.patch("/api/users/{user_id}/apps")
def update_user_apps(
    user_id: str,
    body: UserAppsUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_users")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.allowed_apps = body.allowed_apps
    db.commit()
    record_activity(db, "user", f"Updated access scope for {user.username}", actor=_.username)
    return {"ok": True}


@app.patch("/api/users/{user_id}/active")
def set_user_active(
    user_id: str,
    active: bool,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id and not active:
        raise HTTPException(status_code=400, detail="Cannot disable your own account")
    user.active = active
    db.commit()
    return {"ok": True}


@app.patch("/api/users/{user_id}/role")
def update_user_role(
    user_id: str,
    role: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_users")),
):
    if not permissions.role_exists(db, role):
        raise HTTPException(status_code=400, detail="Invalid role")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.role = role
    db.commit()
    return {"ok": True}


@app.delete("/api/users/{user_id}")
def delete_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")
    uname = user.username
    db.delete(user)
    db.commit()
    record_activity(db, "user", f"Deleted user {uname}", actor=current_user.username)
    return {"ok": True}


# ─────────────────────────────────────────────
# Routes: Roles (manage_roles — only admin by default)
# ─────────────────────────────────────────────


_ROLE_NAME_RE = _re.compile(r"^[a-z0-9_]{2,64}$")


class RoleIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=64)
    description: Optional[str] = ""
    permissions: list[str] = []


class RoleUpdate(BaseModel):
    description: Optional[str] = None
    permissions: Optional[list[str]] = None


def _role_dict(db: Session, role: Role) -> dict:
    user_count = db.query(User).filter(User.role == role.name).count()
    return {
        "name": role.name,
        "description": role.description or "",
        "permissions": role.permissions or [],
        "is_system": bool(role.system_role),
        "user_count": user_count,
    }


@app.get("/api/roles")
def list_roles(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    # Any authenticated user may read the role list (needed to render dropdowns);
    # role names/permissions are not sensitive.
    rows = db.query(Role).all()
    order = {"admin": 0, "security_engineer": 1, "developer": 2, "viewer": 3}
    rows.sort(key=lambda r: (order.get(r.name, 99), r.name))
    return {"roles": [_role_dict(db, r) for r in rows], "all_permissions": permissions.ALL_PERMISSIONS}


@app.post("/api/roles")
def create_role(body: RoleIn, db: Session = Depends(get_db), actor: User = Depends(require_permission("manage_roles"))):
    name = body.name.strip().lower().replace(" ", "_")
    if not _ROLE_NAME_RE.match(name):
        raise HTTPException(status_code=400, detail="Role name must be lowercase letters, numbers, or underscores")
    if db.query(Role).filter(Role.name == name).first():
        raise HTTPException(status_code=400, detail="Role already exists")
    role = Role(
        name=name,
        description=(body.description or "")[:256],
        permissions=permissions.valid_permissions(body.permissions),
        system_role=False,
    )
    db.add(role)
    db.commit()
    record_activity(db, "role", f"Created role {name}", actor=actor.username)
    return _role_dict(db, role)


@app.patch("/api/roles/{name}")
def update_role(name: str, body: RoleUpdate, db: Session = Depends(get_db), _: User = Depends(require_permission("manage_roles"))):
    role = db.query(Role).filter(Role.name == name).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.system_role:
        raise HTTPException(status_code=400, detail="System roles cannot be edited")
    if body.description is not None:
        role.description = body.description[:256]
    if body.permissions is not None:
        role.permissions = permissions.valid_permissions(body.permissions)
    db.commit()
    return _role_dict(db, role)


@app.delete("/api/roles/{name}")
def delete_role(name: str, db: Session = Depends(get_db), actor: User = Depends(require_permission("manage_roles"))):
    role = db.query(Role).filter(Role.name == name).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.system_role:
        raise HTTPException(status_code=400, detail="System roles cannot be deleted")
    in_use = db.query(User).filter(User.role == name).count()
    if in_use:
        raise HTTPException(status_code=400, detail=f"Role is assigned to {in_use} user(s); reassign them first")
    db.delete(role)
    db.commit()
    record_activity(db, "role", f"Deleted role {name}", actor=actor.username)
    return {"ok": True}


# ─────────────────────────────────────────────
# Routes: LDAP Config (admin only)
# ─────────────────────────────────────────────

@app.get("/api/ldap/config")
def get_ldap_config(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    cfg = db.query(LdapConfig).filter(LdapConfig.id == 1).first()
    if not cfg:
        return {}
    data = {c.name: getattr(cfg, c.name) for c in LdapConfig.__table__.columns}
    data.pop("bind_password", None)  # never return password
    return data


@app.put("/api/ldap/config")
def save_ldap_config(
    body: LdapConfigIn,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    if not body.use_ssl or not body.tls_verify:
        raise HTTPException(status_code=400, detail="LDAPS with certificate verification is required.")
    # Don't allow saving an empty / half-filled configuration.
    missing = [
        label for value, label in (
            (body.host, "LDAP Host"),
            (body.base_dn, "Base DN"),
            (body.bind_dn, "Bind DN (service account)"),
        )
        if not (value or "").strip()
    ]
    if missing:
        raise HTTPException(
            status_code=400,
            detail="Please fill in: " + ", ".join(missing) + ".",
        )
    existing = db.query(LdapConfig).filter(LdapConfig.id == 1).first()
    # A password is required the first time (there's nothing saved to reuse).
    if not (body.bind_password or "").strip() and not (existing and existing.bind_password):
        raise HTTPException(status_code=400, detail="Please enter the Bind Password.")

    cfg = existing
    if not cfg:
        cfg = LdapConfig(id=1)
        db.add(cfg)

    cfg.host = body.host
    cfg.port = body.port
    cfg.base_dn = body.base_dn
    cfg.bind_dn = body.bind_dn
    if body.bind_password:
        cfg.bind_password = body.bind_password
    cfg.user_filter = body.user_filter
    cfg.username_attr = body.username_attr
    cfg.email_attr = body.email_attr
    cfg.display_name_attr = body.display_name_attr
    cfg.tls_verify = body.tls_verify
    cfg.use_ssl = body.use_ssl
    db.commit()
    return {"ok": True}


class LdapDraft(BaseModel):
    """The LDAP form values, used to test / verify BEFORE saving. All optional;
    anything omitted falls back to the currently saved config."""
    host: Optional[str] = None
    port: Optional[int] = None
    base_dn: Optional[str] = None
    bind_dn: Optional[str] = None
    bind_password: Optional[str] = None
    user_filter: Optional[str] = None
    username_attr: Optional[str] = None
    email_attr: Optional[str] = None
    display_name_attr: Optional[str] = None
    tls_verify: Optional[bool] = None
    use_ssl: Optional[bool] = None


def _effective_ldap_cfg(db: Session, draft: Optional[LdapDraft]) -> LdapConfig:
    """Build a transient (unsaved) LdapConfig from the draft form values merged
    over the saved config. The bind password falls back to the stored one when
    the admin didn't re-type it, so testing an existing connection still works."""
    saved = db.query(LdapConfig).filter(LdapConfig.id == 1).first()

    def pick(field, default=None):
        if draft is not None:
            v = getattr(draft, field, None)
            if v is not None and v != "":
                return v
        return getattr(saved, field, None) if saved else default

    cfg = LdapConfig(
        id=1,
        host=pick("host"),
        port=pick("port", 636) or 636,
        base_dn=pick("base_dn"),
        bind_dn=pick("bind_dn"),
        bind_password=pick("bind_password"),
        user_filter=pick("user_filter"),
        username_attr=pick("username_attr", "sAMAccountName") or "sAMAccountName",
        email_attr=pick("email_attr", "mail") or "mail",
        display_name_attr=pick("display_name_attr", "displayName") or "displayName",
        # Booleans: prefer the draft's explicit value, else saved, else default.
        tls_verify=(draft.tls_verify if draft and draft.tls_verify is not None
                    else (saved.tls_verify if saved else True)),
        use_ssl=(draft.use_ssl if draft and draft.use_ssl is not None
                 else (saved.use_ssl if saved else True)),
    )
    return cfg


@app.post("/api/ldap/test")
def test_ldap_connection(
    body: Optional[LdapDraft] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    """Bind test using the values in the form (no save required). Falls back to
    the saved config for anything left blank (e.g. the bind password)."""
    from ldap_auth import build_tls
    from ldap3 import Server, Connection, ALL

    cfg = _effective_ldap_cfg(db, body)
    if not cfg.host:
        raise HTTPException(status_code=400, detail="Enter an LDAP host before testing.")
    if not cfg.bind_dn or not cfg.bind_password:
        raise HTTPException(
            status_code=400,
            detail="Enter a service account Bind DN and password before testing.",
        )
    try:
        tls = build_tls(db, cfg)
        server = Server(cfg.host, port=cfg.port, use_ssl=cfg.use_ssl, tls=tls, get_info=ALL, connect_timeout=10)
        conn = Connection(server, user=cfg.bind_dn, password=cfg.bind_password, auto_bind=True, auto_referrals=False, receive_timeout=15)
        conn.unbind()
        return {"ok": True, "message": f"Bound successfully to {cfg.host}:{cfg.port} as {cfg.bind_dn}."}
    except Exception as e:
        msg = str(e)
        hint = ""
        low = msg.lower()
        if "certificate" in low or "ssl" in low or "tls" in low:
            hint = " — the server certificate could not be verified. Import its trusted CA under Settings → Certificates. Verification is required."
        elif "invalidcredentials" in low.replace(" ", "") or "invalid credentials" in low:
            hint = " — the service account Bind DN or password is wrong."
        elif "socket" in low or "connection" in low or "timed out" in low or "unreachable" in low:
            hint = " — the host/port is unreachable. Check the address, firewall, and confirm the configured LDAPS port (typically 636)."
        raise HTTPException(status_code=400, detail=f"LDAP connection failed: {msg}{hint}")


class VerifyMappingIn(LdapDraft):
    """Optional single username to spotlight; otherwise a sample is returned."""
    username: Optional[str] = None


@app.post("/api/ldap/verify-user")
def verify_ldap_mapping(
    body: VerifyMappingIn,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    """Run the LDAP config currently in the form (no save required) and return a
    sample of the users it resolves, with their mapped attributes and role — so
    the admin can confirm the connection + attribute mapping are correct.

    If `username` is provided, only that user is returned (narrowed by it).
    """
    from ldap_auth import list_directory_users

    cfg = _effective_ldap_cfg(db, body)
    uname = (body.username or "").strip()
    # When a specific username is given, narrow the login filter to it so the
    # sample contains just that user.
    if uname:
        from ldap_auth import escape_filter_chars
        safe = escape_filter_chars(uname)
        base = cfg.user_filter or f"({cfg.username_attr}={{username}})"
        cfg.user_filter = base.replace("{username}", safe) if "{username}" in base else f"(&{base}({cfg.username_attr}={safe}))"
    try:
        users = list_directory_users(db, limit=50, cfg=cfg)
        return {"ok": True, "users": users, "total": len(users)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Verification failed: {e}")


def _ldap_configured(db: Session) -> bool:
    from ldap_auth import get_ldap_config as _get_cfg
    cfg = _get_cfg(db)
    return bool(cfg and cfg.host and cfg.bind_dn and cfg.base_dn)


@app.get("/api/ldap/directory-users")
def directory_users(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_users"))):
    """Live list of users allowed to sign in, read straight from the directory.

    `configured` is false (with an empty list) when LDAP isn't set up yet, so
    the UI can show a "connect LDAP first" hint instead of an error.
    """
    from ldap_auth import list_directory_users
    if not _ldap_configured(db):
        return {"configured": False, "users": []}
    try:
        return {"configured": True, "users": list_directory_users(db)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read directory users: {e}")


@app.get("/api/ldap/directory-groups")
def directory_groups(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    from ldap_auth import list_directory_groups
    if not _ldap_configured(db):
        return {"configured": False, "groups": []}
    try:
        return {"configured": True, "groups": list_directory_groups(db)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read directory groups: {e}")


@app.get("/api/ldap/directory-groups/members")
def directory_group_members(
    dn: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    from ldap_auth import list_group_members
    if not _ldap_configured(db):
        return {"configured": False, "members": []}
    try:
        return {"configured": True, "members": list_group_members(db, dn)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read group members: {e}")


# ─────────────────────────────────────────────
# Routes: LDAP Group Mappings (admin only)
# ─────────────────────────────────────────────

@app.get("/api/ldap/groups")
def list_group_mappings(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    return db.query(LdapGroupMapping).all()


@app.post("/api/ldap/groups")
def add_group_mapping(
    body: GroupMappingIn,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    existing = db.query(LdapGroupMapping).filter(
        LdapGroupMapping.group_dn == body.group_dn
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Group DN already mapped")
    mapping = LdapGroupMapping(
        group_dn=body.group_dn,
        role=body.role,
        apps=body.apps,
    )
    db.add(mapping)
    db.commit()
    db.refresh(mapping)
    return mapping


class GroupMappingUpdate(BaseModel):
    role: Optional[str] = None
    apps: Optional[list[str]] = None


@app.patch("/api/ldap/groups/{mapping_id}")
def update_group_mapping(
    mapping_id: str,
    body: GroupMappingUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    mapping = db.query(LdapGroupMapping).filter(LdapGroupMapping.id == mapping_id).first()
    if not mapping:
        raise HTTPException(status_code=404, detail="Mapping not found")
    if body.role is not None:
        mapping.role = body.role
    if "apps" in body.model_fields_set:
        # Explicit null = all apps; omitted = unchanged.
        mapping.apps = body.apps
    db.commit()
    db.refresh(mapping)
    return mapping


@app.delete("/api/ldap/groups/{mapping_id}")
def delete_group_mapping(
    mapping_id: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_settings")),
):
    mapping = db.query(LdapGroupMapping).filter(LdapGroupMapping.id == mapping_id).first()
    if not mapping:
        raise HTTPException(status_code=404, detail="Mapping not found")
    db.delete(mapping)
    db.commit()
    return {"ok": True}


# ─────────────────────────────────────────────
# Routes: Certificates / trust anchors (admin only)
# ─────────────────────────────────────────────

class CertificateIn(BaseModel):
    name: str
    pem: str
    usage: str = "ldap"   # "ldap" | "all"


def _cert_out(c: Certificate) -> dict:
    return {
        "id": c.id,
        "name": c.name,
        "subject": c.subject,
        "issuer": c.issuer,
        "fingerprint": c.fingerprint,
        "not_after": c.not_after.isoformat() + "Z" if c.not_after else None,
        "usage": c.usage,
        "created_by": c.created_by,
        "created_at": c.created_at.isoformat() + "Z" if c.created_at else None,
    }


def _parse_certificate(pem: str) -> dict:
    """Best-effort metadata extraction. Falls back gracefully if the
    `cryptography` package is unavailable so an import still succeeds."""
    meta = {"subject": None, "issuer": None, "fingerprint": None, "not_after": None}
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes
        cert = x509.load_pem_x509_certificate(pem.encode())
        meta["subject"] = cert.subject.rfc4514_string()
        meta["issuer"] = cert.issuer.rfc4514_string()
        meta["fingerprint"] = cert.fingerprint(hashes.SHA256()).hex(":")
        try:
            meta["not_after"] = cert.not_valid_after_utc.replace(tzinfo=None)
        except AttributeError:
            meta["not_after"] = cert.not_valid_after
    except Exception:
        logging.getLogger(__name__).warning("Certificate metadata extraction failed")
    return meta


@app.get("/api/certificates")
def list_certificates(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    return [_cert_out(c) for c in db.query(Certificate).order_by(Certificate.created_at.desc()).all()]


@app.post("/api/certificates")
def add_certificate(
    body: CertificateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission("manage_settings")),
):
    pem = (body.pem or "").strip()
    if "BEGIN CERTIFICATE" not in pem:
        raise HTTPException(status_code=400, detail="That does not look like a PEM certificate (expected a -----BEGIN CERTIFICATE----- block).")
    meta = _parse_certificate(pem)
    cert = Certificate(
        name=body.name.strip() or "Imported certificate",
        pem=pem,
        usage=body.usage if body.usage in ("ldap", "all") else "ldap",
        created_by=actor.username,
        **meta,
    )
    db.add(cert)
    db.commit()
    db.refresh(cert)
    record_activity(db, "import", f"Imported certificate '{cert.name}'", actor=actor.username)
    return _cert_out(cert)


@app.delete("/api/certificates/{cert_id}")
def delete_certificate(
    cert_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(require_permission("manage_settings")),
):
    cert = db.query(Certificate).filter(Certificate.id == cert_id).first()
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    name = cert.name
    db.delete(cert)
    db.commit()
    record_activity(db, "delete", f"Deleted certificate '{name}'", actor=actor.username)
    return {"ok": True}


# ─────────────────────────────────────────────
# Health check
# ─────────────────────────────────────────────

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "faraday-api"}


# ══════════════════════════════════════════════════════════════════
# Scan data: applications, tags, scans, findings, import, API keys
# ══════════════════════════════════════════════════════════════════


# Capability checks are permission-based (see permissions.py); status values
# remain a fixed enum.
_VALID_STATUS = {"open", "mitigated", "false_positive", "accepted"}


def _accessible_app_names(user: User, db: Session) -> Optional[set]:
    if project_access.unrestricted(user):
        return None
    return project_access.visible_names(user, (name for (name,) in db.query(Application.name).all()))


def _app_visible(user: User, app: Application) -> bool:
    return project_access.name_allowed(user, app.name)


def require_import(
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
) -> User:
    if not permissions.has_permission(db, user, "import_scans"):
        raise HTTPException(status_code=403, detail="You cannot import scans")
    return user


# ── Read: applications ────────────────────────────────────────────

@app.get("/api/apps")
def list_apps(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    # Bulk builder: one grouped aggregate instead of loading every finding.
    return serializers.applications_list(db, _accessible_app_names(user, db))


@app.get("/api/apps/{app_id}")
def get_app(app_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    app_row = db.query(Application).filter(Application.id == app_id).first()
    if not app_row or not _app_visible(user, app_row):
        raise HTTPException(status_code=404, detail="Application not found")
    return serializers.application_dict(app_row)


@app.delete("/api/apps/{app_id}")
def delete_app(app_id: str, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_applications"))):
    app_row = db.query(Application).filter(Application.id == app_id).first()
    if not app_row or not _app_visible(user, app_row):
        raise HTTPException(status_code=404, detail="Application not found")
    app_name = app_row.name
    db.delete(app_row)
    db.commit()
    record_activity(db, "application", f"Deleted application {app_name}", actor=user.username)
    return {"ok": True}


@app.delete("/api/tags/{tag_id}")
def delete_tag(tag_id: str, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_applications"))):
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    label = f"{tag.application.name}:{tag.tag}"
    db.delete(tag)  # cascades to its scans and findings
    db.commit()
    record_activity(db, "application", f"Deleted image tag {label}", actor=user.username)
    return {"ok": True}


# ── Vulnerability gate (pass/fail) ────────────────────────────────

class GateRequest(BaseModel):
    status: str = Field(..., description='"pass" or "fail"')
    note: Optional[str] = Field(None, max_length=1000)


@app.post("/api/tags/{tag_id}/gate")
def set_tag_gate(
    tag_id: str,
    body: GateRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("manage_findings")),
):
    """Mark an image tag as pass/fail for the vulnerability review. Only roles
    with ``manage_findings`` (security engineer and admin) may call this."""
    status = (body.status or "").strip().lower()
    if status not in ("pass", "fail"):
        raise HTTPException(status_code=400, detail="status must be 'pass' or 'fail'")
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")

    tag.gate_status = status
    tag.gate_by = user.username
    tag.gate_at = datetime.utcnow()
    tag.gate_note = (body.note or "").strip() or None
    db.commit()
    db.refresh(tag)

    label = f"{tag.application.name}:{tag.tag}"
    record_activity(db, "gate", f"Marked {label} as {status.upper()}", actor=user.username)
    return serializers.tag_dict(tag)


@app.delete("/api/tags/{tag_id}/gate")
def clear_tag_gate(
    tag_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("manage_findings")),
):
    """Reset an image tag's gate decision back to 'not reviewed'."""
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    tag.gate_status = None
    tag.gate_by = None
    tag.gate_at = None
    tag.gate_note = None
    db.commit()
    db.refresh(tag)
    label = f"{tag.application.name}:{tag.tag}"
    record_activity(db, "gate", f"Cleared gate decision for {label}", actor=user.username)
    return serializers.tag_dict(tag)


@app.post("/api/tags/{tag_id}/quality-gate")
def set_quality_gate(
    tag_id: str,
    body: GateRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("manage_findings")),
):
    """Mark an image tag as pass/fail for the code quality review. Only roles
    with ``manage_findings`` (security engineer and admin) may call this."""
    status = (body.status or "").strip().lower()
    if status not in ("pass", "fail"):
        raise HTTPException(status_code=400, detail="status must be 'pass' or 'fail'")
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")

    tag.quality_gate_status = status
    tag.quality_gate_by = user.username
    tag.quality_gate_at = datetime.utcnow()
    tag.quality_gate_note = (body.note or "").strip() or None
    db.commit()
    db.refresh(tag)

    label = f"{tag.application.name}:{tag.tag}"
    record_activity(db, "gate", f"Quality gate: marked {label} as {status.upper()}", actor=user.username)
    return serializers.tag_dict(tag)


@app.delete("/api/tags/{tag_id}/quality-gate")
def clear_quality_gate(
    tag_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("manage_findings")),
):
    """Reset an image tag's gate decision back to 'not reviewed'."""
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    tag.quality_gate_status = None
    tag.quality_gate_by = None
    tag.quality_gate_at = None
    tag.quality_gate_note = None
    db.commit()
    db.refresh(tag)
    label = f"{tag.application.name}:{tag.tag}"
    record_activity(db, "gate", f"Cleared quality gate decision for {label}", actor=user.username)
    return serializers.tag_dict(tag)


@app.get("/api/gate-status")
def gate_status(
    request: Request,
    app_name: str,
    tag: str,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    """Whether an image tag passed or failed its vulnerability review.

    Authenticated with the same API key as /api/import-scan, so CI can gate a
    deploy on it. ``status`` is "pass", "fail", or null when not yet reviewed;
    ``reviewed`` is false until a security engineer/admin has decided.
    """
    _authorize_import(request, db, x_api_key, app_name)

    app = db.query(Application).filter(Application.name == app_name.strip()).first()
    if not app:
        raise HTTPException(status_code=404, detail=f"Application not found: {app_name}")
    image_tag = (
        db.query(ImageTag)
        .filter(ImageTag.application_id == app.id, ImageTag.tag == tag.strip())
        .first()
    )
    if not image_tag:
        raise HTTPException(status_code=404, detail=f"Tag not found: {app_name}:{tag}")

    return {
        "app_name": app.name,
        "tag": image_tag.tag,
        "status": image_tag.gate_status,
        "reviewed": image_tag.gate_status is not None,
        "passed": image_tag.gate_status == "pass",
        "by": image_tag.gate_by,
        "at": serializers.iso(image_tag.gate_at),
        "note": image_tag.gate_note,
        "quality_status": image_tag.quality_gate_status,
        "quality_reviewed": image_tag.quality_gate_status is not None,
        "quality_passed": image_tag.quality_gate_status == "pass",
    }



# ── Read: findings ────────────────────────────────────────────────

def _finding_visible(user: User, finding: Finding) -> bool:
    return _app_visible(user, finding.scan.image_tag.application)


# Stable presentation order for findings. Without this, PostgreSQL may return
# a row that was just UPDATE-d (e.g. status → mitigated) in a different physical
# position, making the finding appear to "jump" in the UI after a status change.
_SEVERITY_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}


def _ordered_findings(findings):
    return sorted(
        findings,
        key=lambda f: (
            _SEVERITY_RANK.get(f.severity, 5),
            f.found_at or datetime.min,
            f.id,
        ),
    )


@app.get("/api/scans/{scan_id}/findings")
def scan_findings(scan_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scan = db.query(Scan).filter(Scan.id == scan_id).first()
    if not scan or not _app_visible(user, scan.image_tag.application):
        raise HTTPException(status_code=404, detail="Scan not found")
    return [serializers.finding_dict(f, serializers.finding_context(scan, scan.image_tag, scan.image_tag.application)) for f in _ordered_findings(scan.findings)]


@app.get("/api/tags/{tag_id}/findings")
def tag_findings(tag_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    out = []
    for s in tag.scans:
        out.extend(serializers.finding_dict(f, serializers.finding_context(s, tag, tag.application)) for f in _ordered_findings(s.findings))
    return out


@app.get("/api/tags/{tag_id}/remediation-export")
def remediation_export(tag_id: str, response: Response, db: Session = Depends(get_db),
                       user: User = Depends(get_current_user)):
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    findings = [serializers.remediation_export_dict(f)
                for scan in tag.scans for f in _ordered_findings(scan.findings)]
    response.headers["Cache-Control"] = "private, no-store"
    return {"application": tag.application.name, "tag": tag.tag,
            "totalFindings": len(findings), "findings": findings}


# At most one technical export per API worker; do not queue unbounded work.

_technical_report_slot = BoundedSemaphore(1)


@app.get("/api/tags/{tag_id}/technical-report")
def technical_report(tag_id: str, app_id: str, db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)):
    import logging
    import re
    import time
    from uuid import uuid4
    from technical_report import render_technical

    request_id = uuid4().hex
    if not _technical_report_slot.acquire(blocking=False):
        raise HTTPException(status_code=503, detail="Technical export busy; retry shortly")
    try:
        started = time.monotonic()
        tag = db.query(ImageTag).filter(
            ImageTag.id == tag_id, ImageTag.application_id == app_id
        ).first()
        if not tag or not _app_visible(user, tag.application):
            raise HTTPException(status_code=404, detail="Tag not found")
        name = tag.application.name
        metadata = serializers.tag_dict(tag)
        findings = [
            serializers.finding_dict(f, serializers.finding_context(s, tag, tag.application))
            for s in tag.scans for f in _ordered_findings(s.findings)
        ]
        # Release the DB connection before CPU-intensive rendering.
        db.close()
        fetched = time.monotonic()
        pdf = render_technical(name, metadata, findings)
        elapsed = time.monotonic()
        logging.getLogger("uvicorn.error").info(
            "Technical PDF %s findings=%d db=%.3fs render=%.3fs bytes=%d",
            request_id, len(findings), fetched - started, elapsed - fetched, len(pdf),
        )
        def safe(value: str) -> str:
            return re.sub(r"[^a-zA-Z0-9._-]", "_", value)[:100]
        filename = f"vulnera-technical-{safe(name)}-{safe(metadata['tag'])}-{datetime.now(WIB):%Y-%m-%d}.pdf"
        return Response(content=pdf, media_type="application/pdf", headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, no-store", "X-Request-ID": request_id,
        })
    except HTTPException:
        raise
    except Exception as exc:
        # Never include evidence or credential values in logs or HTTP errors.
        logging.getLogger("uvicorn.error").error("Technical PDF %s failed: %s", request_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Unable to generate PDF", headers={"X-Request-ID": request_id}) from None
    finally:
        _technical_report_slot.release()


@app.get("/api/tags/{tag_id}/snapshots")
def tag_snapshots(tag_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """History of this tag's finding posture per import (oldest → newest), for
    the Analytics trend. Falls back to a single current-state point when the tag
    predates snapshot recording."""
    tag = db.query(ImageTag).filter(ImageTag.id == tag_id).first()
    if not tag or not _app_visible(user, tag.application):
        raise HTTPException(status_code=404, detail="Tag not found")
    rows = (
        db.query(ScanSnapshot)
        .filter(ScanSnapshot.image_tag_id == tag_id)
        .order_by(ScanSnapshot.imported_at.asc(), ScanSnapshot.id.asc())
        .all()
    )
    if rows:
        return [serializers.snapshot_dict(s) for s in rows]
    # No history yet: synthesize the current state as one point.
    findings = [f for s in tag.scans for f in s.findings]
    resolved = {"mitigated", "false_positive", "accepted"}
    sev = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
    for f in findings:
        if f.severity in sev:
            sev[f.severity] += 1
    latest = max((s.scanned_at for s in tag.scans if s.scanned_at), default=tag.created_at)
    return [{
        "id": tag.id,
        "tag": tag.tag,
        "importedAt": serializers.iso(latest),
        "total": len(findings),
        "open": sum(1 for f in findings if f.status == "open"),
        "mitigated": sum(1 for f in findings if f.status in resolved),
        "findings": sev,
    }]


@app.get("/api/findings")
def list_findings(
    severity: Optional[str] = None,
    status_filter: Optional[str] = None,
    scanner: Optional[str] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    allowed = _accessible_app_names(user, db)
    q = (
        db.query(Finding, Scan.id, ImageTag.id, ImageTag.tag, ImageTag.digest, Application.id, Application.name, Application.team, Application.type, Scan.scanned_at)
        .join(Scan, Finding.scan_id == Scan.id)
        .join(ImageTag, Scan.image_tag_id == ImageTag.id)
        .join(Application, ImageTag.application_id == Application.id)
    )
    if allowed is not None:
        if not allowed:
            return []
        q = q.filter(Application.name.in_(allowed))
    if severity:
        q = q.filter(Finding.severity == severity)
    if status_filter:
        q = q.filter(Finding.status == status_filter)
    if scanner:
        q = q.filter(Finding.scanner == scanner)
    q = q.order_by(Finding.found_at.desc())
    return [serializers.finding_dict(f, {
        "scanId": scan_id, "tagId": tag_id, "tag": tag, "digest": digest,
        "applicationId": app_id, "applicationName": name, "team": team or "",
        "applicationType": app_type, "scannedAt": serializers.iso(scanned_at),
    }) for f, scan_id, tag_id, tag, digest, app_id, name, team, app_type, scanned_at in q.all()]


@app.get("/api/findings/{finding_id}")
def get_finding(finding_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    finding = db.query(Finding).filter(Finding.id == finding_id).first()
    if not finding or not _finding_visible(user, finding):
        raise HTTPException(status_code=404, detail="Finding not found")
    scan = finding.scan
    tag = scan.image_tag
    return serializers.finding_dict(finding, serializers.finding_context(scan, tag, tag.application))


@app.patch("/api/findings/{finding_id}")
def update_finding_status(
    finding_id: str,
    status: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not permissions.has_permission(db, user, "manage_findings"):
        raise HTTPException(status_code=403, detail="You cannot change finding status")
    if status not in _VALID_STATUS:
        raise HTTPException(status_code=400, detail="Invalid status")
    finding = db.query(Finding).filter(Finding.id == finding_id).first()
    if not finding or not _finding_visible(user, finding):
        raise HTTPException(status_code=404, detail="Finding not found")
    if finding.status == status:
        return {"ok": True}
    old_status = finding.status
    finding.status = status
    finding.status_by = user.username
    finding.status_at = datetime.utcnow()
    db.commit()
    record_activity(db, "finding", f"Finding {finding.id}: {old_status} -> {status}", user.username)
    return {"ok": True}


# ── Import ────────────────────────────────────────────────────────

@app.get("/api/scanners")
def list_scanners(user: User = Depends(get_current_user)):
    return {"scan_types": parsers.available_scan_types()}


def _authorize_import(request: Request, db: Session, x_api_key: Optional[str], app_name: str) -> str:
    """Allow either a session user with import rights or a valid API key.
    Returns a short identity string for auditing."""
    if x_api_key:
        key = api_keys.verify(db, x_api_key)
        if not key:
            raise HTTPException(status_code=401, detail="Invalid API key")
        return f"apikey:{key.prefix}"
    # Fall back to session auth.
    user = get_current_user(request, db)
    if not permissions.has_permission(db, user, "import_scans"):
        raise HTTPException(status_code=403, detail="You cannot import scans")
    if not project_access.name_allowed(user, app_name.strip()):
        raise HTTPException(status_code=403, detail="Application outside granted scope")
    return f"user:{user.username}"


@app.post("/api/import-scan")
def import_scan(
    request: Request,
    file: UploadFile = File(...),
    app_name: str = Form(...),
    tag: str = Form(...),
    digest: Optional[str] = Form(None),
    scan_type: Optional[str] = Form(None),
    scanner: Optional[str] = Form(None),
    app_type: str = Form("service"),
    team: str = Form(""),
    build_id: Optional[str] = Form(None),
    background: BackgroundTasks = None,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    # Sync endpoint: Starlette runs it in a worker threadpool, so the CPU-bound
    # parse + DB writes below never block the event loop. This keeps concurrent
    # imports (continuous CI) and other requests responsive.
    if app_name.strip().startswith(project_access.PROJECT_PREFIX):
        raise HTTPException(status_code=400, detail="Reserved application name prefix")
    identity = _authorize_import(request, db, x_api_key, app_name)

    max_report_bytes = 128 * 1024 * 1024
    content = file.file.read(max_report_bytes + 1)
    if len(content) > max_report_bytes:
        raise HTTPException(status_code=413, detail="Scan report exceeds 128 MiB")
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        result = parsers.parse(content, scan_type)
    except KeyError:
        raise HTTPException(status_code=400, detail=f"Unknown scan_type: {scan_type}")
    except Exception as exc:
        logging.getLogger(__name__).warning("Scan parser rejected report: %s", type(exc).__name__)
        raise HTTPException(status_code=422, detail="Invalid scan report") from None

    if result.verified_source_scan and not identity.startswith("apikey:"):
        raise HTTPException(status_code=403, detail="Verified source scans require a CI API key")
    try:
        scan = ingest.persist_scan(
            db, result,
            app_name=app_name.strip(),
            tag=tag.strip(),
            digest=(digest or None),
            scanner_override=(scanner or None),
            scan_type_override=None,
            app_type=app_type,
            team=team,
            build_id=(build_id.strip() if build_id and build_id.strip() else None),
        )
    except ValueError:
        db.rollback()
        raise HTTPException(status_code=422, detail="Invalid or stale scan scope") from None
    via = "via API" if identity.startswith("apikey:") else "via UI"
    record_activity(
        db, "import",
        f"Imported {scan.scanner} ({scan.scan_type}) into {app_name.strip()}:{tag.strip()} "
        f"— {len(result.findings)} findings ({via})",
        actor=identity,
    )

    # Notification email (best-effort, in the background).
    st = settings_store.get_settings(db)
    crit = sum(1 for f in result.findings if f.severity == "critical" and f.category != QUALITY)
    high = sum(1 for f in result.findings if f.severity == "high" and f.category != QUALITY)
    notify = (st.get("notify_new_critical") and crit) or (st.get("notify_new_high") and high)
    if notify and background is not None:
        subject = f"[Vulnera] {app_name.strip()}:{tag.strip()} — {crit} critical, {high} high ({scan.scanner})"
        bodylines = [
            f"Scan imported: {scan.scanner} ({scan.scan_type})",
            f"Application: {app_name.strip()}",
            f"Image tag: {tag.strip()}",
            f"Findings: {len(result.findings)} total — {crit} critical, {high} high",
            f"Imported {via} by {identity}.",
        ]
        background.add_task(mailer.send_email, st, subject, "\n".join(bodylines))

    return {
        "ok": True,
        "imported_by": identity,
        "scan_id": scan.id,
        "scanner": scan.scanner,
        "scan_type": scan.scan_type,
        "findings": len(result.findings),
    }


@app.get("/api/scan-summary")
def scan_summary(
    request: Request,
    app_name: str,
    tag: str,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    """Current finding posture for one app+tag, for CI post-scan summaries.

    Authenticated with the same API key as /api/import-scan, so a pipeline
    can report the dashboard's real numbers after all its scans land. Returns
    per-severity counts for open (active) findings and for the whole tag, plus
    totals — computed with one grouped aggregate.
    """
    from sqlalchemy import func

    _authorize_import(request, db, x_api_key, app_name)

    app = db.query(Application).filter(Application.name == app_name.strip()).first()
    if not app:
        raise HTTPException(status_code=404, detail=f"Application not found: {app_name}")
    image_tag = (
        db.query(ImageTag)
        .filter(ImageTag.application_id == app.id, ImageTag.tag == tag.strip())
        .first()
    )
    if not image_tag:
        raise HTTPException(status_code=404, detail=f"Tag not found: {app_name}:{tag}")

    scan_ids = [
        s.id for s in db.query(Scan.id).filter(Scan.image_tag_id == image_tag.id).all()
    ]

    def _empty():
        return {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}

    open_sev, total_sev = _empty(), _empty()
    security_open_sev, quality_open_sev = _empty(), _empty()
    total = open_count = mitigated = 0
    _triaged = {"mitigated", "false_positive", "accepted"}
    if scan_ids:
        agg = (
            db.query(Finding.severity, Finding.status, Finding.category, func.count().label("n"))
            .filter(Finding.scan_id.in_(scan_ids))
            .group_by(Finding.severity, Finding.status, Finding.category)
            .all()
        )
        for severity, status, category, n in agg:
            total += n
            if severity in total_sev:
                total_sev[severity] += n
            if status == "open":
                open_count += n
                if severity in open_sev:
                    open_sev[severity] += n
                    (quality_open_sev if category == QUALITY else security_open_sev)[severity] += n
            elif status in _triaged:
                mitigated += n

    return {
        "app_name": app.name,
        "tag": image_tag.tag,
        "total": total,
        "open": open_count,
        "mitigated": mitigated,
        # Active (open) findings by severity — the number CI summaries care about.
        "severity": open_sev,
        # All findings by severity regardless of triage status.
        "severity_total": total_sev,
        "security_severity": security_open_sev,
        "quality_severity": quality_open_sev,
    }


# ── API keys (admin) ──────────────────────────────────────────────

@app.get("/api/apikeys")
def list_api_keys(db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    rows = db.query(ApiKey).order_by(ApiKey.created_at.desc()).all()
    return [
        {
            "id": k.id,
            "name": k.name,
            "prefix": k.prefix,
            "created_at": serializers.iso(k.created_at),
            "last_used": serializers.iso(k.last_used),
            "is_active": k.active,
        }
        for k in rows
    ]


class ApiKeyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)


@app.post("/api/apikeys")
def create_api_key(body: ApiKeyCreate, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_settings"))):
    row, plaintext = api_keys.generate(db, body.name, created_by=user.username)
    # The plaintext key is returned exactly once.
    return {"id": row.id, "name": row.name, "prefix": row.prefix, "key": plaintext}


@app.delete("/api/apikeys/{key_id}")
def revoke_api_key(key_id: str, db: Session = Depends(get_db), _: User = Depends(require_permission("manage_settings"))):
    row = db.query(ApiKey).filter(ApiKey.id == key_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="API key not found")
    # A revoked key is unusable, so remove it entirely rather than keeping a
    # disabled row around cluttering the list.
    db.delete(row)
    db.commit()
    return {"ok": True}
