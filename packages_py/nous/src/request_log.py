"""How NOUS names a request in its logs (#130).

Every request Portal forwards carries the asking user's access token, and a
chat request carries what the person typed; under PM2 or Docker whatever NOUS
logs is kept. So a log line names a request only by these, and an exception
only by its class and stack frames.
"""

import traceback


def request_label(kind: str, user_id=None, request_id=None, session_id=None) -> str:
    """A request's type, the asking user, Portal's correlation id and, for a
    session request, the session. Never a credential, what the person typed or
    any other payload field."""
    label = f"{kind} user={user_id or '-'} request={request_id or '-'}"
    if session_id:
        label += f" session={session_id}"
    return label


def exception_trace(error: BaseException) -> str:
    """An exception's class and stack frames without its message, which can
    echo the request that caused it."""
    frames = "".join(traceback.format_tb(error.__traceback__)).rstrip()
    return f"{type(error).__name__}\n{frames}" if frames else type(error).__name__
