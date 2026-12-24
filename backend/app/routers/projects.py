"""Blue Carbon Project Registration and management API endpoints."""

from datetime import datetime, timezone
import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import (
    Credit,
    EcosystemType,
    MRVRecord,
    Project,
    ProjectStatus,
    User,
    UserRole,
)
from app.routers.auth import record_audit_event
from app.schemas import (
    ProjectCreateRequest,
    ProjectOwnerOption,
    ProjectResponse,
    ProjectUpdateRequest,
)
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/projects", tags=["Blue Carbon Projects"])


def compute_project_record_hash(project: Project) -> str:
    """Compute a deterministic SHA-256 hash of core project registration fields."""
    canonical = {
        "project_code": project.project_code,
        "name": project.name,
        "description": project.description or "",
        "ecosystem_type": project.ecosystem_type,
        "location": project.location,
        "area_hectares": round(float(project.area_hectares), 4),
        "owner_id": project.owner_id,
        "registration_date": project.registration_date.isoformat(),
        "status": project.status,
    }
    digest = hashlib.sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return f"0x{digest}"


def generate_project_code(db: Session) -> str:
    """Generate a unique human-readable project code such as BC-2026-0001."""
    year = datetime.now(timezone.utc).year
    max_id = db.scalar(select(func.max(Project.id))) or 0
    seq = max_id + 1
    while True:
        candidate = f"BC-{year}-{seq:04d}"
        exists = db.scalar(select(Project.id).where(Project.project_code == candidate))
        if exists is None:
            return candidate
        seq += 1


def serialize_project(project: Project) -> ProjectResponse:
    """Convert a Project ORM instance with loaded owner into ProjectResponse."""
    owner = project.owner
    return ProjectResponse(
        id=project.id,
        project_code=project.project_code,
        name=project.name,
        description=project.description or "",
        ecosystem_type=project.ecosystem_type,
        location=project.location,
        latitude=project.latitude,
        longitude=project.longitude,
        area_hectares=project.area_hectares,
        owner_id=project.owner_id,
        owner_name=owner.full_name if owner else f"User #{project.owner_id}",
        owner_organization=owner.organization if owner else None,
        registration_date=project.registration_date,
        status=project.status,
        record_hash=project.record_hash,
        blockchain_tx_hash=project.blockchain_tx_hash,
        created_at=project.created_at,
    )


def resolve_project_owner(
    db: Session,
    *,
    caller: User,
    requested_owner_id: int | None,
) -> User:
    """Validate and resolve the Project Owner user record for project creation/update."""
    if caller.role != UserRole.ADMIN.value:
        if requested_owner_id is not None and requested_owner_id != caller.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Project Owners can only register or assign projects under their own account.",
            )
        return caller

    target_id = requested_owner_id or caller.id
    owner = db.get(User, target_id)
    if owner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Selected Project Owner (user #{target_id}) was not found.",
        )
    if not owner.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected Project Owner account is deactivated.",
        )
    if owner.role not in {UserRole.PROJECT_OWNER.value, UserRole.ADMIN.value}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected owner must have the 'project_owner' or 'admin' role.",
        )
    return owner


@router.get("/owners", response_model=list[ProjectOwnerOption])
def list_eligible_project_owners(
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Return eligible Project Owner accounts for the project registration form."""
    if caller.role == UserRole.PROJECT_OWNER.value:
        return [ProjectOwnerOption.model_validate(caller)]

    owners = db.scalars(
        select(User)
        .where(
            User.is_active.is_(True),
            User.role.in_([UserRole.PROJECT_OWNER.value, UserRole.ADMIN.value]),
        )
        .order_by(User.full_name.asc(), User.id.asc())
    ).all()
    return [ProjectOwnerOption.model_validate(u) for u in owners]


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def register_project(
    payload: ProjectCreateRequest,
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Register a new Blue Carbon project in SQLite."""
    owner = resolve_project_owner(db, caller=caller, requested_owner_id=payload.owner_id)

    duplicate = db.scalar(
        select(Project).where(
            func.lower(Project.name) == payload.name.lower(),
            func.lower(Project.location) == payload.location.lower(),
        )
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A project with this name and location is already registered.",
        )

    project = Project(
        project_code=generate_project_code(db),
        name=payload.name,
        description=payload.description,
        ecosystem_type=payload.ecosystem_type.value,
        location=payload.location,
        latitude=payload.latitude,
        longitude=payload.longitude,
        area_hectares=payload.area_hectares,
        owner_id=owner.id,
        registration_date=payload.registration_date,
        status=payload.status.value,
    )
    project.record_hash = compute_project_record_hash(project)

    db.add(project)
    db.flush()

    record_audit_event(
        db,
        actor=caller,
        action="PROJECT_REGISTERED",
        entity_type="PROJECT",
        entity_id=project.id,
        details=(
            f"Registered {project.ecosystem_type} project '{project.name}' "
            f"({project.project_code}, {project.area_hectares} ha) for owner '{owner.email}'."
        ),
    )
    db.commit()

    created = db.scalar(
        select(Project)
        .options(selectinload(Project.owner))
        .where(Project.id == project.id)
    )
    return serialize_project(created)


@router.get("", response_model=list[ProjectResponse])
def list_projects(
    search: str | None = Query(default=None, max_length=120),
    ecosystem_type: EcosystemType | None = Query(default=None),
    status_filter: ProjectStatus | None = Query(default=None, alias="status"),
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List registered Blue Carbon projects with optional search and filters."""
    stmt = (
        select(Project)
        .join(User, Project.owner_id == User.id)
        .options(selectinload(Project.owner))
    )

    if ecosystem_type is not None:
        stmt = stmt.where(Project.ecosystem_type == ecosystem_type.value)
    if status_filter is not None:
        stmt = stmt.where(Project.status == status_filter.value)
    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Project.project_code.ilike(term),
                Project.name.ilike(term),
                Project.description.ilike(term),
                Project.location.ilike(term),
                Project.ecosystem_type.ilike(term),
                User.full_name.ilike(term),
                User.organization.ilike(term),
            )
        )

    stmt = stmt.order_by(Project.created_at.desc(), Project.id.desc())
    projects = db.scalars(stmt).all()
    return [serialize_project(p) for p in projects]


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve a single Blue Carbon project by ID."""
    project = db.scalar(
        select(Project)
        .options(selectinload(Project.owner))
        .where(Project.id == project_id)
    )
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )
    return serialize_project(project)


@router.put("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: int,
    payload: ProjectUpdateRequest,
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Update an existing Blue Carbon project (Admin or owning Project Owner)."""
    project = db.scalar(
        select(Project)
        .options(selectinload(Project.owner))
        .where(Project.id == project_id)
    )
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and project.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit Blue Carbon projects owned by your account.",
        )

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one project field to update.",
        )

    if "owner_id" in updates:
        owner = resolve_project_owner(
            db, caller=caller, requested_owner_id=updates["owner_id"]
        )
        project.owner_id = owner.id

    next_name = updates.get("name", project.name)
    next_location = updates.get("location", project.location)
    if "name" in updates or "location" in updates:
        duplicate = db.scalar(
            select(Project).where(
                Project.id != project.id,
                func.lower(Project.name) == next_name.lower(),
                func.lower(Project.location) == next_location.lower(),
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another project with this name and location already exists.",
            )

    if "name" in updates:
        project.name = updates["name"]
    if "description" in updates:
        project.description = updates["description"]
    if "ecosystem_type" in updates and updates["ecosystem_type"] is not None:
        project.ecosystem_type = updates["ecosystem_type"].value
    if "location" in updates:
        project.location = updates["location"]
    if "area_hectares" in updates:
        project.area_hectares = updates["area_hectares"]
    if "registration_date" in updates:
        project.registration_date = updates["registration_date"]
    if "status" in updates and updates["status"] is not None:
        project.status = updates["status"].value
    if "latitude" in updates:
        project.latitude = updates["latitude"]
    if "longitude" in updates:
        project.longitude = updates["longitude"]

    project.record_hash = compute_project_record_hash(project)

    record_audit_event(
        db,
        actor=caller,
        action="PROJECT_UPDATED",
        entity_type="PROJECT",
        entity_id=project.id,
        details=f"Updated project '{project.name}' ({project.project_code}) status='{project.status}'.",
    )
    db.commit()

    refreshed = db.scalar(
        select(Project)
        .options(selectinload(Project.owner))
        .where(Project.id == project.id)
    )
    return serialize_project(refreshed)


@router.delete("/{project_id}")
def delete_project(
    project_id: int,
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Delete a Blue Carbon project if it has no linked MRV records or credits."""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and project.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete Blue Carbon projects owned by your account.",
        )

    mrv_count = db.scalar(
        select(func.count(MRVRecord.id)).where(MRVRecord.project_id == project.id)
    ) or 0
    credit_count = db.scalar(
        select(func.count(Credit.id)).where(Credit.project_id == project.id)
    ) or 0
    if mrv_count > 0 or credit_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a project that already has MRV monitoring records or carbon credits.",
        )

    project_code = project.project_code
    project_name = project.name
    db.delete(project)

    record_audit_event(
        db,
        actor=caller,
        action="PROJECT_DELETED",
        entity_type="PROJECT",
        entity_id=project_id,
        details=f"Deleted project '{project_name}' ({project_code}).",
    )
    db.commit()

    return {
        "message": f"Project '{project_name}' ({project_code}) deleted successfully.",
        "deleted_id": project_id,
    }
