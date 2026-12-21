from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import asyncio
from app.config import settings
from app.database import init_db, close_db
from app import models  # noqa: F401
from app.auth import router as auth_router
from app.projects import router as projects_router
from app.compile import router as compile_router
from app.rabbitmq import start_consumer
from app.ws import router as ws_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"Starting {settings.PROJECT_NAME} in {settings.ENVIRONMENT} mode")
    await init_db()
    print("Database initialized")
    consumer_task = asyncio.create_task(start_consumer())
    yield
    print("Shutting down...")
    consumer_task.cancel()
    await close_db()
    print("Database connection closed")


app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Online Arduino Compiler API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(projects_router)
app.include_router(compile_router)
app.include_router(ws_router)


@app.get("/")
async def root():
    return {
        "message": "Arduino Cloud Compiler API",
        "version": "1.0.0",
        "docs": "/docs",
    }


@app.get("/health")
async def health_check():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        host=settings.API_HOST,
        port=settings.API_PORT,
        reload=settings.ENVIRONMENT == "development",
    )