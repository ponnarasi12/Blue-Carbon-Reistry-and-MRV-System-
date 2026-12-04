"""Authentication, role-based access control, and audit log endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, User, UserRole
from app.schemas import (
    AuditLogResponse,
    AuthTokenResponse,
    RoleDefinition,
    UserAdminUpdateRequest,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)

router = APIRouter(prefix="/api", tags=["Authentication & RBAC"])

ROLE_DEFINITIONS: list[RoleDefinition] = [
    RoleDefinition(
        role=UserRole.ADMIN.value,
        label="Admin",
        description="System administrator managing users, roles, and registry oversight.",
        permissions=[
            "Manage user roles and active status",
            "Inspect audit logs and full dashboard metrics",
            "Oversee projects, verifications, and registry state",
        ],
    ),
    RoleDefinition(
        role=UserRole.PROJECT_OWNER.value,
        label="Project Owner",
        description="Coastal organization registering and managing blue carbon sites.",
        permissions=[
            "Register Mangrove, Seagrass, and Salt Marsh projects",
            "Track project verification status and issued credits",
            "Transfer owned carbon credits",
        ],
    ),
    RoleDefinition(
        role=UserRole.FIELD_SURVEYOR.value,
        label="Field Surveyor",
        description="Field scientist submitting MRV measurements and evidence files.",
        permissions=[
            "Submit carbon monitoring records and environmental metrics",
            "Upload supporting evidence files for SHA-256 hashing",
            "Review submission status and verifier feedback",
        ],
    ),
    RoleDefinition(
        role=UserRole.VERIFIER.value,
        label="Verifier",
        description="Independent auditor reviewing MRV records before credit issuance.",
        permissions=[
            "Inspect pending MRV records and evidence hashes",
            "Approve or reject records with verification remarks",
            "Maintain verification audit history",
        ],
    ),
    RoleDefinition(
        role=UserRole.REGULATOR.value,
        label="Regulator",
        description="Environmental authority auditing compliance, registry hashes, and logs.",
        permissions=[
            "Read-only access to projects, verifications, and credits",
            "Inspect system-wide audit logs and blockchain tx references",
        ],
    ),
    RoleDefinition(
        role=UserRole.CREDIT_BUYER.value,
        label="Credit Buyer",
        description="Organization acquiring and retiring verified blue carbon credits.",
        permissions=[
            "Browse verified project credit holdings",
            "Receive credit transfers and retire credits permanently",
        ],
    ),
]


def record_audit_event(
    db: Session,
    *,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_id: str | int | None,
    details: str,
) -> None:
    """Persist an audit log row in the current database transaction."""
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            actor_role=actor.role if actor else None,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id is not None else None,
            details=details,
        )
    )


@router.get("/auth/roles", response_model=list[RoleDefinition])
def list_roles():
    """Return all supported RBAC roles and their permissions."""
    return ROLE_DEFINITIONS


@router.get("/auth/bootstrap-status")
def get_bootstrap_status(db: Session = Depends(get_db)):
    """Indicate whether an initial Admin account has already been registered."""
    admin_count = db.scalar(
        select(func.count(User.id)).where(User.role == UserRole.ADMIN.value)
    ) or 0
    total_users = db.scalar(select(func.count(User.id))) or 0
    return {
        "has_admin": admin_count > 0,
        "total_users": total_users,
    }


@router.post(
    "/auth/register",
    response_model=AuthTokenResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_user(payload: UserRegisterRequest, db: Session = Depends(get_db)):
    """Register a new user with bcrypt password hashing and role validation."""
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    if payload.role == UserRole.ADMIN:
        existing_admin_count = db.scalar(
            select(func.count(User.id)).where(User.role == UserRole.ADMIN.value)
        ) or 0
        if existing_admin_count > 0:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "An Admin account already exists. Additional Admin accounts "
                    "must be assigned by an existing Administrator."
                ),
            )

    user = User(
        full_name=payload.full_name,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role=payload.role.value,
        organization=payload.organization,
        is_active=True,
    )
    db.add(user)
    db.flush()

    record_audit_event(
        db,
        actor=user,
        action="USER_REGISTERED",
        entity_type="USER",
        entity_id=user.id,
        details=f"Registered account '{user.email}' with role '{user.role}'.",
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthTokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.post("/auth/login", response_model=AuthTokenResponse)
def login_user(payload: UserLoginRequest, db: Session = Depends(get_db)):
    """Authenticate an existing user and issue a signed JWT access token."""
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))

    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is deactivated. Contact an administrator.",
        )

    record_audit_event(
        db,
        actor=user,
        action="USER_LOGIN",
        entity_type="USER",
        entity_id=user.id,
        details=f"User '{user.email}' signed in as '{user.role}'.",
    )
    db.commit()

    token = create_access_token(user)
    return AuthTokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.get("/auth/me", response_model=UserResponse)
def read_current_user(current_user: User = Depends(get_current_user)):
    """Return the currently authenticated user's profile."""
    return current_user


@router.get("/auth/users", response_model=list[UserResponse])
def list_users(
    _caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.REGULATOR)),
    db: Session = Depends(get_db),
):
    """List registered users (restricted to Admin and Regulator roles)."""
    users = db.scalars(select(User).order_by(User.created_at.desc(), User.id.desc())).all()
    return list(users)


@router.patch("/auth/users/{user_id}", response_model=UserResponse)
def update_user_role_or_status(
    user_id: int,
    payload: UserAdminUpdateRequest,
    admin_user: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Update a user's role or active status (Admin only)."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found.",
        )

    if payload.role is None and payload.is_active is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one field ('role' or 'is_active') to update.",
        )

    if target.id == admin_user.id:
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot deactivate your own active Admin account.",
            )
        if payload.role is not None and payload.role != UserRole.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot demote your own active Admin account.",
            )

    changes: list[str] = []
    if payload.role is not None and payload.role.value != target.role:
        changes.append(f"role: {target.role} -> {payload.role.value}")
        target.role = payload.role.value
    if payload.is_active is not None and payload.is_active != target.is_active:
        changes.append(f"is_active: {target.is_active} -> {payload.is_active}")
        target.is_active = payload.is_active

    if changes:
        record_audit_event(
            db,
            actor=admin_user,
            action="USER_UPDATED",
            entity_type="USER",
            entity_id=target.id,
            details=f"Updated user '{target.email}' ({', '.join(changes)}).",
        )
        db.commit()
        db.refresh(target)

    return target


@router.get("/audit-logs", response_model=list[AuditLogResponse])
def list_audit_logs(
    limit: int = Query(default=30, ge=1, le=200),
    _caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.REGULATOR)),
    db: Session = Depends(get_db),
):
    """Return recent audit log entries (Admin and Regulator only)."""
    logs = db.scalars(
        select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
    ).all()
    return list(logs)
