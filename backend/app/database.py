"""SQLAlchemy database engine, session factory, and base model setup."""

from collections.abc import Generator
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

settings = get_settings()

# SQLite requires check_same_thread=False when accessed across FastAPI threads.
connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

engine = create_engine(
    settings.database_url,
    connect_args=connect_args,
    echo=False,
)

if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        """Enforce SQLite foreign key constraints on every connection."""
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request and close it reliably afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_database_connection() -> bool:
    """Execute a lightweight query to verify database connectivity."""
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return True


def ensure_schema_updates() -> None:
    """Apply lightweight additive column migrations for existing SQLite databases."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())

    if "projects" in table_names:
        columns = {col["name"] for col in inspector.get_columns("projects")}
        if "description" not in columns:
            with engine.begin() as connection:
                connection.execute(text("ALTER TABLE projects ADD COLUMN description TEXT"))

    if "mrv_records" in table_names:
        mrv_columns = {col["name"] for col in inspector.get_columns("mrv_records")}
        with engine.begin() as connection:
            if "evidence_size_bytes" not in mrv_columns:
                connection.execute(
                    text("ALTER TABLE mrv_records ADD COLUMN evidence_size_bytes INTEGER")
                )
            if "record_hash" not in mrv_columns:
                connection.execute(
                    text("ALTER TABLE mrv_records ADD COLUMN record_hash VARCHAR(66)")
                )

    if "verifications" in table_names:
        ver_columns = {col["name"] for col in inspector.get_columns("verifications")}
        if "record_hash" not in ver_columns:
            with engine.begin() as connection:
                connection.execute(
                    text("ALTER TABLE verifications ADD COLUMN record_hash VARCHAR(66)")
                )
