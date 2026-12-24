"""Pydantic schemas for authentication, user management, projects, and audit logs."""

from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import EcosystemType, ProjectStatus, UserRole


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
