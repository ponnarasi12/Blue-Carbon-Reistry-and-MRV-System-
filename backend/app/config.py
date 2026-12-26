"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the FastAPI backend."""

    app_name: str = "Blue Carbon Registry and MRV System API"
    app_version: str = "0.2.0"
    environment: str = "development"
    database_url: str = "sqlite:///./blue_carbon_mrv.db"
    cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5500,http://127.0.0.1:5500"
    )

    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 120
    upload_dir: str = "uploads"
    max_upload_size_mb: int = 10
    blockchain_rpc_url: str = "http://127.0.0.1:8545"
    blockchain_contract_address: str = ""
    blockchain_operator_private_key: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        """Reject empty or placeholder JWT secret keys."""
        cleaned = value.strip()
        if not cleaned or cleaned.startswith("replace-with-"):
            raise ValueError(
                "JWT_SECRET_KEY must be set to a real random secret in backend/.env."
            )
        if len(cleaned) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 characters long.")
        return cleaned

    @property
    def cors_origin_list(self) -> list[str]:
        """Return non-empty CORS origin URLs parsed from comma-separated config."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
