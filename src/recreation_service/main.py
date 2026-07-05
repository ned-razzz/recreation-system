from __future__ import annotations

import asyncio
import io
import ipaddress
import socket
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

import qrcode
from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


SRC_DIR = Path(__file__).resolve().parents[1]
USER_GUI_DIR = SRC_DIR / "user_gui"
OPERATOR_GUI_DIR = SRC_DIR / "operator_gui"


class JoinRequest(BaseModel):
    nickname: str
    real_name: str
    participant_id: str | None = None


class TeamCreateRequest(BaseModel):
    name: str


class ParticipantTeamRequest(BaseModel):
    team: str | None = None


def get_lan_ipv4_addresses() -> list[str]:
    addresses: list[str] = []

    def add_address(address: str) -> None:
        if address not in addresses:
            addresses.append(address)

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("8.8.8.8", 80))
            add_address(probe.getsockname()[0])
    except OSError:
        pass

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

        if parsed.version == 4 and parsed.is_private and not parsed.is_loopback:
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
    request_user_url = build_url(scheme, request_host, request_port, "/user")

    lan_user_urls = [
        build_url(scheme, address, request_port, "/user")
        for address in get_lan_ipv4_addresses()
    ]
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
    }


def build_presentation_access_info(request: Request) -> dict[str, Any]:
    access_info = build_access_info(request)
    scheme = request.url.scheme
    request_host = request.url.hostname or "127.0.0.1"
    request_port = request.url.port

    return {
        "type": "participant_access",
        "participant_url": access_info["recommended_user_url"],
        "qr_code_url": build_url(
            scheme,
            request_host,
            request_port,
            "/api/presentation/participant-access/qr.png",
        ),
        "connect_page_url": build_url(scheme, request_host, request_port, "/connect"),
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
        self._session: dict[str, Any] = {
            "status": "ready",
            "started_at": None,
            "ended_at": None,
        }
        self._participants: dict[str, dict[str, Any]] = {}
        self._teams: list[str] = []

    async def snapshot(self) -> dict[str, Any]:
        async with self._lock:
            return self._snapshot_unlocked()

    async def join_participant(
        self, nickname: str, real_name: str, participant_id: str | None
    ) -> tuple[dict[str, Any], bool, dict[str, Any]]:
        normalized_nickname = nickname.strip()
        normalized_real_name = real_name.strip()
        if not normalized_nickname:
            raise HTTPException(status_code=400, detail="nickname_required")
        if not normalized_real_name:
            raise HTTPException(status_code=400, detail="real_name_required")

        async with self._lock:
            if self._session["status"] == "ended":
                raise HTTPException(status_code=409, detail="session_ended")

            restored = bool(participant_id and participant_id in self._participants)
            if restored:
                participant = self._participants[participant_id or ""]
                participant["nickname"] = normalized_nickname
                participant["real_name"] = normalized_real_name
                participant["connection_status"] = "connected"
                participant["last_seen_at"] = self._now()
            else:
                participant_id = f"P-{uuid4().hex[:8].upper()}"
                participant = {
                    "participant_id": participant_id,
                    "nickname": normalized_nickname,
                    "real_name": normalized_real_name,
                    "connection_status": "connected",
                    "joined_at": self._now(),
                    "last_seen_at": self._now(),
                    "team": None,
                    "score": 0,
                }
                self._participants[participant_id] = participant

            return dict(participant), restored, self._snapshot_unlocked()

    async def set_participant_connection(
        self, participant_id: str, connected: bool
    ) -> dict[str, Any]:
        async with self._lock:
            participant = self._participants.get(participant_id)
            if participant:
                participant["connection_status"] = (
                    "session_ended"
                    if self._session["status"] == "ended"
                    else "connected"
                    if connected
                    else "disconnected"
                )
                participant["last_seen_at"] = self._now()
            return self._snapshot_unlocked()

    async def has_participant(self, participant_id: str) -> bool:
        async with self._lock:
            return participant_id in self._participants

    async def add_team(self, name: str) -> dict[str, Any]:
        normalized_name = name.strip()
        if not normalized_name:
            raise HTTPException(status_code=400, detail="team_required")

        async with self._lock:
            if normalized_name in self._teams:
                raise HTTPException(status_code=409, detail="team_duplicate")

            self._teams.append(normalized_name)
            return self._snapshot_unlocked()

    async def delete_team(self, name: str) -> dict[str, Any]:
        async with self._lock:
            if name not in self._teams:
                raise HTTPException(status_code=404, detail="unknown_team")

            self._teams.remove(name)
            for participant in self._participants.values():
                if participant["team"] == name:
                    participant["team"] = None

            return self._snapshot_unlocked()

    async def set_participant_team(
        self, participant_id: str, team: str | None
    ) -> dict[str, Any]:
        normalized_team = team.strip() if team else None
        if team is not None and not normalized_team:
            raise HTTPException(status_code=400, detail="team_required")

        async with self._lock:
            participant = self._participants.get(participant_id)
            if not participant:
                raise HTTPException(status_code=404, detail="unknown_participant")

            if normalized_team is not None and normalized_team not in self._teams:
                raise HTTPException(status_code=404, detail="unknown_team")

            participant["team"] = normalized_team
            return self._snapshot_unlocked()

    async def start_session(self) -> dict[str, Any]:
        async with self._lock:
            if self._session["status"] != "ended":
                self._session["status"] = "active"
                self._session["started_at"] = self._session["started_at"] or self._now()
                self._session["ended_at"] = None
            return self._snapshot_unlocked()

    async def end_session(self) -> dict[str, Any]:
        async with self._lock:
            self._session["status"] = "ended"
            self._session["ended_at"] = self._now()
            for participant in self._participants.values():
                participant["connection_status"] = "session_ended"
                participant["last_seen_at"] = self._now()
            return self._snapshot_unlocked()

    def _snapshot_unlocked(self) -> dict[str, Any]:
        participants = sorted(
            (dict(participant) for participant in self._participants.values()),
            key=lambda item: item["joined_at"],
        )
        return {
            "session": dict(self._session),
            "participants": participants,
            "participant_count": len(participants),
            "teams": list(self._teams),
        }

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat()


class ConnectionManager:
    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._operators: set[WebSocket] = set()
        self._users: dict[str, set[WebSocket]] = {}

    async def connect_operator(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._operators.add(websocket)

    async def disconnect_operator(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._operators.discard(websocket)

    async def connect_user(self, participant_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._users.setdefault(participant_id, set()).add(websocket)

    async def disconnect_user(self, participant_id: str, websocket: WebSocket) -> None:
        async with self._lock:
            connections = self._users.get(participant_id)
            if not connections:
                return
            connections.discard(websocket)
            if not connections:
                self._users.pop(participant_id, None)

    async def broadcast_state(self, snapshot: dict[str, Any]) -> None:
        await self._broadcast({"type": "state_snapshot", "payload": snapshot})

    async def _broadcast(self, message: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._operators)
            for connections in self._users.values():
                targets.extend(connections)

        stale: list[WebSocket] = []
        for websocket in targets:
            try:
                await websocket.send_json(message)
            except RuntimeError:
                stale.append(websocket)

        if stale:
            async with self._lock:
                for websocket in stale:
                    self._operators.discard(websocket)
                    for connections in self._users.values():
                        connections.discard(websocket)


app = FastAPI(title="Recreation System")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)
state = RecreationState()
connections = ConnectionManager()

app.mount("/user_static", StaticFiles(directory=USER_GUI_DIR), name="user_static")
app.mount(
    "/operator_static", StaticFiles(directory=OPERATOR_GUI_DIR), name="operator_static"
)


@app.get("/")
async def root() -> RedirectResponse:
    return RedirectResponse(url="/operator")


@app.get("/user")
async def user_gui() -> FileResponse:
    return FileResponse(USER_GUI_DIR / "index.html")


@app.get("/operator")
async def operator_gui() -> FileResponse:
    return FileResponse(OPERATOR_GUI_DIR / "index.html")


@app.get("/connect")
async def connect_gui() -> FileResponse:
    return FileResponse(OPERATOR_GUI_DIR / "connect.html")


@app.get("/api/state")
async def get_state() -> dict[str, Any]:
    return await state.snapshot()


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
    await connections.broadcast_state(snapshot)
    return {
        "participant": participant,
        "restored": restored,
        "state": snapshot,
    }


@app.post("/api/teams")
async def add_team(payload: TeamCreateRequest) -> dict[str, Any]:
    snapshot = await state.add_team(payload.name)
    await connections.broadcast_state(snapshot)
    return {"state": snapshot}


@app.delete("/api/teams/{team_name}")
async def delete_team(team_name: str) -> dict[str, Any]:
    snapshot = await state.delete_team(team_name)
    await connections.broadcast_state(snapshot)
    return {"state": snapshot}


@app.post("/api/participants/{participant_id}/team")
async def set_participant_team(
    participant_id: str, payload: ParticipantTeamRequest
) -> dict[str, Any]:
    snapshot = await state.set_participant_team(participant_id, payload.team)
    await connections.broadcast_state(snapshot)
    return {"state": snapshot}


@app.websocket("/ws/operator")
async def operator_websocket(websocket: WebSocket) -> None:
    await connections.connect_operator(websocket)
    await websocket.send_json(
        {"type": "state_snapshot", "payload": await state.snapshot()}
    )

    try:
        while True:
            message = await websocket.receive_json()
            message_type = message.get("type")

            if message_type == "start_session":
                snapshot = await state.start_session()
                await connections.broadcast_state(snapshot)
            elif message_type == "end_session":
                snapshot = await state.end_session()
                await connections.broadcast_state(snapshot)
            elif message_type == "ping":
                await websocket.send_json({"type": "pong"})
            else:
                await websocket.send_json(
                    {"type": "error", "message": "unknown_operator_command"}
                )
    except WebSocketDisconnect:
        await connections.disconnect_operator(websocket)


@app.websocket("/ws/user/{participant_id}")
async def user_websocket(websocket: WebSocket, participant_id: str) -> None:
    if not await state.has_participant(participant_id):
        await websocket.accept()
        await websocket.send_json({"type": "error", "message": "unknown_participant"})
        await websocket.close(code=1008)
        return

    await connections.connect_user(participant_id, websocket)
    snapshot = await state.set_participant_connection(participant_id, connected=True)
    await connections.broadcast_state(snapshot)

    try:
        while True:
            message = await websocket.receive_json()
            if message.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        await connections.disconnect_user(participant_id, websocket)
        snapshot = await state.set_participant_connection(participant_id, connected=False)
        await connections.broadcast_state(snapshot)
