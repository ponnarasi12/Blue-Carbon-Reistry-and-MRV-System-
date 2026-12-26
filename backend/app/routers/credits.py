"""Carbon Credit Management endpoints: verified-only issuance, transfer, and retirement."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.blockchain_service import (
    issue_credit_on_chain,
    retire_credit_on_chain,
    transfer_credit_on_chain,
)
from app.database import get_db
from app.models import (
    Credit,
    CreditStatus,
    CreditTransaction,
    MRVRecord,
    MRVStatus,
    Project,
    User,
    UserRole,
)
from app.routers.auth import record_audit_event
from app.routers.blockchain import record_blockchain_tx
from app.routers.mrv import serialize_mrv_record
from app.schemas import (
    CreditHolderOption,
    CreditIssueRequest,
    CreditResponse,
    CreditRetireRequest,
    CreditTransactionResponse,
    CreditTransferRequest,
    MRVRecordResponse,
)
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/credits", tags=["Carbon Credit Management"])


def generate_credit_serial(db: Session, project_code: str) -> str:
    """Generate a unique carbon credit batch serial number."""
    year = datetime.now(timezone.utc).year
    max_id = db.scalar(select(func.max(Credit.id))) or 0
    seq = max_id + 1
    while True:
        candidate = f"BCC-{year}-{project_code}-{seq:04d}"
        exists = db.scalar(select(Credit.id).where(Credit.serial_number == candidate))
        if exists is None:
            return candidate
        seq += 1


def serialize_credit(credit: Credit) -> CreditResponse:
    """Convert Credit ORM object with loaded project and owner into CreditResponse."""
    project = credit.project
    owner = credit.owner
    return CreditResponse(
        id=credit.id,
        serial_number=credit.serial_number,
        project_id=credit.project_id,
        project_code=project.project_code if project else f"PRJ-{credit.project_id}",
        project_name=project.name if project else f"Project #{credit.project_id}",
        ecosystem_type=project.ecosystem_type if project else "Unknown",
        mrv_record_id=credit.mrv_record_id,
        owner_id=credit.owner_id,
        owner_name=owner.full_name if owner else f"User #{credit.owner_id}",
        owner_organization=owner.organization if owner else None,
        quantity_tco2e=credit.quantity_tco2e,
        status=credit.status,
        issued_at=credit.issued_at,
        retired_at=credit.retired_at,
        blockchain_tx_hash=credit.blockchain_tx_hash,
    )


def serialize_credit_tx(tx: CreditTransaction) -> CreditTransactionResponse:
    """Convert CreditTransaction ORM object into CreditTransactionResponse."""
    return CreditTransactionResponse(
        id=tx.id,
        credit_id=tx.credit_id,
        action=tx.action,
        from_user_id=tx.from_user_id,
        from_user_name=tx.from_user.full_name if tx.from_user else None,
        to_user_id=tx.to_user_id,
        to_user_name=tx.to_user.full_name if tx.to_user else None,
        quantity_tco2e=tx.quantity_tco2e,
        notes=tx.notes,
        blockchain_tx_hash=tx.blockchain_tx_hash,
        created_at=tx.created_at,
    )


@router.get("/holders", response_model=list[CreditHolderOption])
def list_credit_holders(
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return active registered accounts eligible to hold or receive carbon credits."""
    users = db.scalars(
        select(User)
        .where(
            User.is_active.is_(True),
            User.role.in_(
                [
                    UserRole.CREDIT_BUYER.value,
                    UserRole.PROJECT_OWNER.value,
                    UserRole.ADMIN.value,
                ]
            ),
        )
        .order_by(User.full_name.asc(), User.id.asc())
    ).all()
    return [CreditHolderOption.model_validate(u) for u in users]


@router.get("/eligible-mrv", response_model=list[MRVRecordResponse])
def list_eligible_mrv_records(
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return Verified MRV records that do not yet have issued carbon credits."""
    issued_mrv_subq = select(Credit.mrv_record_id)
    records = db.scalars(
        select(MRVRecord)
        .options(selectinload(MRVRecord.project), selectinload(MRVRecord.submitter))
        .where(
            MRVRecord.record_status == MRVStatus.VERIFIED.value,
            MRVRecord.id.not_in(issued_mrv_subq),
        )
        .order_by(MRVRecord.id.asc())
    ).all()
    return [serialize_mrv_record(rec) for rec in records]


@router.get("", response_model=list[CreditResponse])
def list_credits(
    status_filter: CreditStatus | None = Query(default=None, alias="status"),
    project_id: int | None = Query(default=None, ge=1),
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List carbon credit batches with optional status or project filters."""
    stmt = select(Credit).options(
        selectinload(Credit.project), selectinload(Credit.owner)
    )
    if status_filter is not None:
        stmt = stmt.where(Credit.status == status_filter.value)
    if project_id is not None:
        stmt = stmt.where(Credit.project_id == project_id)
    stmt = stmt.order_by(Credit.issued_at.desc(), Credit.id.desc())
    return [serialize_credit(c) for c in db.scalars(stmt).all()]


@router.get("/{credit_id}/transactions", response_model=list[CreditTransactionResponse])
def list_credit_transactions(
    credit_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the immutable issuance, transfer, and retirement history for a credit batch."""
    credit = db.get(Credit, credit_id)
    if credit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Carbon credit #{credit_id} was not found.",
        )

    rows = db.scalars(
        select(CreditTransaction)
        .options(
            selectinload(CreditTransaction.from_user),
            selectinload(CreditTransaction.to_user),
        )
        .where(CreditTransaction.credit_id == credit_id)
        .order_by(CreditTransaction.created_at.desc(), CreditTransaction.id.desc())
    ).all()
    return [serialize_credit_tx(r) for r in rows]


@router.post("/issue", response_model=CreditResponse, status_code=status.HTTP_201_CREATED)
def issue_carbon_credit(
    payload: CreditIssueRequest,
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Issue a verified-only carbon credit batch and anchor it on BlueCarbonRegistry."""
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

    project = mrv_record.project
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked Blue Carbon project not found.",
        )

    if caller.role != UserRole.ADMIN.value and project.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only issue credits for Blue Carbon projects owned by your account.",
        )

    if mrv_record.record_status != MRVStatus.VERIFIED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"MRV record #{mrv_record.id} cannot be issued credits because its status is "
                f"'{mrv_record.record_status}'. Only 'Verified' records qualify."
            ),
        )

    existing_credit = db.scalar(
        select(Credit).where(Credit.mrv_record_id == mrv_record.id)
    )
    if existing_credit is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Duplicate issuance blocked: MRV record #{mrv_record.id} already issued "
                f"credit batch {existing_credit.serial_number}."
            ),
        )

    credit = Credit(
        serial_number=generate_credit_serial(db, project.project_code),
        project_id=project.id,
        mrv_record_id=mrv_record.id,
        owner_id=project.owner_id,
        quantity_tco2e=mrv_record.estimated_co2e_tonnes,
        status=CreditStatus.ISSUED.value,
    )
    db.add(credit)
    db.flush()

    # Execute on-chain minting; if the Hardhat node rejects or is offline, rollback DB.
    try:
        receipt = issue_credit_on_chain(
            credit_id=credit.id,
            mrv_id=mrv_record.id,
            project_id=project.id,
            quantity_tco2e=credit.quantity_tco2e,
            holder_user_id=credit.owner_id,
        )
    except Exception:
        db.rollback()
        raise

    credit.blockchain_tx_hash = receipt["tx_hash"]
    db.add(
        CreditTransaction(
            credit_id=credit.id,
            action="ISSUE",
            from_user_id=None,
            to_user_id=credit.owner_id,
            quantity_tco2e=credit.quantity_tco2e,
            notes=(payload.notes.strip() if payload.notes else None)
            or f"Issued from verified MRV #{mrv_record.id}",
            blockchain_tx_hash=receipt["tx_hash"],
        )
    )
    record_blockchain_tx(
        db,
        entity_type="CREDIT",
        entity_id=credit.id,
        action="CREDIT_ISSUED",
        receipt=receipt,
        record_hash=mrv_record.evidence_sha256,
    )
    record_audit_event(
        db,
        actor=caller,
        action="CREDIT_ISSUED",
        entity_type="CREDIT",
        entity_id=credit.id,
        details=(
            f"Issued {credit.quantity_tco2e} tCO2e ({credit.serial_number}) from MRV #{mrv_record.id} "
            f"(tx {receipt['tx_hash']})."
        ),
    )
    db.commit()

    created = db.scalar(
        select(Credit)
        .options(selectinload(Credit.project), selectinload(Credit.owner))
        .where(Credit.id == credit.id)
    )
    return serialize_credit(created)


@router.post("/{credit_id}/transfer", response_model=CreditResponse)
def transfer_carbon_credit(
    credit_id: int,
    payload: CreditTransferRequest,
    caller: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER, UserRole.CREDIT_BUYER)
    ),
    db: Session = Depends(get_db),
):
    """Transfer ownership of an Issued carbon credit batch to another active user."""
    credit = db.scalar(
        select(Credit)
        .options(selectinload(Credit.project), selectinload(Credit.owner))
        .where(Credit.id == credit_id)
    )
    if credit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Carbon credit #{credit_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and credit.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only transfer carbon credits owned by your account.",
        )

    if credit.status != CreditStatus.ISSUED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Retired carbon credits cannot be transferred (double-counting prevention).",
        )

    recipient = db.get(User, payload.to_user_id)
    if recipient is None or not recipient.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected recipient user was not found or is inactive.",
        )
    if recipient.id == credit.owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Recipient is already the current owner of this credit batch.",
        )

    receipt = transfer_credit_on_chain(
        credit_id=credit.id,
        to_user_id=recipient.id,
    )

    previous_owner_id = credit.owner_id
    credit.owner_id = recipient.id
    credit.blockchain_tx_hash = receipt["tx_hash"]

    db.add(
        CreditTransaction(
            credit_id=credit.id,
            action="TRANSFER",
            from_user_id=previous_owner_id,
            to_user_id=recipient.id,
            quantity_tco2e=credit.quantity_tco2e,
            notes=payload.notes.strip() if payload.notes else None,
            blockchain_tx_hash=receipt["tx_hash"],
        )
    )
    record_blockchain_tx(
        db,
        entity_type="CREDIT",
        entity_id=credit.id,
        action="CREDIT_TRANSFERRED",
        receipt=receipt,
        record_hash=None,
    )
    record_audit_event(
        db,
        actor=caller,
        action="CREDIT_TRANSFERRED",
        entity_type="CREDIT",
        entity_id=credit.id,
        details=(
            f"Transferred {credit.serial_number} ({credit.quantity_tco2e} tCO2e) "
            f"from user #{previous_owner_id} to '{recipient.email}' (tx {receipt['tx_hash']})."
        ),
    )
    db.commit()

    updated = db.scalar(
        select(Credit)
        .options(selectinload(Credit.project), selectinload(Credit.owner))
        .where(Credit.id == credit.id)
    )
    return serialize_credit(updated)


@router.post("/{credit_id}/retire", response_model=CreditResponse)
def retire_carbon_credit(
    credit_id: int,
    payload: CreditRetireRequest,
    caller: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER, UserRole.CREDIT_BUYER)
    ),
    db: Session = Depends(get_db),
):
    """Permanently retire an Issued carbon credit batch on-chain and in SQLite."""
    credit = db.scalar(
        select(Credit)
        .options(selectinload(Credit.project), selectinload(Credit.owner))
        .where(Credit.id == credit_id)
    )
    if credit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Carbon credit #{credit_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and credit.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only retire carbon credits owned by your account.",
        )

    if credit.status != CreditStatus.ISSUED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Credit {credit.serial_number} is already retired.",
        )

    receipt = retire_credit_on_chain(
        credit_id=credit.id,
        reason=payload.reason,
    )

    credit.status = CreditStatus.RETIRED.value
    credit.retired_at = datetime.now(timezone.utc)
    credit.blockchain_tx_hash = receipt["tx_hash"]

    db.add(
        CreditTransaction(
            credit_id=credit.id,
            action="RETIRE",
            from_user_id=credit.owner_id,
            to_user_id=None,
            quantity_tco2e=credit.quantity_tco2e,
            notes=payload.reason,
            blockchain_tx_hash=receipt["tx_hash"],
        )
    )
    record_blockchain_tx(
        db,
        entity_type="CREDIT",
        entity_id=credit.id,
        action="CREDIT_RETIRED",
        receipt=receipt,
        record_hash=None,
    )
    record_audit_event(
        db,
        actor=caller,
        action="CREDIT_RETIRED",
        entity_type="CREDIT",
        entity_id=credit.id,
        details=(
            f"Retired {credit.serial_number} ({credit.quantity_tco2e} tCO2e). "
            f"Reason: {payload.reason} (tx {receipt['tx_hash']})."
        ),
    )
    db.commit()

    updated = db.scalar(
        select(Credit)
        .options(selectinload(Credit.project), selectinload(Credit.owner))
        .where(Credit.id == credit.id)
    )
    return serialize_credit(updated)
