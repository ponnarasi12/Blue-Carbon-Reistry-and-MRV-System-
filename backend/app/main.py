"""FastAPI application entry point for the Blue Carbon Registry & MRV System."""

from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app import models  # noqa: F401 - ensures all ORM tables register on Base.metadata
from app.config import get_settings
from app.database import (
    Base,
    check_database_connection,
    engine,
    ensure_schema_updates,
    get_db,
)
from app.routers import auth, blockchain, credits, mrv, projects, verifications

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database tables and apply additive column updates on startup."""
    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "REST API for the Blockchain-Based Blue Carbon Registry and MRV System "
        "(academic prototype)."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(mrv.router)
app.include_router(verifications.router)
app.include_router(blockchain.router)
app.include_router(credits.router)


@app.get("/")
def read_root():
    """Return basic API metadata and documentation links."""
    return {
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
        "docs_url": "/docs",
        "health_url": "/api/health",
    }


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    """Verify API availability, live SQLite connectivity, and created tables."""
    try:
        db.execute(text("SELECT 1"))
        db_ok = check_database_connection()
        tables = sorted(inspect(engine).get_table_names())
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Database connection check failed: {exc}",
        ) from exc

    return {
        "status": "healthy",
        "service": settings.app_name,
        "version": settings.app_version,
        "database": "connected" if db_ok else "disconnected",
        "database_engine": "sqlite" if settings.database_url.startswith("sqlite") else "sql",
        "tables": tables,
    }
