from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.national_routes import national_router
from app.api.routes import router as v1_router
from app.integrations.routes import integrations_router

app = FastAPI(
    title="RailCore AI-TMS, Auto-Signaling & National OCC Service",
    version="2.0.0",
    description="National Rail Corridors, NetworkX Auto-Signaling, UIC Capacity, OR-Tools CP-SAT & railML 3.2",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router)
app.include_router(integrations_router)
app.include_router(national_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "railcore-ai-tms", "version": "2.0.0"}