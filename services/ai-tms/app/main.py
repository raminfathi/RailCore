from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as v1_router
from app.integrations.routes import integrations_router

app = FastAPI(
    title="RailCore AI-TMS, Auto-Signaling & railML Service",
    version="1.0.0",
    description="NetworkX Auto-Signaling, UIC Capacity, OR-Tools CP-SAT TMS, railML 3.2 & RailGuard/RailSight Bridges",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router)
app.include_router(integrations_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "railcore-ai-tms", "version": "1.0.0"}