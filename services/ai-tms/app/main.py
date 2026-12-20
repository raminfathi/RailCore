from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ai_lab_routes import ai_lab_router
from app.api.national_routes import national_router
from app.api.routes import router as v1_router
from app.integrations.routes import integrations_router

app = FastAPI(
    title="RailCore AI-TMS, Safe-RL Lab & National OCC Service",
    version="2.0.1",
    description="Safe-RL Dispatching, OR-Tools CP-SAT, ATO Eco-Driving, Point Machine AI Diagnostics & National Rail Corridors",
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
app.include_router(ai_lab_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "railcore-ai-tms", "version": "2.0.1"}