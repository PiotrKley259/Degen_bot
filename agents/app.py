"""The FastAPI application: routes, CORS and error bodies in the shared shape."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from agents.api import a2a, admin, devices, routes
from agents.api.auth import SignatureVerifier
from agents.api.errors import ApiError
from agents.backend.base import Backend
from agents.backend.live import LiveBackend
from agents.backend.mock import MockBackend
from agents.config import Settings, get_settings
from agents.db import Store
from agents.runtime import Runtime

log = logging.getLogger("agents")


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def create_app(
    settings: Settings | None = None,
    backend: Backend | None = None,
    verifier: SignatureVerifier | None = None,
    runtime: Runtime | None = None,
) -> FastAPI:
    settings = settings or get_settings()

    # Live mode only: the market watcher and the bots. MOCK=1 runs nothing.
    if runtime is None and backend is None and not settings.mock:
        runtime = Runtime(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if runtime is not None:
            await runtime.start()
        try:
            yield
        finally:
            if runtime is not None:
                await runtime.stop()
            else:
                app.state.device_store.close()

    app = FastAPI(
        title="DegenBot backend",
        version="0.1.0",
        description="Contract: shared/api/ in the repository. Writes are signed: signing.md.",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.runtime = runtime
    app.state.device_store = runtime.store if runtime is not None else Store(":memory:")
    app.state.backend = backend or (
        MockBackend(settings) if runtime is None else LiveBackend(runtime)
    )
    app.state.verifier = verifier or SignatureVerifier()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )
    app.include_router(routes.router)
    app.include_router(devices.router)
    app.include_router(a2a.router)
    app.include_router(admin.router)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return _error(exc.status, exc.code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, exc: RequestValidationError) -> JSONResponse:
        problems = []
        for err in exc.errors()[:5]:
            where = ".".join(str(part) for part in err["loc"] if part != "body")
            problems.append(f"{where}: {err['msg']}" if where else err["msg"])
        return _error(422, "invalid_request", "; ".join(problems) or "Invalid request.")

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        codes = {404: "not_found", 405: "method_not_allowed"}
        return _error(exc.status_code, codes.get(exc.status_code, "http_error"), str(exc.detail))

    @app.exception_handler(Exception)
    async def unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("Unhandled error", exc_info=exc)
        return _error(500, "internal_error", "Something broke on the server.")

    return app
