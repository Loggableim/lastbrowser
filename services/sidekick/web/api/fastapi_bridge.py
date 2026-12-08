"""Run the transitional WebUI route module inside FastAPI.

``web.api.routes`` predates FastAPI and uses the small subset of the
``BaseHTTPRequestHandler`` interface implemented below.  Keeping that route
logic in-process lets the WebUI use one ASGI server while endpoints are moved
to native FastAPI handlers incrementally.  In particular, it removes the
random-port HTTP child process that previously proxied unmatched API routes.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import io
import json
import logging
import os
import queue
import sys
import threading
import time
import traceback
import uuid
from email.message import Message
from typing import Any, AsyncIterator, Callable
from urllib.parse import urlparse

from fastapi import Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.requests import ClientDisconnect


_END = object()
_HEADER_WAIT_SECONDS = 20.0
# Cold OpenCode catalog discovery can exceed the general bridge budget.
# A shorter test override of _HEADER_WAIT_SECONDS still wins.
_CHAT_START_HEADER_WAIT_SECONDS = 45.0
_CHAT_START_BRIDGE_DIAGNOSTIC_INTERVAL_SECONDS = 5.0
_RUNTIME_INIT_LOCK = threading.Lock()
_RUNTIME_STATE_DIR: str | None = None


def _chat_transport_trace(trace: int | None, stage: str, **fields: int | str | bool) -> None:
    if trace is None or os.environ.get("LASTBROWSER_DEBUG_CHAT_TRANSPORT") != "1":
        return
    # This opt-in diagnostic deliberately accepts only counters and static
    # labels. Never include request targets, identifiers, or stream payloads.
    print(
        "[CHAT-TRANSPORT] " + json.dumps(
            {"layer": "backend", "trace": trace, "stage": stage, **fields},
            separators=(",", ":"),
        ),
        file=sys.stderr,
        flush=True,
    )


class _ChatStartBridgeDiagnostics:
    """Log only static phase names and elapsed time while chat-start headers are pending."""

    def __init__(self) -> None:
        self.request_id = uuid.uuid4().hex[:10]
        self.started = time.monotonic()
        self.phase_started = self.started
        self.phase = "bridge_queued"
        self._lock = threading.Lock()
        self._finished = False
        self._timer: threading.Timer | None = None
        self._schedule_locked()

    def _schedule_locked(self) -> None:
        timer = threading.Timer(_CHAT_START_BRIDGE_DIAGNOSTIC_INTERVAL_SECONDS, self._emit)
        timer.daemon = True
        self._timer = timer
        timer.start()

    def _emit(self) -> None:
        with self._lock:
            if self._finished:
                return
            now = time.monotonic()
            record = {
                "request_id": self.request_id,
                "phase": self.phase,
                "elapsed_ms": round((now - self.started) * 1000, 1),
                "phase_ms": round((now - self.phase_started) * 1000, 1),
            }
            self._schedule_locked()
        logging.getLogger(__name__).warning(
            "Slow chat-start bridge before response headers: %s",
            json.dumps(record, sort_keys=True),
        )

    def stage(self, phase: str) -> None:
        with self._lock:
            if self._finished:
                return
            self.phase = phase
            self.phase_started = time.monotonic()

    def finish(self) -> None:
        with self._lock:
            if self._finished:
                return
            self._finished = True
            timer = self._timer
        if timer is not None:
            timer.cancel()

# Bounded worker pool for the legacy route bridge.
#
# Every unmatched API request used to spawn its own daemon thread, so a burst
# of requests created an unbounded number of threads (each one running the
# legacy route module). Requests now run on a bounded pool.
#
# SSE endpoints are excluded: a stream handler holds its thread for the whole
# lifetime of the connection (it only returns after ``wfile.finish()``), so
# putting them on a shared pool would let a handful of open streams starve
# every normal request. They keep a dedicated thread each.
_BRIDGE_POOL_MAX_WORKERS = 16
# Generous queue: the pool absorbs bursts, and 503 only fires when the backlog
# is far beyond anything a single dashboard produces.
_BRIDGE_POOL_QUEUE_LIMIT = 256
_bridge_pool: "concurrent.futures.ThreadPoolExecutor | None" = None
_bridge_pool_lock = threading.Lock()
_bridge_pool_pending = 0
_bridge_pool_pending_lock = threading.Lock()

# Interactive chat-start requests get an isolated, smaller bounded pool. The
# generic compatibility pool also carries slow background/settings routes; a
# backlog there must not make the chat composer wait for the bridge header
# timeout. Keep this pool independently bounded so reserving capacity cannot
# turn into unbounded thread creation.
_CHAT_START_POOL_MAX_WORKERS = 4
_CHAT_START_POOL_PENDING_LIMIT = 16
_chat_start_pool: "concurrent.futures.ThreadPoolExecutor | None" = None
_chat_start_pool_lock = threading.Lock()
_chat_start_pool_pending_lock = threading.Lock()
_chat_start_pool_pending = 0

# Mirrors ``cli.web_server._STREAMING_EXACT_PATHS`` / ``_STREAMING_PREFIXES``.
# Duplicated on purpose: ``cli.web_server`` imports this module at import time,
# so importing it back would be circular. A test asserts the two lists agree.
_STREAMING_BRIDGE_PATHS: frozenset[str] = frozenset({
    "/api/chat/stream",
    "/api/terminal/stream",
    "/api/sessions/gateway/stream",
    "/api/approval/stream",
    "/api/clarify/stream",
    "/api/browser/events",
    "/api/nova/events",
    "/api/gmail/ai/summary/stream",
    "/api/kanban/events/stream",
    "/api/swarm/runs/events/stream",
    "/api/subagents/events/stream",
})
_STREAMING_BRIDGE_PREFIXES: tuple[str, ...] = (
    "/api/agents/workspace/stream/",
)


def _is_streaming_bridge_path(path: str) -> bool:
    """True for long-lived SSE paths that must not occupy a pool worker."""
    clean = str(path or "").split("?", 1)[0].rstrip("/")
    return clean in _STREAMING_BRIDGE_PATHS or any(
        clean.startswith(prefix) for prefix in _STREAMING_BRIDGE_PREFIXES
    )


def _header_wait_seconds(method: str, path: str) -> float:
    clean = str(path or "").split("?", 1)[0].rstrip("/")
    interactive = _is_chat_start_path(method, path) or (method.upper() == "POST" and clean in {"/api/quickchat/start", "/api/session/new"})
    if interactive and _HEADER_WAIT_SECONDS >= 20.0:
        return _CHAT_START_HEADER_WAIT_SECONDS
    return _HEADER_WAIT_SECONDS


def _is_chat_start_path(method: str, path: str) -> bool:
    """True for the latency-sensitive interactive chat-start request."""
    clean = str(path or "").split("?", 1)[0].rstrip("/")
    return method.upper() == "POST" and clean == "/api/chat/start"


def _get_bridge_pool() -> "concurrent.futures.ThreadPoolExecutor":
    global _bridge_pool
    if _bridge_pool is None:
        with _bridge_pool_lock:
            if _bridge_pool is None:
                _bridge_pool = concurrent.futures.ThreadPoolExecutor(
                    max_workers=_BRIDGE_POOL_MAX_WORKERS,
                    thread_name_prefix="api-bridge",
                )
    return _bridge_pool


def _get_chat_start_pool() -> "concurrent.futures.ThreadPoolExecutor":
    global _chat_start_pool
    if _chat_start_pool is None:
        with _chat_start_pool_lock:
            if _chat_start_pool is None:
                _chat_start_pool = concurrent.futures.ThreadPoolExecutor(
                    max_workers=_CHAT_START_POOL_MAX_WORKERS,
                    thread_name_prefix="api-chat-start",
                )
    return _chat_start_pool


def _bridge_pool_has_capacity() -> bool:
    """Backpressure check: refuse work when the pool queue is saturated."""
    with _bridge_pool_pending_lock:
        return _bridge_pool_pending < _BRIDGE_POOL_QUEUE_LIMIT


def _chat_start_pool_has_capacity() -> bool:
    with _chat_start_pool_pending_lock:
        return _chat_start_pool_pending < _CHAT_START_POOL_PENDING_LIMIT


def _route_pool_has_capacity(method: str, path: str) -> bool:
    if _is_streaming_bridge_path(path):
        return True
    if _is_chat_start_path(method, path):
        return _chat_start_pool_has_capacity()
    return _bridge_pool_has_capacity()


def _is_pure_swarm_get(method: str, path: str) -> bool:
    """True for Swarm reads that must not initialize a WebUI Space."""
    return method.upper() == "GET" and path.startswith("/api/swarm/")


def _is_swarm_human_actor_post(method: str, path: str) -> bool:
    """True when a Swarm write requires the trusted dashboard principal."""
    return (
        method.upper() == "POST"
        and path.startswith("/api/swarm/runs/")
        and path.endswith(("/approve", "/recover", "/kanban-projection"))
    )


def _requires_dashboard_actor_post(method: str, path: str) -> bool:
    """Return whether a legacy write needs the trusted dashboard principal."""
    return _is_swarm_human_actor_post(method, path) or (
        method.upper() == "POST"
        and path in {"/api/space/config", "/api/space/delete"}
    )


def _prepare_webui_runtime() -> None:
    """Initialize file-backed route state for the current Sidekick home.

    The removed HTTP server performed this work before it accepted requests.
    Keeping it beside the in-process adapter gives FastAPI and test clients the
    same lifecycle, including when a test switches ``SIDEKICK_HOME``.
    """
    global _RUNTIME_STATE_DIR
    from web.api import config as config_mod

    config_mod.refresh_runtime_paths_from_env()
    state_dir = str(config_mod.STATE_DIR.resolve())
    if state_dir == _RUNTIME_STATE_DIR:
        return

    with _RUNTIME_INIT_LOCK:
        if state_dir == _RUNTIME_STATE_DIR:
            return
        from web.api import agents, models, profiles, routes

        # Reinitializing only the base home resets the active profile to
        # "default". Restore the persisted selection and its environment
        # together, otherwise a desktop restart reads providers/models from
        # the root config despite the named profile still existing on disk.
        # Independent workers already carry an immutable, filtered profile
        # environment and must not load the interactive sticky selection.
        if os.environ.get("LASTBROWSER_INDEPENDENT_WORKER") != "1":
            profiles.init_profile_state()
            config_mod.reload_config()
        else:
            profiles.refresh_profile_base_home_from_env()
        routes.STATE_DIR = config_mod.STATE_DIR
        routes.SESSION_DIR = config_mod.SESSION_DIR
        models._SESSION_LIST_CACHE.clear()
        models._SESSION_LIST_CACHE_AT.clear()
        agents.init_agents_db(config_mod.STATE_DIR, config_mod.SESSION_DIR)
        _RUNTIME_STATE_DIR = state_dir


class _ResponseWriter:
    """Thread-safe byte stream that becomes an ASGI response body."""

    def __init__(self, chat_trace: int | None = None) -> None:
        self._chunks: queue.Queue[bytes | object] = queue.Queue()
        self._closed = threading.Event()
        self._wake_lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._wake_event: asyncio.Event | None = None
        self._chat_trace = chat_trace
        self._write_count = 0
        self._write_bytes = 0
        self._yield_count = 0
        self._yield_bytes = 0

    @staticmethod
    def _sample(count: int) -> bool:
        return count <= 8 or count % 32 == 0

    def _wake_stream(self) -> None:
        """Wake the ASGI-side reader without blocking an executor thread."""
        with self._wake_lock:
            loop = self._loop
            wake_event = self._wake_event
        if loop is None or wake_event is None or loop.is_closed():
            return
        try:
            loop.call_soon_threadsafe(wake_event.set)
        except RuntimeError:
            # The ASGI loop may have shut down between is_closed() and scheduling.
            pass

    def write(self, payload: bytes | bytearray | memoryview) -> int:
        if self._closed.is_set():
            raise BrokenPipeError("client disconnected")
        data = bytes(payload)
        if data:
            self._write_count += 1
            self._write_bytes += len(data)
            if self._sample(self._write_count):
                _chat_transport_trace(
                    self._chat_trace,
                    "writer_write",
                    count=self._write_count,
                    bytes=len(data),
                    total_bytes=self._write_bytes,
                )
            self._chunks.put(data)
            self._wake_stream()
        return len(data)

    def flush(self) -> None:
        return None

    def close(self) -> None:
        self._closed.set()
        self._wake_stream()

    def is_closed(self) -> bool:
        """Expose ASGI disconnect state to long-lived compatibility routes."""
        return self._closed.is_set()

    def finish(self) -> None:
        self._chunks.put(_END)
        self._wake_stream()

    async def stream(self) -> AsyncIterator[bytes]:
        """Yield queued chunks without parking an executor thread per stream.

        Writers run on legacy-route threads while this iterator runs on the
        ASGI loop. A thread-safe queue plus a loop event bridges the two sides;
        clearing the event before checking the queue prevents lost wakeups.
        """
        loop = asyncio.get_running_loop()
        wake_event = asyncio.Event()
        with self._wake_lock:
            self._loop = loop
            self._wake_event = wake_event
        try:
            while True:
                batch = bytearray()
                finished = False
                while True:
                    try:
                        item = self._chunks.get_nowait()
                    except queue.Empty:
                        break
                    if item is _END:
                        finished = True
                        break
                    batch.extend(item)
                if batch:
                    chunk = bytes(batch)
                    self._yield_count += 1
                    self._yield_bytes += len(chunk)
                    if self._sample(self._yield_count):
                        _chat_transport_trace(
                            self._chat_trace,
                            "asgi_yield",
                            count=self._yield_count,
                            bytes=len(chunk),
                            total_bytes=self._yield_bytes,
                        )
                    yield chunk
                if finished or self._closed.is_set():
                    break

                wake_event.clear()
                # A producer can enqueue after the drain and before clear. The
                # queue check closes that race; a later producer schedules set().
                if not self._chunks.empty():
                    continue
                if self._closed.is_set():
                    break
                await wake_event.wait()
        finally:
            self.close()
            with self._wake_lock:
                if self._loop is loop and self._wake_event is wake_event:
                    self._loop = None
                    self._wake_event = None


class _RouteHandler:
    """Minimal request/response adapter consumed by ``web.api.routes``."""

    def __init__(self, request: Request, body: bytes) -> None:
        headers = Message()
        for name, value in request.headers.items():
            headers.add_header(name, value)
        if body:
            if "Content-Length" in headers:
                headers.replace_header("Content-Length", str(len(body)))
            else:
                headers.add_header("Content-Length", str(len(body)))

        self.headers = headers
        self.rfile = io.BytesIO(body)
        self.command = request.method
        self.path = request.url.path
        chat_trace: int | None = None
        if (
            os.environ.get("LASTBROWSER_DEBUG_CHAT_TRANSPORT") == "1"
            and request.method.upper() == "GET"
            and request.url.path == "/api/chat/stream"
        ):
            raw_trace = headers.get("x-lastbrowser-chat-transport-trace", "")
            if raw_trace.isascii() and raw_trace.isdecimal() and len(raw_trace) <= 9:
                chat_trace = int(raw_trace)
        self.chat_transport_trace = chat_trace
        self.wfile = _ResponseWriter(chat_trace)
        if request.url.query:
            self.path += "?" + request.url.query
        client = request.client
        self.client_address = (client.host, client.port) if client else ("127.0.0.1", 0)
        # ``web.api.auth`` only probes this object for ``getpeercert``.
        self.request = object()
        self.status_code: int | None = None
        self.response_headers: list[tuple[str, str]] = []
        self.headers_ready = threading.Event()
        self.chat_start_diagnostics: _ChatStartBridgeDiagnostics | None = None

    def send_response(self, status: int, _message: str | None = None) -> None:
        self.status_code = int(status)

    def send_header(self, name: str, value: Any) -> None:
        self.response_headers.append((str(name), str(value)))

    def end_headers(self) -> None:
        if self.chat_start_diagnostics is not None:
            self.chat_start_diagnostics.finish()
        self.headers_ready.set()


class _RouteExecution:
    def __init__(self, request: Request, body: bytes) -> None:
        self.request = request
        self.handler = _RouteHandler(request, body)
        self.chat_start_diagnostics = (
            _ChatStartBridgeDiagnostics()
            if _is_chat_start_path(self.handler.command, self.handler.path)
            else None
        )
        self.handler.chat_start_diagnostics = self.chat_start_diagnostics
        self.completed = threading.Event()
        self.thread: threading.Thread | None = None
        self._pool_future: concurrent.futures.Future | None = None

    def start(self) -> bool:
        """Run the handler on the bounded pool, or a dedicated thread for SSE.

        SSE handlers hold their worker until the stream ends, so they must not
        occupy a shared pool slot; they get their own daemon thread as before.
        Chat-start work uses its isolated bounded pool so generic route backlog
        cannot starve interactive requests.
        """
        global _bridge_pool_pending, _chat_start_pool_pending
        if _is_streaming_bridge_path(self.handler.path):
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()
            return True

        chat_start = _is_chat_start_path(self.handler.command, self.handler.path)
        pending_lock = _chat_start_pool_pending_lock if chat_start else _bridge_pool_pending_lock
        pending_limit = _CHAT_START_POOL_PENDING_LIMIT if chat_start else _BRIDGE_POOL_QUEUE_LIMIT
        pool_getter = _get_chat_start_pool if chat_start else _get_bridge_pool
        with pending_lock:
            pending = _chat_start_pool_pending if chat_start else _bridge_pool_pending
            if pending >= pending_limit:
                if self.chat_start_diagnostics is not None:
                    self.chat_start_diagnostics.finish()
                return False
            if chat_start:
                _chat_start_pool_pending += 1
            else:
                _bridge_pool_pending += 1
        try:
            self._pool_future = pool_getter().submit(self._run)
        except RuntimeError:
            # Do not fall back to unbounded thread creation during shutdown.
            with pending_lock:
                if chat_start:
                    _chat_start_pool_pending -= 1
                else:
                    _bridge_pool_pending -= 1
            if self.chat_start_diagnostics is not None:
                self.chat_start_diagnostics.finish()
            return False

        def _release(_future: concurrent.futures.Future) -> None:
            global _bridge_pool_pending
            global _chat_start_pool_pending
            with pending_lock:
                if chat_start:
                    _chat_start_pool_pending -= 1
                else:
                    _bridge_pool_pending -= 1
            if self.chat_start_diagnostics is not None:
                self.chat_start_diagnostics.finish()

        self._pool_future.add_done_callback(_release)
        return True

    def _run(self) -> None:
        # A Swarm read has its own project-local, read-only initialization
        # contract.  Classify it before the legacy WebUI bootstrap, which
        # initializes global Agent/Space state and can create files.
        parsed = urlparse(self.handler.path)
        pure_swarm_get = _is_pure_swarm_get(self.handler.command, parsed.path)
        diagnostics = self.chat_start_diagnostics
        workspace_context_attempted = False
        profile_token = None
        clear_request_profile = None
        teardown_workspace_context = None
        j = None
        try:
            if diagnostics is not None:
                diagnostics.stage("runtime_bootstrap")
            if not pure_swarm_get:
                _prepare_webui_runtime()
            from web.api.auth import check_auth
            from web.api.helpers import get_profile_cookie, j
            from web.api.profiles import clear_request_profile, set_request_profile
            from web.api.routes import (
                _setup_workspace_from_request,
                _teardown_workspace_context,
                handle_delete,
                handle_get,
                handle_patch,
                handle_post,
            )
            teardown_workspace_context = _teardown_workspace_context
            route_for_method: dict[str, Callable[[Any, Any], bool]] = {
                "GET": handle_get,
                "POST": handle_post,
                "PATCH": handle_patch,
                "DELETE": handle_delete,
            }
            # Swarm GET/SSE skips the legacy workspace/bootstrap path, but its
            # project trust resolver is still profile-aware.  Setting only
            # this thread-local context is pure: it neither creates profile
            # state nor changes the process-wide active profile.
            if diagnostics is not None:
                diagnostics.stage("profile_context")
            cookie_profile = get_profile_cookie(self.handler)
            if cookie_profile:
                profile_token = set_request_profile(cookie_profile)
            if not pure_swarm_get:
                # Preserve normal route cleanup even if setup raises midway.
                workspace_context_attempted = True
                if diagnostics is not None:
                    diagnostics.stage("workspace_setup")
                _setup_workspace_from_request(self.handler, parsed)

            if diagnostics is not None:
                diagnostics.stage("authentication")
            if not check_auth(self.handler, parsed, read_only=pure_swarm_get):
                return
            if _requires_dashboard_actor_post(self.handler.command, parsed.path):
                from cli.web_server import dashboard_session_principal

                actor_id = dashboard_session_principal(self.request)
                if actor_id is not None:
                    self.handler.dashboard_host_actor = actor_id
                    if _is_swarm_human_actor_post(self.handler.command, parsed.path):
                        self.handler.swarm_host_actor = actor_id
            route = route_for_method.get(self.handler.command)
            if route is None:
                j(self.handler, {"error": "method not allowed"}, status=405)
                return
            if diagnostics is not None:
                diagnostics.stage("route_dispatch")
            if route(self.handler, parsed) is False:
                j(self.handler, {"error": "not found"}, status=404)
        except Exception:
            # Keep the existing API error contract while retaining the traceback
            # in the server logs for diagnosis.
            traceback.print_exc()
            if not self.handler.headers_ready.is_set():
                try:
                    if j is not None:
                        j(self.handler, {"error": "Internal server error"}, status=500)
                    else:
                        self.handler.send_response(500)
                        self.handler.send_header("Content-Type", "application/json; charset=utf-8")
                        self.handler.end_headers()
                        self.handler.wfile.write(b'{"error":"Internal server error"}')
                except Exception:
                    pass
        finally:
            if clear_request_profile is not None:
                clear_request_profile(profile_token)
            if workspace_context_attempted and teardown_workspace_context is not None:
                teardown_workspace_context()
            if not self.handler.headers_ready.is_set():
                self.handler.send_response(204)
                self.handler.end_headers()
            self.handler.wfile.finish()
            self.completed.set()

    def response(self) -> StreamingResponse:
        raw_headers = [
            (
                name.encode("latin-1", errors="replace").lower(),
                value.encode("latin-1", errors="replace"),
            )
            for name, value in self.handler.response_headers
        ]
        response = StreamingResponse(
            self.handler.wfile.stream(),
            status_code=self.handler.status_code or 200,
            media_type=None,
        )
        response.raw_headers = raw_headers
        return response


async def _read_request_body_bounded(request: Request, max_bytes: int) -> bytes | JSONResponse:
    """Read the ASGI body with Content-Length and stream caps before dispatch.

    Capacity/size gates must run before buffering so a large or unbounded
    upload cannot exhaust memory while waiting on the route pool.
    """
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared = int(content_length)
        except ValueError:
            return JSONResponse({"error": "invalid content-length"}, status_code=400)
        if declared < 0:
            return JSONResponse({"error": "invalid content-length"}, status_code=400)
        if declared > max_bytes:
            return JSONResponse(
                {"error": f"request body too large (max {max_bytes} bytes)"},
                status_code=413,
            )

    chunks: list[bytes] = []
    total = 0
    try:
        async for chunk in request.stream():
            if not chunk:
                continue
            total += len(chunk)
            if total > max_bytes:
                return JSONResponse(
                    {"error": f"request body too large (max {max_bytes} bytes)"},
                    status_code=413,
                )
            chunks.append(chunk)
    except ClientDisconnect:
        return JSONResponse({"error": "client disconnected"}, status_code=499)
    return b"".join(chunks)


async def dispatch_route(request: Request) -> Response:
    """Dispatch a non-native API request through the in-process route bridge."""
    from web.api.config import MAX_UPLOAD_BYTES
    from web.api.helpers import MAX_BODY_BYTES

    # Backpressure before any body buffering.
    if not _route_pool_has_capacity(request.method, request.url.path):
        return JSONResponse(
            {"error": "route bridge overloaded, retry shortly"},
            status_code=503,
            headers={"Retry-After": "1"},
        )

    path = request.url.path
    max_bytes = MAX_UPLOAD_BYTES if path.startswith("/api/upload") else MAX_BODY_BYTES
    body_or_error = await _read_request_body_bounded(request, max_bytes)
    if isinstance(body_or_error, JSONResponse):
        return body_or_error
    body = body_or_error

    execution = _RouteExecution(request, body)
    if not execution.start():
        return JSONResponse(
            {"error": "route bridge is saturated or shutting down, retry shortly"},
            status_code=503,
            headers={"Retry-After": "1"},
        )
    headers_ready = await asyncio.to_thread(
        execution.handler.headers_ready.wait,
        _header_wait_seconds(execution.handler.command, execution.handler.path),
    )
    if not headers_ready:
        if execution.chat_start_diagnostics is not None:
            execution.chat_start_diagnostics.finish()
        execution.handler.wfile.close()
        return JSONResponse(
            {"error": "route handler did not start a response in time"},
            status_code=504,
        )
    return execution.response()
