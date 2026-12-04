"""Pydantic schemas for authentication, user management, and audit logs."""

from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import UserRole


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
