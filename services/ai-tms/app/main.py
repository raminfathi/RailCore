from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as v1_router

app = FastAPI(
    title="RailCore AI-TMS & Auto-Signaling Service",
    version="0.2.0",
    description="NetworkX Auto-Signaling Rule Engine, UIC Braking/Headway Analyzer & AI Dispatching",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "railcore-ai-tms", "phase": 2}