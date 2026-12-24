"""MRV Monitoring submission, off-chain evidence storage, and SHA-256 hashing endpoints."""

from datetime import date, datetime, timezone
import hashlib
import json
import os
import pathlib
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.database import get_db
from app.models import Credit, MRVRecord, MRVStatus, Project, User, UserRole, Verification
from app.routers.auth import record_audit_event
from app.schemas import MRVIntegrityCheckResponse, MRVRecordResponse, MRVRecordUpdateRequest
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/mrv", tags=["MRV Monitoring"])

ALLOWED_EVIDENCE_EXTENSIONS = {
    ".pdf",
    ".csv",
    ".txt",
    ".json",
    ".png",
    ".jpg",
    ".jpeg",
    ".xlsx",
    ".docx",
}

BACKEND_ROOT = pathlib.Path(__file__).resolve().parents[2]


def get_mrv_upload_dir() -> pathlib.Path:
    """Resolve and create the off-chain MRV evidence upload directory."""
    settings = get_settings()
    configured = os.environ.get("UPLOAD_DIR") or settings.upload_dir
    base_path = pathlib.Path(configured)
    if not base_path.is_absolute():
        base_path = BACKEND_ROOT / base_path
    mrv_dir = base_path / "mrv"
    mrv_dir.mkdir(parents=True, exist_ok=True)
    return mrv_dir


def sanitize_filename(raw_name: str | None) -> str:
    """Strip directory traversal and unsafe characters from an uploaded filename."""
    basename = pathlib.Path(raw_name or "evidence.bin").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", basename).strip("._")
    return cleaned or "evidence.bin"


def compute_mrv_record_hash(record: MRVRecord) -> str:
    """Compute a deterministic SHA-256 hash of canonical MRV measurements + evidence hash."""
    canonical = {
        "project_id": record.project_id,
        "submitted_by": record.submitted_by,
        "measurement_date": record.measurement_date.isoformat(),
        "biomass_tonnes": round(float(record.biomass_tonnes), 4),
        "soil_carbon_tonnes": round(float(record.soil_carbon_tonnes), 4),
        "estimated_co2e_tonnes": round(float(record.estimated_co2e_tonnes), 4),
        "water_salinity_ppt": (
            round(float(record.water_salinity_ppt), 4)
            if record.water_salinity_ppt is not None
            else None
        ),
        "evidence_sha256": record.evidence_sha256,
    }
    digest = hashlib.sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return f"0x{digest}"


def resolve_stored_evidence_path(stored_path: str | None) -> pathlib.Path | None:
    """Resolve stored relative or absolute evidence path safely inside upload storage."""
    if not stored_path:
        return None
    candidate = pathlib.Path(stored_path)
    if candidate.is_absolute():
        return candidate
    return BACKEND_ROOT / candidate


def serialize_mrv_record(record: MRVRecord) -> MRVRecordResponse:
    """Convert an MRVRecord ORM object with loaded relations into MRVRecordResponse."""
    project = record.project
    submitter = record.submitter
    return MRVRecordResponse(
        id=record.id,
        project_id=record.project_id,
        project_code=project.project_code if project else f"PRJ-{record.project_id}",
        project_name=project.name if project else f"Project #{record.project_id}",
        ecosystem_type=project.ecosystem_type if project else "Unknown",
        submitted_by=record.submitted_by,
        submitter_name=submitter.full_name if submitter else f"User #{record.submitted_by}",
        measurement_date=record.measurement_date,
        biomass_tonnes=record.biomass_tonnes,
        soil_carbon_tonnes=record.soil_carbon_tonnes,
        estimated_co2e_tonnes=record.estimated_co2e_tonnes,
        water_salinity_ppt=record.water_salinity_ppt,
        notes=record.notes,
        evidence_filename=record.evidence_filename,
        evidence_size_bytes=record.evidence_size_bytes,
        evidence_sha256=record.evidence_sha256,
        record_hash=record.record_hash,
        record_status=record.record_status,
        blockchain_tx_hash=record.blockchain_tx_hash,
        created_at=record.created_at,
    )


@router.post("", response_model=MRVRecordResponse, status_code=status.HTTP_201_CREATED)
async def submit_mrv_record(
    project_id: int = Form(..., ge=1),
    measurement_date: date = Form(...),
    biomass_tonnes: float = Form(..., ge=0, le=10_000_000),
    soil_carbon_tonnes: float = Form(..., ge=0, le=10_000_000),
    estimated_co2e_tonnes: float = Form(..., gt=0, le=50_000_000),
    water_salinity_ppt: float | None = Form(default=None, ge=0, le=100),
    notes: str | None = Form(default=None, max_length=2000),
    evidence_file: UploadFile = File(...),
    caller: User = Depends(
        require_roles(UserRole.FIELD_SURVEYOR, UserRole.PROJECT_OWNER, UserRole.ADMIN)
    ),
    db: Session = Depends(get_db),
):
    """Submit a new MRV monitoring record with an off-chain evidence file and SHA-256 hash."""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )

    safe_name = sanitize_filename(evidence_file.filename)
    ext = pathlib.Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EVIDENCE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported evidence file type '{ext or 'none'}'. "
                f"Allowed types: {', '.join(sorted(ALLOWED_EVIDENCE_EXTENSIONS))}."
            ),
        )

    settings = get_settings()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    file_bytes = await evidence_file.read(max_bytes + 1)
    if len(file_bytes) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded evidence file cannot be empty.",
        )
    if len(file_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Evidence file exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
        )

    evidence_sha256 = f"0x{hashlib.sha256(file_bytes).hexdigest()}"
    upload_dir = get_mrv_upload_dir()
    disk_name = f"{uuid.uuid4().hex}_{safe_name}"
    disk_path = upload_dir / disk_name
    disk_path.write_bytes(file_bytes)

    try:
        stored_rel_path = disk_path.relative_to(BACKEND_ROOT).as_posix()
    except ValueError:
        stored_rel_path = str(disk_path)

    cleaned_notes = notes.strip() if notes else None
    record = MRVRecord(
        project_id=project.id,
        submitted_by=caller.id,
        measurement_date=measurement_date,
        biomass_tonnes=biomass_tonnes,
        soil_carbon_tonnes=soil_carbon_tonnes,
        estimated_co2e_tonnes=estimated_co2e_tonnes,
        water_salinity_ppt=water_salinity_ppt,
        notes=cleaned_notes or None,
        evidence_filename=safe_name,
        evidence_path=stored_rel_path,
        evidence_size_bytes=len(file_bytes),
        evidence_sha256=evidence_sha256,
        record_status=MRVStatus.PENDING_VERIFICATION.value,
    )
    record.record_hash = compute_mrv_record_hash(record)

    try:
        db.add(record)
        db.flush()
        record_audit_event(
            db,
            actor=caller,
            action="MRV_SUBMITTED",
            entity_type="MRV_RECORD",
            entity_id=record.id,
            details=(
                f"Submitted MRV record #{record.id} for project {project.project_code} "
                f"({estimated_co2e_tonnes} tCO2e, file '{safe_name}', sha256 {evidence_sha256[:18]}...)."
            ),
        )
        db.commit()
    except Exception:
        db.rollback()
        if disk_path.exists():
            disk_path.unlink(missing_ok=True)
        raise

    created = db.scalar(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
        .where(MRVRecord.id == record.id)
    )
    return serialize_mrv_record(created)


@router.get("", response_model=list[MRVRecordResponse])
def list_mrv_records(
    project_id: int | None = Query(default=None, ge=1),
    record_status: MRVStatus | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None, max_length=120),
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List MRV monitoring history with optional project, status, and search filters."""
    stmt = (
        select(MRVRecord)
        .join(Project, MRVRecord.project_id == Project.id)
        .join(User, MRVRecord.submitted_by == User.id)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
    )

    if project_id is not None:
        stmt = stmt.where(MRVRecord.project_id == project_id)
    if record_status is not None:
        stmt = stmt.where(MRVRecord.record_status == record_status.value)
    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Project.project_code.ilike(term),
                Project.name.ilike(term),
                User.full_name.ilike(term),
                MRVRecord.evidence_filename.ilike(term),
                MRVRecord.evidence_sha256.ilike(term),
                MRVRecord.notes.ilike(term),
            )
        )

    stmt = stmt.order_by(MRVRecord.measurement_date.desc(), MRVRecord.id.desc())
    records = db.scalars(stmt).all()
    return [serialize_mrv_record(rec) for rec in records]


@router.get("/{record_id}", response_model=MRVRecordResponse)
def get_mrv_record(
    record_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve a single MRV monitoring record by ID."""
    record = db.scalar(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
        .where(MRVRecord.id == record_id)
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{record_id} was not found.",
        )
    return serialize_mrv_record(record)


@router.get("/{record_id}/verify-file", response_model=MRVIntegrityCheckResponse)
def verify_evidence_file_integrity(
    record_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Recompute SHA-256 on the off-chain evidence file to confirm it was not altered."""
    record = db.get(MRVRecord, record_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{record_id} was not found.",
        )

    file_path = resolve_stored_evidence_path(record.evidence_path)
    if file_path is None or not file_path.exists():
        return MRVIntegrityCheckResponse(
            mrv_record_id=record.id,
            evidence_filename=record.evidence_filename or "unknown",
            stored_sha256=record.evidence_sha256,
            computed_sha256="",
            integrity_valid=False,
            file_exists=False,
            checked_at=datetime.now(timezone.utc),
        )

    computed_sha256 = f"0x{hashlib.sha256(file_path.read_bytes()).hexdigest()}"
    return MRVIntegrityCheckResponse(
        mrv_record_id=record.id,
        evidence_filename=record.evidence_filename or file_path.name,
        stored_sha256=record.evidence_sha256,
        computed_sha256=computed_sha256,
        integrity_valid=(computed_sha256 == record.evidence_sha256),
        file_exists=True,
        checked_at=datetime.now(timezone.utc),
    )


@router.get("/{record_id}/evidence")
def download_evidence_file(
    record_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Download the off-chain supporting evidence file for an MRV record."""
    record = db.get(MRVRecord, record_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{record_id} was not found.",
        )

    file_path = resolve_stored_evidence_path(record.evidence_path)
    if file_path is None or not file_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Evidence file is missing from off-chain storage.",
        )

    return FileResponse(
        path=file_path,
        filename=record.evidence_filename or file_path.name,
        media_type="application/octet-stream",
    )


@router.put("/{record_id}", response_model=MRVRecordResponse)
def update_mrv_record(
    record_id: int,
    payload: MRVRecordUpdateRequest,
    caller: User = Depends(
        require_roles(UserRole.FIELD_SURVEYOR, UserRole.PROJECT_OWNER, UserRole.ADMIN)
    ),
    db: Session = Depends(get_db),
):
    """Update measurements on a pending MRV record (submitter or Admin only)."""
    record = db.scalar(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
        .where(MRVRecord.id == record_id)
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{record_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and record.submitted_by != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit MRV records submitted by your account.",
        )

    if record.record_status != MRVStatus.PENDING_VERIFICATION.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot edit MRV record because its status is '{record.record_status}'.",
        )

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one MRV field to update.",
        )

    for field, val in updates.items():
        setattr(record, field, val)

    record.record_hash = compute_mrv_record_hash(record)
    record_audit_event(
        db,
        actor=caller,
        action="MRV_UPDATED",
        entity_type="MRV_RECORD",
        entity_id=record.id,
        details=f"Updated pending MRV record #{record.id} ({record.estimated_co2e_tonnes} tCO2e).",
    )
    db.commit()
    db.refresh(record)
    return serialize_mrv_record(record)


@router.delete("/{record_id}")
def delete_mrv_record(
    record_id: int,
    caller: User = Depends(
        require_roles(UserRole.FIELD_SURVEYOR, UserRole.PROJECT_OWNER, UserRole.ADMIN)
    ),
    db: Session = Depends(get_db),
):
    """Delete a pending MRV record and its off-chain evidence file."""
    record = db.get(MRVRecord, record_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{record_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and record.submitted_by != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete MRV records submitted by your account.",
        )

    if record.record_status != MRVStatus.PENDING_VERIFICATION.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot delete MRV record because its status is '{record.record_status}'.",
        )

    ver_count = db.scalar(
        select(func.count(Verification.id)).where(Verification.mrv_record_id == record.id)
    ) or 0
    credit_count = db.scalar(
        select(func.count(Credit.id)).where(Credit.mrv_record_id == record.id)
    ) or 0
    if ver_count > 0 or credit_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete an MRV record linked to verifications or carbon credits.",
        )

    file_path = resolve_stored_evidence_path(record.evidence_path)
    db.delete(record)
    record_audit_event(
        db,
        actor=caller,
        action="MRV_DELETED",
        entity_type="MRV_RECORD",
        entity_id=record_id,
        details=f"Deleted pending MRV record #{record_id}.",
    )
    db.commit()

    if file_path is not None and file_path.exists():
        file_path.unlink(missing_ok=True)

    return {
        "message": f"MRV record #{record_id} deleted successfully.",
        "deleted_id": record_id,
    }
