"""SQLAlchemy ORM models for the Blue Carbon Registry and MRV System.

Core tables:
  1. USER (users)
  2. PROJECT (projects)
  3. MRV_RECORD (mrv_records)
  4. VERIFICATION (verifications)
  5. CREDIT (credits)

Supporting tables:
  6. CREDIT_TRANSACTION (credit_transactions) - immutable issuance/transfer/retirement ledger
  7. AUDIT_LOG (audit_logs) - traceability trail for security and regulator audits
"""

from datetime import date, datetime, timezone
from enum import Enum as PyEnum

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class UserRole(str, PyEnum):
    """Supported role-based access control roles."""

    ADMIN = "admin"
    PROJECT_OWNER = "project_owner"
    FIELD_SURVEYOR = "field_surveyor"
    VERIFIER = "verifier"
    REGULATOR = "regulator"
    CREDIT_BUYER = "credit_buyer"


class EcosystemType(str, PyEnum):
    """Supported coastal blue carbon ecosystems."""

    MANGROVE = "Mangrove"
    SEAGRASS = "Seagrass"
    SALT_MARSH = "Salt Marsh"


class ProjectStatus(str, PyEnum):
    """Lifecycle status values for registered blue carbon projects."""

    REGISTERED = "Registered"
    ACTIVE = "Active"
    UNDER_MONITORING = "Under Monitoring"
    SUSPENDED = "Suspended"
    COMPLETED = "Completed"


class MRVStatus(str, PyEnum):
    """Lifecycle status values for MRV monitoring submissions."""

    PENDING_VERIFICATION = "Pending Verification"
    VERIFIED = "Verified"
    REJECTED = "Rejected"


class VerificationDecision(str, PyEnum):
    """Allowed verifier decisions on an MRV monitoring record."""

    APPROVED = "Approved"
    REJECTED = "Rejected"


class CreditStatus(str, PyEnum):
    """Lifecycle status values for carbon credit batches."""

    ISSUED = "Issued"
    RETIRED = "Retired"


class User(Base):
    """USER table storing registered accounts and their RBAC roles."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    organization: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    owned_projects: Mapped[list["Project"]] = relationship(
        back_populates="owner",
        foreign_keys="Project.owner_id",
    )
    submitted_mrv_records: Mapped[list["MRVRecord"]] = relationship(
        back_populates="submitter",
        foreign_keys="MRVRecord.submitted_by",
    )
    verifications: Mapped[list["Verification"]] = relationship(
        back_populates="verifier",
        foreign_keys="Verification.verifier_id",
    )
    owned_credits: Mapped[list["Credit"]] = relationship(
        back_populates="owner",
        foreign_keys="Credit.owner_id",
    )


class Project(Base):
    """PROJECT table storing registered blue carbon conservation projects."""

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_code: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    ecosystem_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    location: Mapped[str] = mapped_column(String(200), nullable=False)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    area_hectares: Mapped[float] = mapped_column(Float, nullable=False)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    registration_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Registered", nullable=False)
    record_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    blockchain_tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    owner: Mapped["User"] = relationship(back_populates="owned_projects", foreign_keys=[owner_id])
    mrv_records: Mapped[list["MRVRecord"]] = relationship(back_populates="project")
    credits: Mapped[list["Credit"]] = relationship(back_populates="project")


class MRVRecord(Base):
    """MRV_RECORD table storing carbon monitoring entries and off-chain file hashes."""

    __tablename__ = "mrv_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    submitted_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    measurement_date: Mapped[date] = mapped_column(Date, nullable=False)
    biomass_tonnes: Mapped[float] = mapped_column(Float, nullable=False)
    soil_carbon_tonnes: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_co2e_tonnes: Mapped[float] = mapped_column(Float, nullable=False)
    water_salinity_ppt: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    evidence_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    evidence_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    evidence_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    evidence_sha256: Mapped[str] = mapped_column(String(66), nullable=False)
    record_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    record_status: Mapped[str] = mapped_column(String(32), default="Pending Verification", nullable=False, index=True)
    blockchain_tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    project: Mapped["Project"] = relationship(back_populates="mrv_records")
    submitter: Mapped["User"] = relationship(back_populates="submitted_mrv_records", foreign_keys=[submitted_by])
    verifications: Mapped[list["Verification"]] = relationship(back_populates="mrv_record")
    credit: Mapped["Credit | None"] = relationship(back_populates="mrv_record", uselist=False)


class Verification(Base):
    """VERIFICATION table storing verifier decisions and remarks for MRV records."""

    __tablename__ = "verifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    mrv_record_id: Mapped[int] = mapped_column(
        ForeignKey("mrv_records.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    verifier_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    decision: Mapped[str] = mapped_column(String(24), nullable=False)
    remarks: Mapped[str] = mapped_column(Text, nullable=False)
    record_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    blockchain_tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)

    mrv_record: Mapped["MRVRecord"] = relationship(back_populates="verifications")
    verifier: Mapped["User"] = relationship(back_populates="verifications", foreign_keys=[verifier_id])


class Credit(Base):
    """CREDIT table storing verified-only carbon credit batches."""

    __tablename__ = "credits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    serial_number: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False, index=True)
    # Unique constraint on mrv_record_id prevents duplicate credit issuance for the same record.
    mrv_record_id: Mapped[int] = mapped_column(
        ForeignKey("mrv_records.id", ondelete="RESTRICT"),
        unique=True,
        nullable=False,
    )
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    quantity_tco2e: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="Issued", nullable=False, index=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    blockchain_tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)

    project: Mapped["Project"] = relationship(back_populates="credits")
    mrv_record: Mapped["MRVRecord"] = relationship(back_populates="credit")
    owner: Mapped["User"] = relationship(back_populates="owned_credits", foreign_keys=[owner_id])
    transactions: Mapped[list["CreditTransaction"]] = relationship(back_populates="credit")


class CreditTransaction(Base):
    """CREDIT_TRANSACTION supporting table for immutable credit transfer/retirement history."""

    __tablename__ = "credit_transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    credit_id: Mapped[int] = mapped_column(ForeignKey("credits.id", ondelete="CASCADE"), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(24), nullable=False)
    from_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    to_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    quantity_tco2e: Mapped[float] = mapped_column(Float, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    blockchain_tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    credit: Mapped["Credit"] = relationship(back_populates="transactions")
    from_user: Mapped["User | None"] = relationship(foreign_keys=[from_user_id])
    to_user: Mapped["User | None"] = relationship(foreign_keys=[to_user_id])


class BlockchainTransaction(Base):
    """BLOCKCHAIN_TRANSACTION supporting table storing verified on-chain tx receipts."""

    __tablename__ = "blockchain_transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    entity_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    entity_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    contract_address: Mapped[str] = mapped_column(String(64), nullable=False)
    tx_hash: Mapped[str] = mapped_column(String(66), unique=True, index=True, nullable=False)
    block_number: Mapped[int] = mapped_column(Integer, nullable=False)
    chain_id: Mapped[int] = mapped_column(Integer, nullable=False)
    gas_used: Mapped[int] = mapped_column(Integer, nullable=False)
    record_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)
    block_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class AuditLog(Base):
    """AUDIT_LOG supporting table recording security and workflow events."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_role: Mapped[str | None] = mapped_column(String(32), nullable=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(40), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    details: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
