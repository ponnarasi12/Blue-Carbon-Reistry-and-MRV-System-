"""Blockchain Registry endpoints for anchoring and verifying hashes on-chain."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.blockchain_service import (
    anchor_project_on_chain,
    anchor_verification_on_chain,
    get_blockchain_status,
    read_on_chain_project,
    read_on_chain_verification,
)
from app.database import get_db
from app.models import (
    BlockchainTransaction,
    MRVRecord,
    Project,
    User,
    UserRole,
    Verification,
)
from app.routers.auth import record_audit_event
from app.routers.projects import compute_project_record_hash
from app.schemas import (
    BlockchainStatusResponse,
    BlockchainTransactionResponse,
    OnChainIntegrityResponse,
)
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/blockchain", tags=["Blockchain Registry"])


def record_blockchain_tx(
    db: Session,
    *,
    entity_type: str,
    entity_id: int,
    action: str,
    receipt: dict,
    record_hash: str | None,
) -> BlockchainTransaction:
    """Persist a verified smart-contract transaction receipt in SQLite."""
    row = BlockchainTransaction(
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        contract_address=receipt["contract_address"],
        tx_hash=receipt["tx_hash"],
        block_number=receipt["block_number"],
        chain_id=receipt["chain_id"],
        gas_used=receipt["gas_used"],
        record_hash=record_hash,
        block_timestamp=receipt["block_timestamp"],
    )
    db.add(row)
    return row


@router.get("/status", response_model=BlockchainStatusResponse)
def blockchain_status(_caller: User = Depends(get_current_user)):
    """Return live connectivity and smart contract counters from Hardhat."""
    return get_blockchain_status()


@router.get("/transactions", response_model=list[BlockchainTransactionResponse])
def list_blockchain_transactions(
    entity_type: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=50, ge=1, le=200),
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return verified on-chain transaction receipts stored in SQLite."""
    stmt = select(BlockchainTransaction)
    if entity_type and entity_type.strip():
        stmt = stmt.where(BlockchainTransaction.entity_type == entity_type.strip().upper())
    stmt = stmt.order_by(
        BlockchainTransaction.block_number.desc(),
        BlockchainTransaction.id.desc(),
    ).limit(limit)
    return list(db.scalars(stmt).all())


@router.post(
    "/projects/{project_id}/anchor",
    response_model=BlockchainTransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
def anchor_project(
    project_id: int,
    caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.PROJECT_OWNER)),
    db: Session = Depends(get_db),
):
    """Anchor a registered Blue Carbon project's SHA-256 record hash and status on-chain."""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )

    if caller.role != UserRole.ADMIN.value and project.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only anchor Blue Carbon projects owned by your account.",
        )

    if not project.record_hash:
        project.record_hash = compute_project_record_hash(project)

    receipt = anchor_project_on_chain(
        project_id=project.id,
        record_hash=project.record_hash,
        ecosystem_type=project.ecosystem_type,
        project_status=project.status,
    )

    project.blockchain_tx_hash = receipt["tx_hash"]
    tx_row = record_blockchain_tx(
        db,
        entity_type="PROJECT",
        entity_id=project.id,
        action="PROJECT_ANCHORED",
        receipt=receipt,
        record_hash=project.record_hash,
    )
    record_audit_event(
        db,
        actor=caller,
        action="PROJECT_ANCHORED_ON_CHAIN",
        entity_type="PROJECT",
        entity_id=project.id,
        details=(
            f"Anchored project {project.project_code} on-chain "
            f"(tx {receipt['tx_hash']}, block #{receipt['block_number']})."
        ),
    )
    db.commit()
    db.refresh(tx_row)
    return tx_row


@router.get("/projects/{project_id}/verify", response_model=OnChainIntegrityResponse)
def verify_project_on_chain(
    project_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Compare SQLite project record hash with the live BlueCarbonRegistry smart contract."""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project #{project_id} was not found.",
        )

    current_sqlite_hash = compute_project_record_hash(project)
    on_chain = read_on_chain_project(project.id)
    matches = bool(
        on_chain["exists"]
        and on_chain["record_hash"].lower() == current_sqlite_hash.lower()
    )
    return OnChainIntegrityResponse(
        entity_type="PROJECT",
        entity_id=project.id,
        anchored_on_chain=on_chain["exists"],
        sqlite_hash=current_sqlite_hash,
        on_chain_hash=on_chain["record_hash"] if on_chain["exists"] else None,
        matches=matches,
        on_chain_status=on_chain["status"] if on_chain["exists"] else None,
        checked_at=datetime.now(timezone.utc),
    )


@router.post(
    "/verifications/{verification_id}/anchor",
    response_model=BlockchainTransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
def anchor_verification(
    verification_id: int,
    caller: User = Depends(require_roles(UserRole.VERIFIER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Anchor an MRV verification record and evidence SHA-256 hash on-chain."""
    verification = db.get(Verification, verification_id)
    if verification is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Verification #{verification_id} was not found.",
        )

    mrv_record = db.get(MRVRecord, verification.mrv_record_id)
    if mrv_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked MRV record not found.",
        )

    if verification.blockchain_tx_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Verification #{verification_id} is already anchored on-chain.",
        )

    receipt = anchor_verification_on_chain(
        mrv_id=mrv_record.id,
        project_id=mrv_record.project_id,
        evidence_sha256=mrv_record.evidence_sha256,
        verification_hash=verification.record_hash or mrv_record.evidence_sha256,
        decision=verification.decision,
    )

    verification.blockchain_tx_hash = receipt["tx_hash"]
    mrv_record.blockchain_tx_hash = receipt["tx_hash"]
    tx_row = record_blockchain_tx(
        db,
        entity_type="VERIFICATION",
        entity_id=verification.id,
        action="VERIFICATION_ANCHORED",
        receipt=receipt,
        record_hash=mrv_record.evidence_sha256,
    )
    record_audit_event(
        db,
        actor=caller,
        action="VERIFICATION_ANCHORED_ON_CHAIN",
        entity_type="VERIFICATION",
        entity_id=verification.id,
        details=(
            f"Anchored verification #{verification.id} for MRV #{mrv_record.id} "
            f"on-chain (tx {receipt['tx_hash']}, block #{receipt['block_number']})."
        ),
    )
    db.commit()
    db.refresh(tx_row)
    return tx_row


@router.get("/mrv/{mrv_id}/verify", response_model=OnChainIntegrityResponse)
def verify_mrv_on_chain(
    mrv_id: int,
    _caller: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Compare SQLite MRV evidence SHA-256 against the live BlueCarbonRegistry contract."""
    mrv_record = db.get(MRVRecord, mrv_id)
    if mrv_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"MRV record #{mrv_id} was not found.",
        )

    on_chain = read_on_chain_verification(mrv_record.id)
    matches = bool(
        on_chain["exists"]
        and on_chain["evidence_sha256"].lower() == mrv_record.evidence_sha256.lower()
    )
    return OnChainIntegrityResponse(
        entity_type="MRV_RECORD",
        entity_id=mrv_record.id,
        anchored_on_chain=on_chain["exists"],
        sqlite_hash=mrv_record.evidence_sha256,
        on_chain_hash=on_chain["evidence_sha256"] if on_chain["exists"] else None,
        matches=matches,
        on_chain_status=on_chain["decision"] if on_chain["exists"] else None,
        checked_at=datetime.now(timezone.utc),
    )
