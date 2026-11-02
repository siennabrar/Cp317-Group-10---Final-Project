class ApiError(Exception):
    """An error that should be returned to the client as JSON."""

    def __init__(self, status, message, field=None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.field = field
