from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.routes import health, leads
from backend.config import get_settings

app = FastAPI(title="Leads Agent API", version="0.1.0")

s = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=s.parsed_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, tags=["health"])
app.include_router(leads.router, prefix="/api/v1", tags=["leads"])
