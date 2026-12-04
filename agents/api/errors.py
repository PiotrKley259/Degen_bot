"""One error type for the API; app.py turns it into the shared Error body."""


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def not_found(what: str) -> ApiError:
    return ApiError(404, "not_found", what)


def not_ready(feature: str) -> ApiError:
    return ApiError(503, "not_ready", f"{feature} is not built yet. Run with MOCK=1 for fake data.")
