"""Transport error types.

These exist so callers can tell apart "Portal is down" from "your credential is
bad" from "you can see nothing". The third one matters most: under
collection-scoping default-deny an unscoped read SUCCEEDS and returns an empty
array, so an empty scope must be raised rather than carried forward — otherwise
every downstream tool reports "no results" and looks like a data problem.
"""


class PortalError(Exception):
    """Base for every Portal transport failure."""


class PortalUnavailableError(PortalError):
    """Portal could not be reached.

    Expected at startup: Portal starts AFTER NOUS in the documented service
    order, so the first connection attempts legitimately fail.
    """


class PortalAuthError(PortalError):
    """Portal rejected the credential, or none was supplied."""


class PortalScopeError(PortalError):
    """Authentication succeeded but the session can see no collections.

    Guest sessions resolve to an empty `visibleCollections` by design (guest
    JWTs are setup-only). Proceeding would produce a session whose every read
    returns `[]` — indistinguishable from a graph with nothing in it.
    """


class PortalRequestError(PortalError):
    """Portal accepted the request and answered with a failure.

    Carries the status and Portal's own message: interpreter errors come back
    as HTTP 422 with `{statusCode, message, entityUid, methodName}`, which is
    actionable and must not be flattened into a generic string.
    """

    def __init__(self, message: str, status: int = None, detail=None):
        super().__init__(message)
        self.status = status
        self.detail = detail
