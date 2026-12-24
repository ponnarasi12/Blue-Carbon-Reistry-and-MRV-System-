"""Verification Management endpoints for reviewing MRV records and tracking history."""

import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import (
    MRVRecord,
    MRVStatus,
    Project,
    User,
    UserRole,
    Verification,
    VerificationDecision,
)
from app.routers.auth import record_audit_event
from app.routers.mrv import resolve_stored_evidence_path, serialize_mrv_record
from app.schemas import MRVRecordResponse, VerificationCreateRequest, VerificationResponse
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/verifications", tags=["Verification Management"])


def compute_verification_record_hash(
    *,
    mrv_record: MRVRecord,
    verifier_id: int,
    decision: str,
    remarks: str,
) -> str:
    """Compute a deterministic SHA-256 hash of a verification decision."""
    canonical = {
        "mrv_record_id": mrv_record.id,
        "evidence_sha256": mrv_record.evidence_sha256,
        "mrv_record_hash": mrv_record.record_hash,
        "verifier_id": verifier_id,
        "decision": decision,
        "remarks": remarks,
    }
    digest = hashlib.sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return f"0x{digest}"


def serialize_verification(item: Verification) -> VerificationResponse:
    """Convert a Verification ORM instance with loaded relations into VerificationResponse."""
    mrv = item.mrv_record
    project = mrv.project if mrv else None
    verifier = item.verifier
    return VerificationResponse(
        id=item.id,
        mrv_record_id=item.mrv_record_id,
        project_id=mrv.project_id if mrv else 0,
        project_code=project.project_code if project else "—",
        project_name=project.name if project else "Unknown Project",
        ecosystem_type=project.ecosystem_type if project else "Unknown",
        measurement_date=mrv.measurement_date if mrv else item.verified_at.date(),
        estimated_co2e_tonnes=mrv.estimated_co2e_tonnes if mrv else 0.0,
        evidence_filename=mrv.evidence_filename if mrv else None,
        evidence_sha256=mrv.evidence_sha256 if mrv else "",
        verifier_id=item.verifier_id,
        verifier_name=verifier.full_name if verifier else f"User #{item.verifier_id}",
        verifier_organization=verifier.organization if verifier else None,
        decision=item.decision,
        remarks=item.remarks,
        record_hash=item.record_hash,
        verified_at=item.verified_at,
        blockchain_tx_hash=item.blockchain_tx_hash,
    )


@router.get("/queue", response_model=list[MRVRecordResponse])
def list_pending_verification_queue(
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return MRV monitoring records currently awaiting verifier review."""
    pending_records = db.scalars(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
        .where(MRVRecord.record_status == MRVStatus.PENDING_VERIFICATION.value)
        .order_by(MRVRecord.created_at.asc(), MRVRecord.id.asc())
    ).all()
    return [serialize_mrv_record(rec) for rec in pending_records]


@router.get("", response_model=list[VerificationResponse])
def list_verification_history(
    decision: VerificationDecision | None = Query(default=None),
    project_id: int | None = Query(default=None, ge=1),
    search: str | None = Query(default=None, max_length=120),
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return complete verification history with optional decision, project, and search filters."""
    stmt = (
        select(Verification)
        .join(MRVRecord, Verification.mrv_record_id == MRVRecord.id)
        .join(Project, MRVRecord.project_id == Project.id)
        .join(User, Verification.verifier_id == User.id)
        .options(
            selectinload(Verification.mrv_record).selectinload(MRVRecord.project),
            selectinload(Verification.verifier),
        )
    )

    if decision is not None:
        stmt = stmt.where(Verification.decision == decision.value)
    if project_id is not None:
        stmt = stmt.where(MRVRecord.project_id == project_id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Project.project_code.ilike(term),
                Project.name.ilike(term),
                User.full_name.ilike(term),
                Verification.remarks.ilike(term),
                Verification.record_hash.ilike(term),
                MRVRecord.evidence_sha256.ilike(term),
            )
        )

    stmt = stmt.order_by(Verification.verified_at.desc(), Verification.id.desc())
    items = db.scalars(stmt).all()
    return [serialize_verification(item) for item in items]


@router.get("/{verification_id}", response_model=VerificationResponse)
def get_verification(
    verification_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve a single verification record by ID."""
    item = db.scalar(
        select(Verification)
        .options(
            selectinload(Verification.mrv_record).selectinload(MRVRecord.project),
            selectinload(Verification.verifier),
        )
        .where(Verification.id == verification_id)
    )
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Verification #{verification_id} was not found.",
        )
    return serialize_verification(item)


@router.post("", response_model=VerificationResponse, status_code=status.HTTP_201_CREATED)
def submit_verification_decision(
    payload: VerificationCreateRequest,
    caller: User = Depends(require_roles(UserRole.VERIFIER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Approve or reject a pending MRV record with remarks and record history."""
    mrv_record = db.scalar(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project))
        .where(MRVRecord.id == payload.mrv_record_id)
    )
    if mrv_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{payload.mrv_record_id} was not found.",
        )

    if mrv_record.record_status != MRVStatus.PENDING_VERIFICATION.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"MRV record #{mrv_record.id} has already been reviewed "
                f"(current status: '{mrv_record.record_status}')."
            ),
        )

    if caller.role == UserRole.VERIFIER.value and mrv_record.submitted_by == caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-verification is not permitted; another Verifier must review this record.",
        )

    if payload.decision == VerificationDecision.APPROVED:
        file_path = resolve_stored_evidence_path(mrv_record.evidence_path)
        if file_path is None or not file_path.exists():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot approve MRV record because the off-chain evidence file is missing.",
            )
        computed_sha256 = f"0x{hashlib.sha256(file_path.read_bytes()).hexdigest()}"
        if computed_sha256 != mrv_record.evidence_sha256:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot approve MRV record because off-chain evidence failed SHA-256 integrity verification.",
            )

    decision_value = payload.decision.value
    next_mrv_status = (
        MRVStatus.VERIFIED.value
        if payload.decision == VerificationDecision.APPROVED
        else MRVStatus.REJECTED.value
    )

    verification = Verification(
        mrv_record_id=mrv_record.id,
        verifier_id=caller.id,
        decision=decision_value,
        remarks=payload.remarks,
        record_hash=compute_verification_record_hash(
            mrv_record=mrv_record,
            verifier_id=caller.id,
            decision=decision_value,
            remarks=payload.remarks,
        ),
    )
    mrv_record.record_status = next_mrv_status

    db.add(verification)
    db.flush()

    project_code = mrv_record.project.project_code if mrv_record.project else f"PRJ-{mrv_record.project_id}"
    record_audit_event(
        db,
        actor=caller,
        action=f"MRV_VERIFIED_{decision_value.upper()}",
        entity_type="VERIFICATION",
        entity_id=verification.id,
        details=(
            f"{decision_value} MRV record #{mrv_record.id} ({project_code}, "
            f"{mrv_record.estimated_co2e_tonnes} tCO2e). Remarks: {payload.remarks}"
        ),
    )
    db.commit()

    created = db.scalar(
        select(Verification)
        .options(
            selectinload(Verification.mrv_record).selectinload(MRVRecord.project),
            selectinload(Verification.verifier),
        )
        .where(Verification.id == verification.id)
    )
    return serialize_verification(created)
