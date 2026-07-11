from __future__ import annotations

import asyncio
import io
import ipaddress
import json
import logging
import os
import secrets
import socket
import sys
import time
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import qrcode
from fastapi import (
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


SRC_DIR = Path(__file__).resolve().parents[1]
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from recreation_db import RecreationRepository

USER_GUI_DIR = SRC_DIR / "user_gui"
OPERATOR_GUI_DIR = SRC_DIR / "operator_gui"
USER_GUI_VERSION = "20260711-3"
BROADCAST_COALESCE_SECONDS = 0.05
WEBSOCKET_SEND_TIMEOUT_SECONDS = 2.0
logger = logging.getLogger(__name__)
DEFAULT_OPERATOR_TOKEN = "nedrazzz"
OPERATOR_TOKEN = (
    os.environ.get("RECREATION_OPERATOR_TOKEN", "").strip() or DEFAULT_OPERATOR_TOKEN
)


class JoinRequest(BaseModel):
    nickname: str
    real_name: str
    participant_id: str | None = None


class DummyParticipantCreateRequest(BaseModel):
    nickname: str = Field(max_length=24)
    real_name: str = Field(max_length=24)


class TeamCreateRequest(BaseModel):
    name: str


class ParticipantTeamRequest(BaseModel):
    team: str | None = None


class QuizJudgmentRequest(BaseModel):
    result: str


class AnswerRequest(BaseModel):
    participant_id: str


class ScoreCreateRequest(BaseModel):
    participant_id: str
    points: int
    reason: str | None = None
    score_type: str = "general"


class ScoreUpdateRequest(BaseModel):
    points: int
    reason: str | None = None
    score_type: str | None = None


class MvpConfirmRequest(BaseModel):
    participant_id: str


def require_operator_token(
    authorization: str | None = Header(default=None),
) -> None:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not secrets.compare_digest(token, OPERATOR_TOKEN):
        raise HTTPException(status_code=401, detail="operator_unauthorized")


def get_lan_ipv4_addresses() -> list[str]:
    addresses: list[str] = []

    def add_address(address: str) -> None:
        if address not in addresses:
            addresses.append(address)

    for target in ("192.0.2.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
                probe.connect((target, 80))
                add_address(probe.getsockname()[0])
        except OSError:
            continue

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            add_address(info[4][0])
    except OSError:
        pass

    private_addresses = []
    for address in addresses:
        try:
            parsed = ipaddress.ip_address(address)
        except ValueError:
            continue

        if (
            parsed.version == 4
            and not parsed.is_loopback
            and not parsed.is_link_local
            and not parsed.is_multicast
            and not parsed.is_unspecified
        ):
            private_addresses.append(address)

    return private_addresses


def build_url(scheme: str, host: str, port: int | None, path: str) -> str:
    netloc = f"[{host}]" if ":" in host else host
    default_port = 443 if scheme == "https" else 80
    if port and port != default_port:
        netloc = f"{netloc}:{port}"
    return f"{scheme}://{netloc}{path}"


def is_lan_reachable_host(host: str | None) -> bool:
    if not host:
        return False

    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host not in {"localhost"}

    return (
        address.version == 4
        and not address.is_loopback
        and address != ipaddress.ip_address("0.0.0.0")
    )


def build_access_info(request: Request) -> dict[str, Any]:
    scheme = request.url.scheme
    request_host = request.url.hostname or "127.0.0.1"
    request_port = request.url.port
    user_path = f"/user?v={USER_GUI_VERSION}"
    request_user_url = build_url(scheme, request_host, request_port, user_path)

    lan_user_urls = [
        build_url(scheme, address, request_port, user_path)
        for address in get_lan_ipv4_addresses()
    ]
    configured_base_url = get_configured_base_url()
    if configured_base_url:
        recommended_user_url = f"{configured_base_url}{user_path}"
    else:
        recommended_user_url = (
            request_user_url
            if is_lan_reachable_host(request_host)
            else lan_user_urls[0]
            if lan_user_urls
            else request_user_url
        )

    return {
        "recommended_user_url": recommended_user_url,
        "request_user_url": request_user_url,
        "lan_user_urls": lan_user_urls,
        "server_host": request_host,
        "server_port": request_port,
        "bind_host_required": "0.0.0.0",
        "configured_base_url": configured_base_url,
    }


def build_presentation_access_info(request: Request) -> dict[str, Any]:
    access_info = build_access_info(request)
    participant_url = access_info["recommended_user_url"]
    parsed_participant_url = urlparse(participant_url)
    base_url = f"{parsed_participant_url.scheme}://{parsed_participant_url.netloc}"

    return {
        "type": "participant_access",
        "participant_url": participant_url,
        "qr_code_url": f"{base_url}/api/presentation/participant-access/qr.png",
        "connect_page_url": f"{base_url}/connect",
    }


def get_configured_base_url() -> str | None:
    raw_value = os.environ.get("RECREATION_BASE_URL", "").strip()
    if not raw_value:
        return None

    value = raw_value.rstrip("/")
    parsed = urlparse(value)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.path
        or parsed.query
        or parsed.fragment
    ):
        raise RuntimeError(
            "RECREATION_BASE_URL must be an http(s) origin without a path"
        )
    return value


def build_presentation_state(snapshot: dict[str, Any]) -> dict[str, Any]:
    team_assignments: dict[str, list[dict[str, Any]]] = {
        team: [] for team in snapshot["teams"]
    }
    for participant in snapshot["participants"]:
        if participant["team"]:
            team_assignments.setdefault(participant["team"], []).append(
                {
                    "participant_id": participant["participant_id"],
                    "nickname": participant["nickname"],
                    "score": participant["score"],
                    "correct_count": participant["correct_count"],
                }
            )

    return {
        "type": "presentation_state",
        "participant_count": snapshot["participant_count"],
        "teams": [
            {
                "name": team,
                "score": next(
                    (
                        row["score"]
                        for row in snapshot["scores"]["teams"]
                        if row["team"] == team
                    ),
                    0,
                ),
                "participants": team_assignments.get(team, []),
            }
            for team in snapshot["teams"]
        ],
        "quiz": snapshot["quiz"],
        "scores": snapshot["scores"],
        "results": {
            "winning_team": snapshot["results"]["winning_team"],
            "mvp_candidates": snapshot["results"]["mvp_candidates"],
            "automatic_mvp": snapshot["results"]["automatic_mvp"],
            "confirmed_mvp": snapshot["results"]["confirmed_mvp"],
        },
    }


def build_presentation_team_ranking(snapshot: dict[str, Any]) -> dict[str, Any]:
    if snapshot["session"]["status"] == "ready":
        raise HTTPException(status_code=409, detail="session_not_started")

    nicknames_by_team: dict[str, list[str]] = {
        team: [] for team in snapshot["teams"]
    }
    for participant in snapshot["participants"]:
        team = participant["team"]
        if team:
            nicknames_by_team.setdefault(team, []).append(participant["nickname"])

    rankings = [
        {
            "rank": row["rank"],
            "team": row["team"],
            "score": row["score"],
            "nicknames": nicknames_by_team.get(row["team"], []),
        }
        for row in snapshot["scores"]["teams"]
    ]
    rankings.sort(key=lambda row: (row["rank"], row["team"]))
    return {"type": "team_ranking", "rankings": rankings}


def build_presentation_mvp(snapshot: dict[str, Any]) -> dict[str, Any]:
    if snapshot["session"]["status"] == "ready":
        raise HTTPException(status_code=409, detail="session_not_started")
    return {
        "type": "mvp_results",
        "categories": snapshot["results"]["automatic_mvp"],
    }


def build_qr_png_response(url: str) -> Response:
    qr_image = qrcode.make(url)
    buffer = io.BytesIO()
    qr_image.save(buffer, format="PNG")
    return Response(
        content=buffer.getvalue(),
        media_type="image/png",
        headers={"Cache-Control": "no-store"},
    )


class RecreationState:
    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._repository = RecreationRepository()

    async def _run(self, operation: Any, *args: Any) -> Any:
        async with self._lock:
            return await asyncio.to_thread(operation, *args)

    async def snapshot(self) -> dict[str, Any]:
        return await self._run(self._repository.snapshot)

    async def health(self) -> dict[str, Any]:
        return await self._run(self._repository.health)

    async def join_participant(
        self, nickname: str, real_name: str, participant_id: str | None
    ) -> tuple[dict[str, Any], bool, dict[str, Any]]:
        return await self._run(
            self._repository.join_participant, nickname, real_name, participant_id
        )

    async def add_dummy_participant(
        self, nickname: str, real_name: str
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        return await self._run(
            self._repository.add_dummy_participant, nickname, real_name
        )

    async def delete_dummy_participant(self, participant_id: str) -> dict[str, Any]:
        return await self._run(
            self._repository.delete_dummy_participant, participant_id
        )

    async def set_participant_connection(
        self, participant_id: str, connected: bool
    ) -> dict[str, Any]:
        return await self._run(
            self._repository.set_participant_connection, participant_id, connected
        )

    async def has_connectable_participant(self, participant_id: str) -> bool:
        return await self._run(
            self._repository.has_connectable_participant, participant_id
        )

    async def add_team(self, name: str) -> dict[str, Any]:
        return await self._run(self._repository.add_team, name)

    async def delete_team(self, name: str) -> dict[str, Any]:
        return await self._run(self._repository.delete_team, name)

    async def set_participant_team(
        self, participant_id: str, team: str | None
    ) -> dict[str, Any]:
        return await self._run(self._repository.set_participant_team, participant_id, team)

    async def start_session(self) -> dict[str, Any]:
        return await self._run(self._repository.start_session)

    async def end_session(self) -> dict[str, Any]:
        return await self._run(self._repository.end_session)

    async def reset_session(self) -> dict[str, Any]:
        return await self._run(self._repository.reset_session)

    async def start_question(self) -> dict[str, Any]:
        return await self._run(self._repository.start_question)

    async def reopen_question(self) -> dict[str, Any]:
        return await self._run(self._repository.reopen_question)

    async def submit_answer(self, participant_id: str) -> dict[str, Any]:
        return await self._run(self._repository.submit_answer, participant_id)

    async def judge_answer(self, result: str) -> dict[str, Any]:
        return await self._run(self._repository.judge_answer, result)

    async def add_score(
        self,
        participant_id: str,
        points: int,
        reason: str | None,
        score_type: str,
    ) -> dict[str, Any]:
        return await self._run(
            self._repository.add_score,
            participant_id,
            points,
            reason,
            score_type,
        )

    async def update_score(
        self,
        score_id: str,
        points: int,
        reason: str | None,
        score_type: str | None,
    ) -> dict[str, Any]:
        return await self._run(
            self._repository.update_score,
            score_id,
            points,
            reason,
            score_type,
        )

    async def delete_score(self, score_id: str) -> dict[str, Any]:
        return await self._run(self._repository.delete_score, score_id)

    async def confirm_mvp(self, participant_id: str) -> dict[str, Any]:
        return await self._run(self._repository.confirm_mvp, participant_id)


@dataclass(eq=False, slots=True)
class ManagedConnection:
    websocket: WebSocket
    participant_id: str | None = None
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_sequence: int = -1


class ConnectionManager:
    def __init__(
        self,
        snapshot_provider: Callable[[], Awaitable[dict[str, Any]]],
        connection_state_provider: Callable[[str, bool], Awaitable[dict[str, Any]]]
        | None = None,
    ) -> None:
        self._snapshot_provider = snapshot_provider
        self._connection_state_provider = connection_state_provider
        self._lock = asyncio.Lock()
        self._operators: dict[WebSocket, ManagedConnection] = {}
        self._users: dict[str, dict[WebSocket, ManagedConnection]] = {}
        self._sequence = 0
        self._pending_sequence: int | None = None
        self._broadcast_task: asyncio.Task[None] | None = None
        self._last_broadcast_duration_ms = 0.0
        self._last_broadcast_failures = 0

    async def connect_operator(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._operators[websocket] = ManagedConnection(websocket)

    async def disconnect_operator(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._operators.pop(websocket, None)

    async def connect_user(self, participant_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._users.setdefault(participant_id, {})[websocket] = ManagedConnection(
                websocket, participant_id
            )

    async def disconnect_user(self, participant_id: str, websocket: WebSocket) -> bool:
        async with self._lock:
            connections = self._users.get(participant_id)
            if not connections:
                return True
            connections.pop(websocket, None)
            if not connections:
                self._users.pop(participant_id, None)
                return True
            return False

    async def publish_state(self, snapshot: dict[str, Any]) -> int:
        del snapshot
        async with self._lock:
            self._sequence += 1
            sequence = self._sequence
            self._pending_sequence = sequence
            if self._broadcast_task is None or self._broadcast_task.done():
                self._broadcast_task = asyncio.create_task(self._broadcast_loop())
            return sequence

    async def send_snapshot(
        self, websocket: WebSocket, snapshot: dict[str, Any]
    ) -> bool:
        async with self._lock:
            connection = self._find_connection(websocket)
            sequence = self._sequence
        if connection is None:
            return False
        message = json.dumps(
            {"type": "state_snapshot", "payload": snapshot},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        return await self._send(connection, message, sequence, force=True)

    async def send_message(self, websocket: WebSocket, message: dict[str, Any]) -> bool:
        async with self._lock:
            connection = self._find_connection(websocket)
        if connection is None:
            return False
        encoded = json.dumps(message, ensure_ascii=False, separators=(",", ":"))
        return await self._send(connection, encoded)

    async def diagnostics(self) -> dict[str, Any]:
        async with self._lock:
            user_sockets = sum(len(items) for items in self._users.values())
            return {
                "operators": len(self._operators),
                "participants": len(self._users),
                "sockets": len(self._operators) + user_sockets,
                "broadcast": {
                    "pending": self._pending_sequence is not None,
                    "last_duration_ms": round(self._last_broadcast_duration_ms, 2),
                    "last_failures": self._last_broadcast_failures,
                },
            }

    async def close(self) -> None:
        async with self._lock:
            task = self._broadcast_task
            targets = list(self._operators.values())
            for connections in self._users.values():
                targets.extend(connections.values())
            self._operators.clear()
            self._users.clear()
            self._pending_sequence = None
            self._broadcast_task = None
        if task and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        await asyncio.gather(
            *(connection.websocket.close(code=1001) for connection in targets),
            return_exceptions=True,
        )

    def _find_connection(self, websocket: WebSocket) -> ManagedConnection | None:
        connection = self._operators.get(websocket)
        if connection:
            return connection
        for connections in self._users.values():
            connection = connections.get(websocket)
            if connection:
                return connection
        return None

    async def _broadcast_loop(self) -> None:
        while True:
            await asyncio.sleep(BROADCAST_COALESCE_SECONDS)
            async with self._lock:
                sequence = self._pending_sequence
                self._pending_sequence = None
                if sequence is None:
                    self._broadcast_task = None
                    return
            try:
                snapshot = await self._snapshot_provider()
            except Exception:
                logger.exception("Unable to create a WebSocket state snapshot")
                async with self._lock:
                    self._last_broadcast_failures = -1
                    self._broadcast_task = None
                return
            await self._broadcast_snapshot(sequence, snapshot)
            async with self._lock:
                if self._pending_sequence is None:
                    self._broadcast_task = None
                    return

    async def _broadcast_snapshot(
        self, sequence: int, snapshot: dict[str, Any]
    ) -> None:
        message = json.dumps(
            {"type": "state_snapshot", "payload": snapshot},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        disconnected_participants: list[str] = []
        async with self._lock:
            targets = list(self._operators.values())
            for connections in self._users.values():
                targets.extend(connections.values())

        started_at = time.perf_counter()
        results = await asyncio.gather(
            *(self._send(target, message, sequence) for target in targets)
        )
        stale = [target for target, sent in zip(targets, results) if not sent]
        duration_ms = (time.perf_counter() - started_at) * 1000

        async with self._lock:
            self._last_broadcast_duration_ms = duration_ms
            self._last_broadcast_failures = len(stale)
            for connection in stale:
                self._operators.pop(connection.websocket, None)
                if connection.participant_id:
                    user_connections = self._users.get(connection.participant_id)
                    if user_connections:
                        user_connections.pop(connection.websocket, None)
                        if not user_connections:
                            self._users.pop(connection.participant_id, None)
                            disconnected_participants.append(connection.participant_id)

        if self._connection_state_provider:
            for participant_id in set(disconnected_participants):
                snapshot = await self._connection_state_provider(participant_id, False)
                await self.publish_state(snapshot)

    async def _send(
        self,
        connection: ManagedConnection,
        message: str,
        sequence: int | None = None,
        *,
        force: bool = False,
    ) -> bool:
        try:
            async with connection.send_lock:
                if (
                    sequence is not None
                    and not force
                    and sequence <= connection.last_sequence
                ):
                    return True
                await asyncio.wait_for(
                    connection.websocket.send_text(message),
                    timeout=WEBSOCKET_SEND_TIMEOUT_SECONDS,
                )
                if sequence is not None:
                    connection.last_sequence = max(
                        connection.last_sequence, sequence
                    )
            return True
        except (asyncio.TimeoutError, OSError, RuntimeError, WebSocketDisconnect):
            return False


state = RecreationState()
connections = ConnectionManager(state.snapshot, state.set_participant_connection)


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_configured_base_url()
    try:
        yield
    finally:
        await connections.close()


app = FastAPI(title="Recreation System", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)
app.mount("/user_static", StaticFiles(directory=USER_GUI_DIR), name="user_static")
app.mount(
    "/operator_static", StaticFiles(directory=OPERATOR_GUI_DIR), name="operator_static"
)


async def state_response(snapshot_task: Awaitable[dict[str, Any]]) -> dict[str, Any]:
    snapshot = await snapshot_task
    await connections.publish_state(snapshot)
    return {"state": snapshot}


@app.get("/")
async def root() -> RedirectResponse:
    return RedirectResponse(url="/operator")


@app.get("/user")
async def user_gui() -> FileResponse:
    return FileResponse(
        USER_GUI_DIR / "index.html", headers={"Cache-Control": "no-store"}
    )


@app.get("/user/lobby")
async def user_lobby_gui() -> FileResponse:
    return FileResponse(
        USER_GUI_DIR / "lobby.html", headers={"Cache-Control": "no-store"}
    )


@app.get("/user/activity")
async def user_activity_gui() -> FileResponse:
    return FileResponse(
        USER_GUI_DIR / "activity.html", headers={"Cache-Control": "no-store"}
    )


@app.get("/operator")
async def operator_gui() -> FileResponse:
    return FileResponse(
        OPERATOR_GUI_DIR / "index.html", headers={"Cache-Control": "no-store"}
    )


@app.get("/connect")
async def connect_gui() -> FileResponse:
    return FileResponse(OPERATOR_GUI_DIR / "connect.html")


@app.get("/api/state")
async def get_state() -> dict[str, Any]:
    return await state.snapshot()


@app.get("/api/health")
async def get_health() -> dict[str, Any]:
    return {
        "status": "ok",
        "database": await state.health(),
        "connections": await connections.diagnostics(),
    }


@app.get("/api/access-info")
async def get_access_info(request: Request) -> dict[str, Any]:
    return build_access_info(request)


@app.get("/api/presentation/participant-access")
async def get_presentation_participant_access(request: Request) -> dict[str, Any]:
    return build_presentation_access_info(request)


@app.get("/api/presentation/participant-access/qr.png")
async def get_presentation_participant_access_qr(request: Request) -> Response:
    access_info = build_presentation_access_info(request)
    return build_qr_png_response(access_info["participant_url"])


@app.get("/api/presentation/state")
async def get_presentation_state() -> dict[str, Any]:
    return build_presentation_state(await state.snapshot())


@app.get("/api/presentation/team-ranking")
async def get_presentation_team_ranking() -> dict[str, Any]:
    return build_presentation_team_ranking(await state.snapshot())


@app.get("/api/presentation/mvp")
async def get_presentation_mvp() -> dict[str, Any]:
    return build_presentation_mvp(await state.snapshot())


@app.get("/api/qr")
async def get_qr(url: str = Query(..., min_length=1, max_length=2048)) -> Response:
    parsed_url = urlparse(url)
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        raise HTTPException(status_code=400, detail="invalid_qr_url")

    return build_qr_png_response(url)


@app.post("/api/participants/join")
async def join_participant(payload: JoinRequest) -> dict[str, Any]:
    participant, restored, snapshot = await state.join_participant(
        payload.nickname, payload.real_name, payload.participant_id
    )
    await connections.publish_state(snapshot)
    return {
        "participant": participant,
        "restored": restored,
        "state": snapshot,
    }


@app.post(
    "/api/participants/dummies",
    dependencies=[Depends(require_operator_token)],
)
async def add_dummy_participant(
    payload: DummyParticipantCreateRequest,
) -> dict[str, Any]:
    participant, snapshot = await state.add_dummy_participant(
        payload.nickname, payload.real_name
    )
    await connections.publish_state(snapshot)
    return {"participant": participant, "state": snapshot}


@app.delete(
    "/api/participants/dummies/{participant_id}",
    dependencies=[Depends(require_operator_token)],
)
async def delete_dummy_participant(participant_id: str) -> dict[str, Any]:
    return await state_response(state.delete_dummy_participant(participant_id))


@app.post("/api/session/reset", dependencies=[Depends(require_operator_token)])
async def reset_session() -> dict[str, Any]:
    return await state_response(state.reset_session())


@app.post("/api/teams", dependencies=[Depends(require_operator_token)])
async def add_team(payload: TeamCreateRequest) -> dict[str, Any]:
    return await state_response(state.add_team(payload.name))


@app.delete("/api/teams/{team_name}", dependencies=[Depends(require_operator_token)])
async def delete_team(team_name: str) -> dict[str, Any]:
    return await state_response(state.delete_team(team_name))


@app.post(
    "/api/participants/{participant_id}/team",
    dependencies=[Depends(require_operator_token)],
)
async def set_participant_team(
    participant_id: str, payload: ParticipantTeamRequest
) -> dict[str, Any]:
    return await state_response(
        state.set_participant_team(participant_id, payload.team)
    )


@app.post("/api/quiz/start-question", dependencies=[Depends(require_operator_token)])
async def start_question() -> dict[str, Any]:
    return await state_response(state.start_question())


@app.post("/api/quiz/reopen", dependencies=[Depends(require_operator_token)])
async def reopen_question() -> dict[str, Any]:
    return await state_response(state.reopen_question())


@app.post("/api/quiz/answer")
async def submit_answer(payload: AnswerRequest) -> dict[str, Any]:
    snapshot = await state.submit_answer(payload.participant_id)
    await connections.publish_state(snapshot)
    return {"accepted": True, "state": snapshot}


@app.post("/api/quiz/judge", dependencies=[Depends(require_operator_token)])
async def judge_answer(payload: QuizJudgmentRequest) -> dict[str, Any]:
    return await state_response(state.judge_answer(payload.result))


@app.post("/api/scores", dependencies=[Depends(require_operator_token)])
async def add_score(payload: ScoreCreateRequest) -> dict[str, Any]:
    return await state_response(
        state.add_score(
            payload.participant_id,
            payload.points,
            payload.reason,
            payload.score_type,
        )
    )


@app.patch("/api/scores/{score_id}", dependencies=[Depends(require_operator_token)])
async def update_score(score_id: str, payload: ScoreUpdateRequest) -> dict[str, Any]:
    return await state_response(
        state.update_score(
            score_id,
            payload.points,
            payload.reason,
            payload.score_type,
        )
    )


@app.delete("/api/scores/{score_id}", dependencies=[Depends(require_operator_token)])
async def delete_score(score_id: str) -> dict[str, Any]:
    return await state_response(state.delete_score(score_id))


@app.post("/api/results/confirm", dependencies=[Depends(require_operator_token)])
async def confirm_result(payload: MvpConfirmRequest) -> dict[str, Any]:
    return await state_response(state.confirm_mvp(payload.participant_id))


@app.websocket("/ws/operator")
async def operator_websocket(websocket: WebSocket) -> None:
    token = websocket.query_params.get("token", "")
    if not secrets.compare_digest(token, OPERATOR_TOKEN):
        await websocket.accept()
        await websocket.send_json({"type": "error", "message": "operator_unauthorized"})
        await websocket.close(code=1008, reason="operator_unauthorized")
        return

    await connections.connect_operator(websocket)
    await connections.send_snapshot(websocket, await state.snapshot())

    try:
        while True:
            try:
                message = await websocket.receive_json()
                if not isinstance(message, dict):
                    raise ValueError("message must be an object")
            except WebSocketDisconnect:
                raise
            except (TypeError, ValueError, json.JSONDecodeError):
                await connections.send_message(
                    websocket,
                    {"type": "error", "message": "invalid_operator_message"},
                )
                continue

            message_type = message.get("type")

            try:
                if message_type == "start_session":
                    snapshot = await state.start_session()
                    await connections.publish_state(snapshot)
                elif message_type == "end_session":
                    snapshot = await state.end_session()
                    await connections.publish_state(snapshot)
                elif message_type == "ping":
                    await connections.send_message(websocket, {"type": "pong"})
                else:
                    await connections.send_message(
                        websocket,
                        {"type": "error", "message": "unknown_operator_command"},
                    )
            except HTTPException as error:
                await connections.send_message(
                    websocket,
                    {"type": "error", "message": str(error.detail)},
                )
    except WebSocketDisconnect:
        pass
    finally:
        await connections.disconnect_operator(websocket)


@app.websocket("/ws/user/{participant_id}")
async def user_websocket(websocket: WebSocket, participant_id: str) -> None:
    if not await state.has_connectable_participant(participant_id):
        await websocket.accept()
        await websocket.send_json({"type": "error", "message": "unknown_participant"})
        await websocket.close(code=1008, reason="unknown_participant")
        return

    await connections.connect_user(participant_id, websocket)
    snapshot = await state.set_participant_connection(participant_id, connected=True)
    await connections.publish_state(snapshot)

    try:
        while True:
            try:
                message = await websocket.receive_json()
                if not isinstance(message, dict):
                    raise ValueError("message must be an object")
            except WebSocketDisconnect:
                raise
            except (TypeError, ValueError, json.JSONDecodeError):
                await connections.send_message(
                    websocket,
                    {"type": "error", "message": "invalid_user_message"},
                )
                continue
            if message.get("type") == "ping":
                await connections.send_message(websocket, {"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        last_connection = await connections.disconnect_user(participant_id, websocket)
        if last_connection:
            snapshot = await state.set_participant_connection(
                participant_id, connected=False
            )
            await connections.publish_state(snapshot)
