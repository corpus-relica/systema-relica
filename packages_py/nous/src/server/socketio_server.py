#!/usr/bin/env python3

"""
Socket.IO Server for NOUS service
Compatible with NestJS Socket.IO clients
"""

import asyncio
import logging
import socketio
from typing import Dict, Any, Optional, Set
import time

from .. import config
from ..services.embedder import EmbedError, build_embedder
from ..services.resolver.judge import JudgeError, build_judge
from ..services.resolver.verdict import judge_items
from ..services.placer.judge import build_placement_judge_factory
from ..services.placer.run import place_concepts

logger = logging.getLogger(__name__)

# Modelling session proposals (#1170): websocket-contracts NOUSActions.
# SESSION_SUGGEST and NOUSEvents.SESSION_SUGGESTIONS.
SESSION_SUGGEST = "nous.session/suggest"
SESSION_SUGGESTIONS = "nous.session/suggestions"

# Texts → vectors (#962): websocket-contracts NOUSActions.EMBED and
# EMBED_MAX_TEXTS_PER_REQUEST. Change both sides together.
EMBED = "nous.ai/embed"
EMBED_MAX_TEXTS_PER_REQUEST = 256
EMBED_INPUT_TYPES = ("query", "document")

# Resolve's judge (#1309): websocket-contracts NOUSActions.JUDGE,
# RESOLVE_MAX_MENTIONS and RESOLVE_MAX_CANDIDATES. Change both sides together.
JUDGE = "nous.ai/judge"
JUDGE_MAX_ITEMS = 25
JUDGE_MAX_CANDIDATES = 8

# The placer (#1427): websocket-contracts NOUSActions.PLACE,
# SUGGEST_SUPERTYPE_MAX_CONCEPTS, PLACE_MAX_SPINE_ROWS and PLACE_MAX_FOUND.
# Change both sides together.
PLACE = "nous.ai/place"
PLACE_MAX_CONCEPTS = 10
PLACE_MAX_SPINE_ROWS = 60000
PLACE_MAX_FOUND = 40

# The largest message NOUS accepts. engineio's default is 1,000,000 bytes and a
# frame over it CLOSES the socket; 256 texts to embed can pass that.
MAX_HTTP_BUFFER_SIZE = 16 * 1024 * 1024


class NOUSSocketIOServer:
    """Socket.IO server for NOUS service"""

    def __init__(self):
        # Create Socket.IO server
        self.sio = socketio.AsyncServer(
            cors_allowed_origins="*",
            logger=logger,
            engineio_logger=logger,
            max_http_buffer_size=MAX_HTTP_BUFFER_SIZE,
        )

        # Connected clients
        self.connected_clients: Dict[str, Dict[str, Any]] = {}

        # Message handler registry
        self.message_handlers: Dict[str, Any] = {}

        # Suggestion runs answered after their receipt (#1170). Held so the
        # event loop does not drop a running task it only weakly references.
        self._suggestion_tasks: Set[asyncio.Task] = set()

        # Built on the first embed request, and again after a failed build
        # (e.g. the key was missing), so a fixed config needs no restart logic.
        self._embedder_factory = build_embedder
        self._embedder = None
        # The same for resolve's judge (#1309).
        self._judge_factory = build_judge
        self._judge = None
        # The placer's judge factory (#1427), built the same way. It holds the
        # key and the model only: every call builds its spine and judges anew.
        self._placer_factory = build_placement_judge_factory
        self._placer = None

        # Register event handlers
        self.sio.on("connect", self.handle_connect)
        self.sio.on("disconnect", self.handle_disconnect)
        self.sio.on("connect_error", self.handle_connect_error)
        self.sio.on("message", self.handle_message)

        # Register direct event handlers for each message type
        self.sio.on("ping", self.handle_ping_direct)
        self.sio.on("process-chat-input", self.handle_process_chat_input_direct)
        self.sio.on("generate-response", self.handle_generate_response_direct)
        self.sio.on("conjure-definition", self.handle_conjure_definition_direct)
        self.sio.on(SESSION_SUGGEST, self.handle_session_suggest_direct)
        self.sio.on(EMBED, self.handle_embed_direct)
        self.sio.on(JUDGE, self.handle_judge_direct)
        self.sio.on(PLACE, self.handle_place_direct)

        # Register standard handlers for backwards compatibility
        # self.register_handler('ping', self.handle_ping)
        # self.register_handler('process-chat-input', self.handle_process_chat_input)
        # self.register_handler('generate-response', self.handle_generate_response)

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

        # Send connection confirmation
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
        logger.error(f"Connection error for client {sid}: {data}")

    async def handle_message(self, sid: str, data: Dict[str, Any]):
        """Handle incoming messages"""
        # Check if client is still connected
        if sid not in self.connected_clients:
            logger.warning(f"Received message from unknown client {sid}, ignoring")
            return
        
        print("HANDLE THE MESSAGE", sid, data)
        try:
            # Use JSON data directly from TypeScript services
            message_id = data.get("id", "unknown")
            message_type = data.get("type", "unknown")
            action = data.get("action", message_type)
            payload = data.get("payload", {})

            logger.debug(
                f"!!!!!!!!!!!!!!!!!11 Received message from {sid}: type={action}, id={message_id}"
            )

            # Find and execute handler
            if action in self.message_handlers:
                handler = self.message_handlers[action]
                try:
                    result = await handler(payload, sid)

                    # Send success response (JSON for TypeScript services)
                    response = {
                        "id": message_id,
                        "type": "response",
                        "success": True,
                        "data": result,  # Use 'data' instead of 'payload' for consistency
                        "timestamp": int(asyncio.get_event_loop().time() * 1000),
                    }
                    await self.sio.emit("message", response, room=sid)

                except Exception as e:
                    logger.error(f"Handler error for {action}: {e}")
                    # Send error response (JSON for TypeScript services)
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
                # Send error response (JSON for TypeScript services)
                response = {
                    "id": message_id,
                    "type": "response",
                    "success": False,
                    "error": f"No handler for message type: {action}",
                    "timestamp": int(asyncio.get_event_loop().time() * 1000),
                }
                await self.sio.emit("message", response, room=sid)

        except Exception as e:
            logger.error(f"Error handling message from {sid}: {e}")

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
        # Portal-minted correlation id (#987). Portal<->NOUS is a single socket
        # shared by every user, so `sid` cannot identify the asker — this id is
        # the only thing that lets Portal route the answer back to the one
        # client that asked instead of broadcasting it to all of them.
        # Echoed, never interpreted.
        request_id = payload.get("requestId")
        # The caller's own credential (#987 put it on the wire, #988 consumes
        # it). NOUS acts strictly on behalf of the asking user: this JWT is
        # what Portal re-resolves collection scope from, so without it every
        # downstream read returns empty under default-deny rather than failing.
        # Never logged — it is a live user credential.
        jwt = (payload.get("auth") or {}).get("jwt")

        print(f"Extracted from payload - message: '{message}', userId: '{user_id}', context: {context}")

        logger.info(f"Processing chat input from {user_id}: {message}")

        try:
            # Use the async NOUS user input handler if available
            if hasattr(self, "_nous_user_input_handler"):
                # Call the async handler - this will send the final answer via send_final_answer()
                await self._nous_user_input_handler(
                    user_id,
                    context.get("environmentId", 1),
                    message,
                    sid,
                    request_id,
                    jwt,
                )

                # Return simple processing acknowledgment
                return {
                    "response": "Processing your request...",
                    "metadata": {
                        "user_id": user_id,
                        "processed_at": asyncio.get_event_loop().time(),
                        "status": "processing",
                    },
                }
            else:
                # Fallback - emit mock response as event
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
            logger.error(f"Error processing chat input: {e}")
            # Send error via event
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

        logger.info(f"Generating AI response for prompt: {prompt}")

        # TODO: Integrate with actual NOUS AI generation
        # For now, return a mock response
        return {
            "response": f"AI response to: {prompt}",
            "metadata": {
                "generated_at": asyncio.get_event_loop().time(),
                "context": context,
            },
        }

    # Direct event handlers for Socket.IO events
    async def handle_ping_direct(self, sid: str, data=None):
        """Handle direct ping events with acknowledgment"""
        # Check if client is still connected
        if sid not in self.connected_clients:
            logger.warning(f"Direct ping from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}
            
        logger.debug(f"Direct ping from {sid}")
        try:
            result = await self.handle_ping(data or {}, sid)
            return result  # Return directly for acknowledgment
        except Exception as e:
            logger.error(f"Error handling direct ping: {e}")
            return {"error": str(e)}

    async def handle_process_chat_input_direct(self, sid: str, data):
        """Handle direct process-chat-input events - return receipt acknowledgment only"""
        # Check if client is still connected
        if sid not in self.connected_clients:
            logger.warning(f"Direct process-chat-input from unknown client {sid}, ignoring")
            return {"success": False, "message": "Client not connected"}
            
        print(f"Direct process-chat-input from {sid}: {data}")
        logger.debug(f"Direct process-chat-input from {sid}: {data}")
        try:
            # Use JSON data directly from TypeScript services
            payload = data.get("payload", {})
            
            print(f"Decoded payload: {payload}")

            # Process the chat input - this will emit the final answer as an event
            await self.handle_process_chat_input(payload, sid)

            # Return only receipt acknowledgment
            return {
                "success": True,
                "message": "Chat input received and processing",
                "timestamp": asyncio.get_event_loop().time(),
            }
        except Exception as e:
            logger.error(f"Error handling direct process-chat-input: {e}")
            return {
                "success": False,
                "message": f"Error processing chat input: {str(e)}",
                "timestamp": asyncio.get_event_loop().time(),
            }

    async def handle_generate_response_direct(self, sid: str, data):
        """Handle direct generate-response events with acknowledgment"""
        # Check if client is still connected
        if sid not in self.connected_clients:
            logger.warning(f"Direct generate-response from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}
            
        logger.debug(f"Direct generate-response from {sid}: {data}")
        try:
            payload = data.get("payload", data) if isinstance(data, dict) else data
            result = await self.handle_generate_response(payload, sid)
            return result  # Return directly for acknowledgment
        except Exception as e:
            logger.error(f"Error handling direct generate-response: {e}")
            return {"error": str(e)}

    async def handle_conjure_definition_direct(self, sid: str, data):
        """Handle direct conjure-definition events with acknowledgment"""
        # Check if client is still connected
        if sid not in self.connected_clients:
            logger.warning(f"Direct conjure-definition from unknown client {sid}, ignoring")
            return {"error": "Client not connected"}
            
        logger.debug(f"Direct conjure-definition from {sid}: {data}")
        try:
            payload = data.get("payload", data) if isinstance(data, dict) else data
            result = await self.handle_conjure_definition(payload, sid)
            return result  # Return directly for acknowledgment
        except Exception as e:
            logger.error(f"Error handling direct conjure-definition: {e}")
            return {"error": str(e)}

    async def handle_conjure_definition(
        self, payload: Dict[str, Any], sid: str
    ) -> Dict[str, Any]:
        """Handle definition generation requests"""
        supertype_uid = payload.get("supertypeUID")
        new_kind_name = payload.get("newKindName")
        # A supertype the form is still defining (#1111), under supertypeUID.
        new_supertype = payload.get("newSupertype")
        # The caller's credential (#988). Definition generation reads the
        # supertype's hierarchy through Portal, which needs an identity to read
        # as — the read is collection-scoped like every other.
        jwt = (payload.get("auth") or {}).get("jwt")

        if not supertype_uid or not new_kind_name:
            raise ValueError("Both supertypeUID and newKindName are required")

        logger.info(f"Generating definition for {new_kind_name} with supertype {supertype_uid}")

        try:
            # Use the definition generation handler if available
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
            else:
                # Fallback response
                return {
                    "definition": f"A {new_kind_name} is a specialized type that...",
                    "metadata": {
                        "supertypeUID": supertype_uid,
                        "newKindName": new_kind_name,
                        "generated_at": asyncio.get_event_loop().time(),
                        "model_used": "fallback"
                    }
                }
        except Exception as e:
            logger.error(f"Error generating definition: {e}")
            raise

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
        excluded = (payload.get("excluded") if isinstance(payload, dict) else None) or []
        if not isinstance(concepts, list) or not concepts:
            return self._embed_failure("invalid", "A place request needs at least one concept")
        if len(concepts) > PLACE_MAX_CONCEPTS:
            return self._embed_failure("invalid", f"{len(concepts)} concepts is more than the {PLACE_MAX_CONCEPTS} one request may carry")
        if not isinstance(spine, list) or len(spine) > PLACE_MAX_SPINE_ROWS:
            return self._embed_failure("invalid", f"A place request needs a spine of at most {PLACE_MAX_SPINE_ROWS} rows")
        if not isinstance(excluded, list) or any(not isinstance(u, int) for u in excluded):
            return self._embed_failure("invalid", "`excluded` is a list of kind UIDs")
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
                    excluded=excluded,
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
        # The session owner's credential: the run reads the graph as them.
        # Never logged or kept beyond the run.
        jwt = (payload.get("auth") or {}).get("jwt")

        if not request_id or not session_id:
            return self._receipt(False, "A suggestion request needs a requestId and a sessionId")
        if not isinstance(view_model, dict):
            return self._receipt(False, "A suggestion request needs the session's view model")
        if not jwt:
            return self._receipt(False, "Suggestions need an authenticated user session")
        if not hasattr(self, "_session_suggester"):
            return self._receipt(False, "NOUS has no session suggester")

        logger.info(f"Suggesting for session {session_id} (request {request_id})")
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
            # The suggester words its own failures for the person.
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
        if error is not None:
            logger.warning(f"Sent a suggestion error for session {session_id}: {error}")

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
        # Create JSON broadcast event
        broadcast_event = {
            "type": event,
            "data": data,
            "timestamp": int(time.time() * 1000),  # milliseconds
            "source": "nous"
        }
        await self.sio.emit(event, broadcast_event)

    async def send_to_client(self, sid: str, event: str, data: Dict[str, Any]):
        """Send message to specific client"""
        # Create JSON broadcast event
        broadcast_event = {
            "type": event,
            "data": data,
            "timestamp": int(time.time() * 1000),  # milliseconds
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
        logger.error(f"Sent error to client {client_id}: {error}")


# Global server instance
nous_socketio_server = NOUSSocketIOServer()
