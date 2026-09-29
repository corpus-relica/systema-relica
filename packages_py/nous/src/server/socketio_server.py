#!/usr/bin/env python3

"""
Socket.IO Server for NOUS service
Compatible with NestJS Socket.IO clients
"""

import asyncio
import logging
import socketio
from typing import Dict, Any, Optional
import time

logger = logging.getLogger(__name__)


class NOUSSocketIOServer:
    """Socket.IO server for NOUS service"""

    def __init__(self):
        # Create Socket.IO server
        self.sio = socketio.AsyncServer(
            cors_allowed_origins="*", logger=logger, engineio_logger=logger
        )

        # Connected clients
        self.connected_clients: Dict[str, Dict[str, Any]] = {}

        # Message handler registry
        self.message_handlers: Dict[str, Any] = {}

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
