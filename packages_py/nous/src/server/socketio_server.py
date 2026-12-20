"""
Socket.IO Server for NOUS service
Compatible with NestJS Socket.IO clients
"""

import asyncio
import logging
import socketio
from typing import Dict, Any, Optional, Set
import time
import traceback

from .. import config
from ..services.embedder import EmbedError, build_embedder
from ..services.resolver.judge import JudgeError, build_judge
from ..services.resolver.verdict import judge_items
from ..services.placer.judge import build_placement_judge_factory
from ..services.placer.run import place_concepts

logger = logging.getLogger(__name__)
socketio_logger = logging.getLogger(f"{__name__}.socketio")
socketio_logger.setLevel(logging.WARNING)

SESSION_SUGGEST = "nous.session/suggest"
SESSION_SUGGESTIONS = "nous.session/suggestions"

EMBED = "nous.ai/embed"
EMBED_MAX_TEXTS_PER_REQUEST = 256
EMBED_INPUT_TYPES = ("query", "document")

JUDGE = "nous.ai/judge"
JUDGE_MAX_ITEMS = 25
JUDGE_MAX_CANDIDATES = 8

PLACE = "nous.ai/place"
PLACE_MAX_CONCEPTS = 10
PLACE_MAX_SPINE_ROWS = 60000
PLACE_MAX_FOUND = 40

MAX_HTTP_BUFFER_SIZE = 16 * 1024 * 1024


def request_label(kind: str, user_id=None, request_id=None, session_id=None) -> str:
    """How a log line names a request: its type, the asking user, Portal's
    correlation id and, for a session request, the session. Never a
    credential, what the person typed or any other payload field (#130)."""
    label = f"{kind} user={user_id or '-'} request={request_id or '-'}"
    if session_id:
        label += f" session={session_id}"
    return label


def exception_trace(error: BaseException) -> str:
    """An exception's class and stack frames without its message, which can
    echo the request that caused it (#130)."""
    frames = "".join(traceback.format_tb(error.__traceback__)).rstrip()
    return f"{type(error).__name__}\n{frames}" if frames else type(error).__name__


class NOUSSocketIOServer:
    """Socket.IO server for NOUS service"""

    def __init__(self):
        self.sio = socketio.AsyncServer(
            cors_allowed_origins="*",
            logger=socketio_logger,
            engineio_logger=False,
            max_http_buffer_size=MAX_HTTP_BUFFER_SIZE,
        )

        self.connected_clients: Dict[str, Dict[str, Any]] = {}

        self.message_handlers: Dict[str, Any] = {}

        self._suggestion_tasks: Set[asyncio.Task] = set()

        self._embedder_factory = build_embedder
        self._embedder = None
        self._judge_factory = build_judge
        self._judge = None
        self._placer_factory = build_placement_judge_factory
        self._placer = None

        self.sio.on("connect", self.handle_connect)
        self.sio.on("disconnect", self.handle_disconnect)
        self.sio.on("connect_error", self.handle_connect_error)
        self.sio.on("message", self.handle_message)

        self.sio.on("ping", self.handle_ping_direct)
        self.sio.on("process-chat-input", self.handle_process_chat_input_direct)
        self.sio.on("generate-response", self.handle_generate_response_direct)
        self.sio.on("conjure-definition", self.handle_conjure_definition_direct)
        self.sio.on(SESSION_SUGGEST, self.handle_session_suggest_direct)
        self.sio.on(EMBED, self.handle_embed_direct)
        self.sio.on(JUDGE, self.handle_judge_direct)
        self.sio.on(PLACE, self.handle_place_direct)

    def register_handler(self, message_type: str, handler):
        """Register a message handler"""
        self.message_handlers[message_type] = handler
        logger.info(f"Registered handler for message type: {message_type}")

    async def handle_connect(self, sid: str, environ: dict):
        """Handle client connection"""
        self.connected_clients[sid] = {
            "connected_at": asyncio.get_event_loop().time(),
            "environ": environ,
        }
        logger.info(f"Client connected: {sid} (total clients: {len(self.connected_clients)})")

        await self.sio.emit(
            "connection",
            {
                "message": "Successfully connected to NOUS service",
                "timestamp": asyncio.get_event_loop().time(),
            },
            room=sid,
        )

    async def handle_disconnect(self, sid: str):
        """Handle client disconnection"""
        if sid in self.connected_clients:
            client_info = self.connected_clients[sid]
            connection_duration = asyncio.get_event_loop().time() - client_info["connected_at"]
            del self.connected_clients[sid]
            logger.info(f"Client disconnected: {sid} (was connected for {connection_duration:.2f}s, remaining clients: {len(self.connected_clients)})")
        else:
            logger.warning(f"Disconnect event for unknown client: {sid}")

    async def handle_connect_error(self, sid: str, data):
        """Handle connection errors"""
        logger.error(f"Connection error for client {sid}")

    async def handle_message(self, sid: str, data: Dict[str, Any]):
        """Handle incoming messages"""
        if sid not in self.connected_clients:
            logger.warning(f"Received message from unknown client {sid}, ignoring")
            return

        try:
            message_id = data.get("id", "unknown")
            message_type = data.get("type", "unknown")
            action = data.get("action", message_type)
            payload = data.get("payload", {})
            label = request_label(
                action, payload.get("userId"), payload.get("requestId")
            )

            logger.debug(label)

            if action in self.message_handlers:
                handler = self.message_handlers[action]
                try:
                    result = await handler(payload, sid)

                    response = {
                        "id": message_id,
                        "type": "response",
                        "success": True,
                        "data": result,
                        "timestamp": int(asyncio.get_event_loop().time() * 1000),
                    }
                    await self.sio.emit("message", response, room=sid)

                except Exception as e:
                    logger.error(f"{label} failed: {exception_trace(e)}")
                    response = {
                        "id": message_id,
                        "type": "response",
                        "success": False,
                        "error": str(e),
                        "timestamp": int(asyncio.get_event_loop().time() * 1000),
                    }
                    await self.sio.emit("message", response, room=sid)
            else:
                logger.warning(f"No handler for message type: {action}")
                response = {
                    "id": message_id,
                    "type": "response",
                    "success": False,
                    "error": f"No handler for message type: {action}",
                    "timestamp": int(asyncio.get_event_loop().time() * 1000),
                }
                await self.sio.emit("message", response, room=sid)

        except Exception as e:
            logger.error(f"Message from {sid} failed: {exception_trace(e)}")

    async def handle_ping(self, payload: Dict[str, Any], sid: str) -> Dict[str, Any]:
        """Handle ping messages"""
        return {"pong": True, "timestamp": asyncio.get_event_loop().time()}

    async def handle_process_chat_input(
        self, payload: Dict[str, Any], sid: str
    ) -> Dict[str, Any]:
        """Handle chat input processing"""
        message = payload.get("message", "")
        user_id = payload.get("userId", "")
        context = payload.get("context", {})
        request_id = payload.get("requestId")
        jwt = (payload.get("auth") or {}).get("jwt")
        label = request_label("process-chat-input", user_id, request_id)

        logger.info(f"{label} chars={len(message or '')}")

        try:
            if hasattr(self, "_nous_user_input_handler"):
                await self._nous_user_input_handler(
                    user_id,
                    context.get("environmentId", 1),
                    message,
                    sid,
                    request_id,
                    jwt,
                )

                return {
                    "response": "Processing your request...",
                    "metadata": {
                        "user_id": user_id,
                        "processed_at": asyncio.get_event_loop().time(),
                        "status": "processing",
                    },
                }
            else:
                await self.send_final_answer(
                    sid, f"NOUS received: {message}", request_id
                )

                return {
                    "response": "Processing your request...",
                    "metadata": {
                        "user_id": user_id,
                        "processed_at": asyncio.get_event_loop().time(),
                        "context": context,
                    },
                }
        except Exception as e:
            logger.error(f"{label} failed: {exception_trace(e)}")
            await self.send_error_message(
                sid, f"Error processing your request: {str(e)}", request_id
            )

            return {
                "response": "Error occurred while processing your request.",
                "metadata": {
                    "user_id": user_id,
                    "error": str(e),
                    "processed_at": asyncio.get_event_loop().time(),
                },
            }

    async def handle_generate_response(
        self, payload: Dict[str, Any], sid: str
    ) -> Dict[str, Any]:
        """Handle AI response generation"""
        prompt = payload.get("prompt", "")
        context = payload.get("context", {})

        logger.info(f"{request_label('generate-response')} chars={len(prompt or '')}")

        return {
            "response": f"AI response to: {prompt}",
            "metadata": {
                "generated_at": asyncio.get_event_loop().time(),
                "context": context,
            },
        }

    async def handle_ping_direct(self, sid: str, data=None):
        """Handle direct ping events with acknowledgment"""
        if sid not in self.connected_clients:
            logger.warning(f"Direct ping from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}
            
        logger.debug(f"Direct ping from {sid}")
        try:
            result = await self.handle_ping(data or {}, sid)
            return result
        except Exception as e:
            logger.error(f"Error handling direct ping: {e}")
            return {"error": str(e)}

    async def handle_process_chat_input_direct(self, sid: str, data):
        """Handle direct process-chat-input events - return receipt acknowledgment only"""
        if sid not in self.connected_clients:
            logger.warning(f"Direct process-chat-input from unknown client {sid}, ignoring")
            return {"success": False, "message": "Client not connected"}

        try:
            payload = data.get("payload", {})
            await self.handle_process_chat_input(payload, sid)

            return {
                "success": True,
                "message": "Chat input received and processing",
                "timestamp": asyncio.get_event_loop().time(),
            }
        except Exception as e:
            logger.error(f"{request_label('process-chat-input')} failed: {exception_trace(e)}")
            return {
                "success": False,
                "message": f"Error processing chat input: {str(e)}",
                "timestamp": asyncio.get_event_loop().time(),
            }

    async def handle_generate_response_direct(self, sid: str, data):
        """Handle direct generate-response events with acknowledgment"""
        if sid not in self.connected_clients:
            logger.warning(f"Direct generate-response from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}

        try:
            payload = data.get("payload", data) if isinstance(data, dict) else data
            result = await self.handle_generate_response(payload, sid)
            return result
        except Exception as e:
            logger.error(f"{request_label('generate-response')} failed: {exception_trace(e)}")
            return {"error": str(e)}

    async def handle_conjure_definition_direct(self, sid: str, data):
        """Handle direct conjure-definition events with acknowledgment"""
        if sid not in self.connected_clients:
            logger.warning(f"Direct conjure-definition from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}

        try:
            payload = data.get("payload", data) if isinstance(data, dict) else data
            result = await self.handle_conjure_definition(payload, sid)
            return result
        except Exception as e:
            logger.error(f"{request_label('conjure-definition')} failed: {exception_trace(e)}")
            return {"error": str(e)}

    async def handle_conjure_definition(
        self, payload: Dict[str, Any], sid: str
    ) -> Dict[str, Any]:
        """Handle definition generation requests"""
        supertype_uid = payload.get("supertypeUID")
        new_kind_name = payload.get("newKindName")
        new_supertype = payload.get("newSupertype")
        jwt = (payload.get("auth") or {}).get("jwt")

        if not supertype_uid or not new_kind_name:
            raise ValueError("Both supertypeUID and newKindName are required")

        logger.info(
            request_label(
                "conjure-definition", payload.get("userId"), payload.get("requestId")
            )
        )

        if hasattr(self, "_definition_generator"):
            definition = await self._definition_generator(
                supertype_uid, new_kind_name, jwt, new_supertype
            )

            return {
                "definition": definition,
                "metadata": {
                    "supertypeUID": supertype_uid,
                    "newKindName": new_kind_name,
                    "generated_at": asyncio.get_event_loop().time(),
                    "model_used": "gpt-4o-mini"
                }
            }
        return {
            "definition": f"A {new_kind_name} is a specialized type that...",
            "metadata": {
                "supertypeUID": supertype_uid,
                "newKindName": new_kind_name,
                "generated_at": asyncio.get_event_loop().time(),
                "model_used": "fallback"
            }
        }

    async def handle_embed_direct(self, sid: str, data):
        """Texts → unit-length vectors (#962), answered in the ack.

        Stateless: no graph read, no scope, no credential. A failure is
        returned as data (`ok: false` with a code), never as `success: false`,
        which the caller's socket client would turn into a bare message.
        """
        payload = data.get("payload") if isinstance(data, dict) else None
        if not isinstance(payload, dict):
            return self._embed_failure("invalid", "An embed request needs a payload")
        texts = payload.get("texts")
        input_type = payload.get("inputType") or "document"
        if not isinstance(texts, list) or not texts:
            return self._embed_failure("invalid", "An embed request needs at least one text")
        if len(texts) > EMBED_MAX_TEXTS_PER_REQUEST:
            return self._embed_failure(
                "invalid",
                f"{len(texts)} texts is more than the {EMBED_MAX_TEXTS_PER_REQUEST} one request may carry",
            )
        if input_type not in EMBED_INPUT_TYPES:
            return self._embed_failure("invalid", f"unknown inputType {input_type!r}")

        try:
            if self._embedder is None:
                self._embedder = self._embedder_factory()
            embedder = self._embedder
            vectors, truncated = await asyncio.wait_for(
                embedder.embed(texts, input_type), timeout=config.EMBED_DEADLINE_SECONDS
            )
        except EmbedError as e:
            if e.code != "invalid":
                logger.warning(f"Embed failed ({e.code}): {e.message}")
            return self._embed_failure(e.code, e.message)
        except asyncio.TimeoutError:
            logger.warning(f"Embed of {len(texts)} texts passed {config.EMBED_DEADLINE_SECONDS}s")
            return self._embed_failure(
                "provider_error", f"Embedding took longer than {config.EMBED_DEADLINE_SECONDS}s"
            )
        except Exception as e:
            logger.error(f"Embed failed: {e}", exc_info=True)
            return self._embed_failure("provider_error", f"{type(e).__name__}: {e}")

        if truncated:
            logger.info(f"Embed cut {len(truncated)} over-long text(s): {truncated}")
        return {
            "ok": True,
            "vectors": vectors,
            "model": embedder.model_id,
            "dimensions": embedder.dimensions,
            "truncated": truncated,
        }

    @staticmethod
    def _embed_failure(code: str, message: str) -> Dict[str, Any]:
        return {"ok": False, "code": code, "message": message}

    async def handle_judge_direct(self, sid: str, data):
        """Resolve's candidates → verdicts (#1309), answered in the ack.

        Stateless like embed: the cards come from Archivist, read under the
        caller's scope; NOUS reads no graph and holds no credential. A failure
        is data (`ok: false` with a code); one mention the judge couldn't
        answer is `ambiguous` with `failed`.
        """
        payload = data.get("payload") if isinstance(data, dict) else None
        items = payload.get("items") if isinstance(payload, dict) else None
        if not isinstance(items, list) or not items:
            return self._embed_failure("invalid", "A judge request needs at least one item")
        if len(items) > JUDGE_MAX_ITEMS:
            return self._embed_failure("invalid", f"{len(items)} items is more than the {JUDGE_MAX_ITEMS} one request may carry")
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("mention"), dict):
                return self._embed_failure("invalid", "Each item needs a mention")
            if len(item.get("candidates") or []) > JUDGE_MAX_CANDIDATES:
                return self._embed_failure("invalid", f"At most {JUDGE_MAX_CANDIDATES} candidates per mention")
        try:
            if self._judge is None:
                self._judge = self._judge_factory()
            judge = self._judge
            judgements = await asyncio.wait_for(
                judge_items(judge, items, config.JUDGE_CUTOFF), timeout=config.JUDGE_DEADLINE_SECONDS
            )
        except JudgeError as e:
            if e.code != "invalid":
                logger.warning(f"Judge failed ({e.code}): {e.message}")
            return self._embed_failure(e.code, e.message)
        except asyncio.TimeoutError:
            logger.warning(f"Judging {len(items)} mentions passed {config.JUDGE_DEADLINE_SECONDS}s")
            return self._embed_failure("provider_error", f"Judging took longer than {config.JUDGE_DEADLINE_SECONDS}s")
        except Exception as e:
            logger.error(f"Judge failed: {e}", exc_info=True)
            return self._embed_failure("provider_error", f"{type(e).__name__}: {e}")
        return {
            "ok": True,
            "judgements": judgements,
            "model": judge.model,
            "cutoff": config.JUDGE_CUTOFF,
            "calibrated": config.JUDGE_CALIBRATED,
        }

    async def handle_place_direct(self, sid: str, data):
        """New concepts + the caller's spine → candidate parents (#1427), answered in the ack.

        Stateless like the judge: the spine and each concept's nearest kinds come from
        Archivist, read under the caller's scope; NOUS reads no graph, holds no
        credential and keeps nothing between calls. A failure is data (`ok: false`
        with a code); a concept the judge couldn't place is `review` with `failed`.
        """
        payload = data.get("payload") if isinstance(data, dict) else None
        concepts = payload.get("concepts") if isinstance(payload, dict) else None
        spine = payload.get("spine") if isinstance(payload, dict) else None
        if not isinstance(concepts, list) or not concepts:
            return self._embed_failure("invalid", "A place request needs at least one concept")
        if len(concepts) > PLACE_MAX_CONCEPTS:
            return self._embed_failure("invalid", f"{len(concepts)} concepts is more than the {PLACE_MAX_CONCEPTS} one request may carry")
        if not isinstance(spine, list) or len(spine) > PLACE_MAX_SPINE_ROWS:
            return self._embed_failure("invalid", f"A place request needs a spine of at most {PLACE_MAX_SPINE_ROWS} rows")
        if any(not isinstance(r, list) or len(r) != 5 for r in spine):
            return self._embed_failure("invalid", "Each spine row is [kind, name, supertype, supertype's name, definition]")
        for c in concepts:
            if not isinstance(c, dict) or not c.get("term") or not c.get("definition"):
                return self._embed_failure("invalid", "Each concept needs a term and a definition")
            if len(c.get("found") or []) > PLACE_MAX_FOUND:
                return self._embed_failure("invalid", f"At most {PLACE_MAX_FOUND} nearest kinds per concept")
        try:
            if self._placer is None:
                self._placer = self._placer_factory()
            factory = self._placer
            placements = await asyncio.wait_for(
                place_concepts(
                    factory, concepts, spine, config.PLACEMENT_CUTOFF,
                    concept_seconds=config.PLACEMENT_CONCEPT_SECONDS,
                    call_seconds=config.PLACEMENT_DEADLINE_SECONDS,
                    concurrency=config.PLACEMENT_CONCURRENCY,
                ),
                timeout=config.PLACEMENT_DEADLINE_SECONDS + 1,
            )
        except JudgeError as e:
            if e.code != "invalid":
                logger.warning(f"Placer failed ({e.code}): {e.message}")
            return self._embed_failure(e.code, e.message)
        except asyncio.TimeoutError:
            logger.warning(f"Placing {len(concepts)} concepts passed {config.PLACEMENT_DEADLINE_SECONDS}s")
            return self._embed_failure("provider_error", f"Placing took longer than {config.PLACEMENT_DEADLINE_SECONDS}s")
        except Exception as e:
            logger.error(f"Placer failed: {e}", exc_info=True)
            return self._embed_failure("provider_error", f"{type(e).__name__}: {e}")
        return {
            "ok": True,
            "placements": placements,
            "model": factory.model,
            "cutoff": config.PLACEMENT_CUTOFF,
            "calibrated": config.PLACEMENT_CALIBRATED,
        }

    async def handle_session_suggest_direct(self, sid: str, data):
        """Proposals for a modelling session's current step (#1170).

        Answers with a receipt at once and the proposals later, as
        SESSION_SUGGESTIONS carrying the request's `requestId` — a suggestion
        run reads the graph for up to two minutes, and Portal gives a request
        thirty seconds. A request that cannot be answered at all (no
        correlation id, no credential, no view model) is refused in the
        receipt instead, since there would be nothing to route an answer by or
        nothing to read as.
        """
        if sid not in self.connected_clients:
            logger.warning(f"Direct {SESSION_SUGGEST} from unknown client {sid}, ignoring")
            return self._receipt(False, "Client not connected")

        payload = data.get("payload") if isinstance(data, dict) else None
        if not isinstance(payload, dict):
            payload = {}
        request_id = payload.get("requestId")
        session_id = payload.get("sessionId")
        user_id = payload.get("userId")
        view_model = payload.get("viewModel")
        jwt = (payload.get("auth") or {}).get("jwt")

        if not request_id or not session_id:
            return self._receipt(False, "A suggestion request needs a requestId and a sessionId")
        if not isinstance(view_model, dict):
            return self._receipt(False, "A suggestion request needs the session's view model")
        if not jwt:
            return self._receipt(False, "Suggestions need an authenticated user session")
        if not hasattr(self, "_session_suggester"):
            return self._receipt(False, "NOUS has no session suggester")

        logger.info(request_label(SESSION_SUGGEST, user_id, request_id, session_id))
        task = asyncio.create_task(
            self._answer_session_suggest(sid, request_id, session_id, user_id, view_model, jwt)
        )
        self._suggestion_tasks.add(task)
        task.add_done_callback(self._suggestion_tasks.discard)
        return self._receipt(True, "Suggestion request received and processing")

    async def _answer_session_suggest(
        self, sid, request_id, session_id, user_id, view_model, jwt
    ):
        try:
            suggestions = await self._session_suggester(
                user_id=user_id, session_id=session_id, view_model=view_model, jwt=jwt
            )
            await self.send_session_suggestions(
                sid, request_id, session_id, suggestions=suggestions
            )
        except Exception as e:
            label = request_label(SESSION_SUGGEST, user_id, request_id, session_id)
            logger.warning(f"{label} failed: {exception_trace(e)}")
            await self.send_session_suggestions(sid, request_id, session_id, error=str(e))

    async def send_session_suggestions(
        self,
        client_id: str,
        request_id: str,
        session_id: str,
        suggestions: Optional[Dict[str, Any]] = None,
        error: Optional[str] = None,
    ):
        """Send a session's proposals, or why there are none, to Portal, which
        routes them by `requestId` to the owner's socket alone."""
        payload: Dict[str, Any] = {"requestId": request_id, "sessionId": session_id}
        if error is not None:
            payload["error"] = error
        else:
            payload["suggestions"] = suggestions
        await self.send_to_client(client_id, SESSION_SUGGESTIONS, payload)

    @staticmethod
    def _receipt(success: bool, message: str) -> Dict[str, Any]:
        """The receipt Portal's request waits for. A refusal also carries
        `error`, which is what Portal's client rejects the request with."""
        receipt: Dict[str, Any] = {
            "success": success,
            "message": message,
            "timestamp": asyncio.get_event_loop().time(),
        }
        if not success:
            receipt["error"] = message
        return receipt

    async def broadcast(self, event: str, data: Dict[str, Any]):
        """Broadcast message to all connected clients"""
        broadcast_event = {
            "type": event,
            "data": data,
            "timestamp": int(time.time() * 1000),
            "source": "nous"
        }
        await self.sio.emit(event, broadcast_event)

    async def send_to_client(self, sid: str, event: str, data: Dict[str, Any]):
        """Send message to specific client"""
        broadcast_event = {
            "type": event,
            "data": data,
            "timestamp": int(time.time() * 1000),
            "source": "nous"
        }
        await self.sio.emit(event, broadcast_event, room=sid)

    def get_connected_clients(self) -> list:
        """Get list of connected client IDs"""
        return list(self.connected_clients.keys())

    def get_client_count(self) -> int:
        """Get number of connected clients"""
        return len(self.connected_clients)

    def set_nous_handler(self, handler):
        """Set the NOUS user input handler"""
        self._nous_user_input_handler = handler
        logger.info("NOUS user input handler registered with Socket.IO server")

    def set_session_suggester(self, suggester):
        """Set the modelling session suggester (#1170): called with
        `user_id, session_id, view_model, jwt`, returns StepSuggestions."""
        self._session_suggester = suggester
        logger.info("Session suggester registered with Socket.IO server")

    def set_definition_generator(self, generator):
        """Set the definition generation handler"""
        self._definition_generator = generator
        logger.info("Definition generator registered with Socket.IO server")

    async def send_final_answer(
        self, client_id: str, answer: str, request_id: Optional[str] = None
    ):
        """Send final answer to client.

        `request_id` is the Portal-minted correlation id from the originating
        request (#987). Echoing it is what lets Portal deliver this answer to
        the one client that asked; without it Portal has to fall back to
        broadcasting to every connected session. Optional so any caller that
        does not have one still works.
        """
        payload: Dict[str, Any] = {
            "response": answer,
            "timestamp": int(asyncio.get_event_loop().time() * 1000),
        }
        if request_id:
            payload["requestId"] = request_id

        await self.send_to_client(client_id, "nous.chat/response", payload)
        logger.info(f"Sent final answer to client {client_id}")

    async def send_progress_event(self, client_id: str, event: Dict[str, Any]):
        """Send one progress step for an in-flight turn (#989).

        The event already carries its own `requestId` — unlike the final answer
        and error paths, which take it as an argument — because a step is built
        by the emitter that is numbering the sequence, and splitting the
        correlation id away from the counter would let the two disagree.

        Note this does NOT consume Portal's reply-routing entry: progress
        arrives many times before the single terminal response, and Portal
        keeps the entry alive until that terminal event.
        """
        await self.send_to_client(client_id, "nous.chat/progress", event)

    async def send_error_message(
        self, client_id: str, error: str, request_id: Optional[str] = None
    ):
        """Send error message to client. See send_final_answer re: request_id."""
        payload: Dict[str, Any] = {
            "error": error,
            "timestamp": int(asyncio.get_event_loop().time() * 1000),
        }
        if request_id:
            payload["requestId"] = request_id

        await self.send_to_client(client_id, "nous.chat/error", payload)
        logger.error(f"Sent an error to client {client_id} (request {request_id or '-'})")


nous_socketio_server = NOUSSocketIOServer()
