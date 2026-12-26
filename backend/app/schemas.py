"""Pydantic schemas for authentication, user management, projects, and audit logs."""

from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import (
    EcosystemType,
    ProjectStatus,
    UserRole,
    VerificationDecision,
)


class UserRegisterRequest(BaseModel):
    """Payload to register a new user account."""

    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=72)
    role: UserRole
    organization: str | None = Field(default=None, max_length=160)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password cannot exceed 72 UTF-8 bytes.")
        return value

    @field_validator("organization")
    @classmethod
    def clean_organization(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class UserLoginRequest(BaseModel):
    """Payload for email + password login."""

    email: EmailStr
    password: str = Field(..., min_length=1, max_length=72)


class UserResponse(BaseModel):
    """Public user profile returned by API (never includes password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    role: str
    organization: str | None
    is_active: bool
    created_at: datetime


class AuthTokenResponse(BaseModel):
    """JWT token response paired with the authenticated user summary."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UserAdminUpdateRequest(BaseModel):
    """Admin-only update payload for changing a user's role or active status."""

    role: UserRole | None = None
    is_active: bool | None = None


class RoleDefinition(BaseModel):
    """Metadata describing each RBAC role and its permissions."""

    role: str
    label: str
    description: str
    permissions: list[str]


class AuditLogResponse(BaseModel):
    """Audit log entry returned to Admin or Regulator users."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_id: int | None
    actor_role: str | None
    action: str
    entity_type: str
    entity_id: str | None
    details: str
    created_at: datetime


class ProjectOwnerOption(BaseModel):
    """Minimal user summary used for selecting or displaying a Project Owner."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    role: str
    organization: str | None


class ProjectBasePayload(BaseModel):
    """Shared validated fields for creating and updating a blue carbon project."""

    name: str = Field(..., min_length=3, max_length=180)
    description: str = Field(..., min_length=10, max_length=2000)
    ecosystem_type: EcosystemType
    location: str = Field(..., min_length=2, max_length=200)
    area_hectares: float = Field(..., gt=0, le=10_000_000)
    registration_date: date
    status: ProjectStatus = ProjectStatus.REGISTERED
    owner_id: int | None = Field(default=None, ge=1)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("name", "description", "location")
    @classmethod
    def strip_required_text(cls, value: str, info) -> str:
        cleaned = value.strip()
        min_len = 10 if info.field_name == "description" else (3 if info.field_name == "name" else 2)
        if len(cleaned) < min_len:
            raise ValueError(f"{info.field_name} must be at least {min_len} non-space characters.")
        return cleaned


class ProjectCreateRequest(ProjectBasePayload):
    """Payload to register a new blue carbon project."""


class ProjectUpdateRequest(BaseModel):
    """Payload to update an existing blue carbon project."""

    name: str | None = Field(default=None, min_length=3, max_length=180)
    description: str | None = Field(default=None, min_length=10, max_length=2000)
    ecosystem_type: EcosystemType | None = None
    location: str | None = Field(default=None, min_length=2, max_length=200)
    area_hectares: float | None = Field(default=None, gt=0, le=10_000_000)
    registration_date: date | None = None
    status: ProjectStatus | None = None
    owner_id: int | None = Field(default=None, ge=1)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("name", "description", "location")
    @classmethod
    def strip_optional_text(cls, value: str | None, info) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        min_len = 10 if info.field_name == "description" else (3 if info.field_name == "name" else 2)
        if len(cleaned) < min_len:
            raise ValueError(f"{info.field_name} must be at least {min_len} non-space characters.")
        return cleaned


class ProjectResponse(BaseModel):
    """Full blue carbon project details returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    project_code: str
    name: str
    description: str
    ecosystem_type: str
    location: str
    latitude: float | None
    longitude: float | None
    area_hectares: float
    owner_id: int
    owner_name: str
    owner_organization: str | None
    registration_date: date
    status: str
    record_hash: str | None
    blockchain_tx_hash: str | None
    created_at: datetime


class MRVRecordUpdateRequest(BaseModel):
    """Payload to update a pending MRV monitoring record's measurements."""

    measurement_date: date | None = None
    biomass_tonnes: float | None = Field(default=None, ge=0, le=10_000_000)
    soil_carbon_tonnes: float | None = Field(default=None, ge=0, le=10_000_000)
    estimated_co2e_tonnes: float | None = Field(default=None, gt=0, le=50_000_000)
    water_salinity_ppt: float | None = Field(default=None, ge=0, le=100)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class MRVRecordResponse(BaseModel):
    """MRV monitoring record details returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    project_code: str
    project_name: str
    ecosystem_type: str
    submitted_by: int
    submitter_name: str
    measurement_date: date
    biomass_tonnes: float
    soil_carbon_tonnes: float
    estimated_co2e_tonnes: float
    water_salinity_ppt: float | None
    notes: str | None
    evidence_filename: str | None
    evidence_size_bytes: int | None
    evidence_sha256: str
    record_hash: str | None
    record_status: str
    blockchain_tx_hash: str | None
    created_at: datetime


class MRVIntegrityCheckResponse(BaseModel):
    """Result of recomputing SHA-256 on the off-chain evidence file."""

    mrv_record_id: int
    evidence_filename: str
    stored_sha256: str
    computed_sha256: str
    integrity_valid: bool
    file_exists: bool
    checked_at: datetime


class VerificationCreateRequest(BaseModel):
    """Payload for a Verifier to approve or reject a pending MRV record."""

    mrv_record_id: int = Field(..., ge=1)
    decision: VerificationDecision
    remarks: str = Field(..., min_length=5, max_length=2000)

    @field_validator("remarks")
    @classmethod
    def clean_remarks(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Verification remarks must be at least 5 characters.")
        return cleaned


class VerificationResponse(BaseModel):
    """Verification audit record returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    mrv_record_id: int
    project_id: int
    project_code: str
    project_name: str
    ecosystem_type: str
    measurement_date: date
    estimated_co2e_tonnes: float
    evidence_filename: str | None
    evidence_sha256: str
    verifier_id: int
    verifier_name: str
    verifier_organization: str | None
    decision: str
    remarks: str
    record_hash: str | None
    verified_at: datetime
    blockchain_tx_hash: str | None


class BlockchainStatusResponse(BaseModel):
    """Live Hardhat/Ethereum node & BlueCarbonRegistry contract status."""

    connected: bool
    rpc_url: str
    chain_id: int | None
    block_number: int | None
    contract_address: str | None
    contract_deployed: bool
    total_anchored_projects: int
    total_anchored_verifications: int
    total_issued_credits: int
    error: str | None = None


class BlockchainTransactionResponse(BaseModel):
    """Persisted receipt of a verified on-chain smart contract transaction."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    entity_type: str
    entity_id: int
    action: str
    contract_address: str
    tx_hash: str
    block_number: int
    chain_id: int
    gas_used: int
    record_hash: str | None
    block_timestamp: datetime
    created_at: datetime


class OnChainIntegrityResponse(BaseModel):
    """Comparison of SQLite record hash against live BlueCarbonRegistry state."""

    entity_type: str
    entity_id: int
    anchored_on_chain: bool
    sqlite_hash: str | None
    on_chain_hash: str | None
    matches: bool
    on_chain_status: str | None
    checked_at: datetime


class CreditHolderOption(BaseModel):
    """Eligible account to receive a carbon credit transfer."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    role: str
    organization: str | None


class CreditIssueRequest(BaseModel):
    """Payload to issue carbon credits for a Verified MRV record."""

    mrv_record_id: int = Field(..., ge=1)
    notes: str | None = Field(default=None, max_length=1000)


class CreditTransferRequest(BaseModel):
    """Payload to transfer an Issued credit batch to another registered holder."""

    to_user_id: int = Field(..., ge=1)
    notes: str | None = Field(default=None, max_length=1000)


class CreditRetireRequest(BaseModel):
    """Payload to permanently retire an Issued credit batch."""

    reason: str = Field(..., min_length=5, max_length=1000)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Retirement reason must be at least 5 characters.")
        return cleaned


class CreditTransactionResponse(BaseModel):
    """Immutable credit lifecycle event (ISSUE, TRANSFER, RETIRE)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    credit_id: int
    action: str
    from_user_id: int | None
    from_user_name: str | None
    to_user_id: int | None
    to_user_name: str | None
    quantity_tco2e: float
    notes: str | None
    blockchain_tx_hash: str | None
    created_at: datetime


class CreditResponse(BaseModel):
    """Carbon credit batch returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    serial_number: str
    project_id: int
    project_code: str
    project_name: str
    ecosystem_type: str
    mrv_record_id: int
    owner_id: int
    owner_name: str
    owner_organization: str | None
    quantity_tco2e: float
    status: str
    issued_at: datetime
    retired_at: datetime | None
    blockchain_tx_hash: str | None
