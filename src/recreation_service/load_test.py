from __future__ import annotations

import argparse
import asyncio
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import websockets


ROOT_DIR = Path(__file__).resolve().parents[2]


def available_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def request_json(
    base_url: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(
        f"{base_url}{path}",
        data=data,
        headers={"Content-Type": "application/json"} if data else {},
        method="POST" if data is not None else "GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def wait_for_server(base_url: str, timeout: float = 15) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            status, payload = request_json(base_url, "/api/health")
            if status == 200 and payload.get("status") == "ok":
                return
        except (OSError, ValueError):
            pass
        time.sleep(0.1)
    raise RuntimeError("server_start_timeout")


async def receive_snapshot(websocket: Any, predicate: Any, timeout: float = 10) -> dict:
    deadline = time.monotonic() + timeout
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("state_snapshot_timeout")
        message = json.loads(await asyncio.wait_for(websocket.recv(), remaining))
        if message.get("type") != "state_snapshot":
            continue
        snapshot = message["payload"]
        if predicate(snapshot):
            return snapshot


async def run_load_test(participants: int, duration: float) -> dict[str, Any]:
    port = available_port()
    base_url = f"http://127.0.0.1:{port}"
    websocket_base_url = f"ws://127.0.0.1:{port}"
    started_at = time.perf_counter()

    with tempfile.TemporaryDirectory() as temporary_directory:
        environment = os.environ.copy()
        environment["RECREATION_DB_PATH"] = str(
            Path(temporary_directory) / "load-test.sqlite3"
        )
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "src.recreation_service.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--workers",
                "1",
                "--ws-ping-interval",
                "20",
                "--ws-ping-timeout",
                "20",
                "--no-access-log",
            ],
            cwd=ROOT_DIR,
            env=environment,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        operator = None
        user_sockets: list[Any] = []
        executor = ThreadPoolExecutor(max_workers=min(participants, 150))
        try:
            await asyncio.to_thread(wait_for_server, base_url)
            operator = await websockets.connect(
                f"{websocket_base_url}/ws/operator", max_size=2**24
            )
            await receive_snapshot(operator, lambda _: True)
            await operator.send(json.dumps({"type": "start_session"}))
            await receive_snapshot(
                operator, lambda snapshot: snapshot["session"]["status"] == "active"
            )

            join_started_at = time.perf_counter()
            loop = asyncio.get_running_loop()
            join_results = await asyncio.gather(
                *(
                    loop.run_in_executor(
                        executor,
                        request_json,
                        base_url,
                        "/api/participants/join",
                        {
                            "nickname": f"user-{index}",
                            "real_name": f"name-{index}",
                        },
                    )
                    for index in range(participants)
                )
            )
            participant_ids = [
                payload["participant"]["participant_id"]
                for status, payload in join_results
                if status == 200
            ]
            if len(participant_ids) != participants:
                raise AssertionError("not_all_participants_joined")
            join_seconds = time.perf_counter() - join_started_at

            connect_started_at = time.perf_counter()
            user_sockets = list(
                await asyncio.gather(
                    *(
                        websockets.connect(
                            f"{websocket_base_url}/ws/user/{participant_id}",
                            max_size=2**24,
                            open_timeout=30,
                        )
                        for participant_id in participant_ids
                    )
                )
            )
            connect_seconds = time.perf_counter() - connect_started_at

            status, _ = await asyncio.to_thread(
                request_json, base_url, "/api/quiz/start-question", {}
            )
            if status != 200:
                raise AssertionError("question_start_failed")

            answer_started_at = time.perf_counter()
            answer_results = await asyncio.gather(
                *(
                    loop.run_in_executor(
                        executor,
                        request_json,
                        base_url,
                        "/api/quiz/answer",
                        {"participant_id": participant_id},
                    )
                    for participant_id in participant_ids
                )
            )
            accepted = [
                payload["state"]["quiz"]["candidate"]["participant_id"]
                for status, payload in answer_results
                if status == 200
            ]
            rejected = [status for status, _ in answer_results if status == 409]
            if len(accepted) != 1 or len(rejected) != participants - 1:
                raise AssertionError("first_answer_invariant_failed")
            winner_id = accepted[0]

            await asyncio.gather(
                *(
                    receive_snapshot(
                        websocket,
                        lambda snapshot, expected=winner_id: (
                            (snapshot["quiz"].get("candidate") or {}).get(
                                "participant_id"
                            )
                            == expected
                        ),
                    )
                    for websocket in user_sockets
                ),
                receive_snapshot(
                    operator,
                    lambda snapshot: (snapshot["quiz"].get("candidate") or {}).get(
                        "participant_id"
                    )
                    == winner_id,
                ),
            )
            answer_seconds = time.perf_counter() - answer_started_at

            reconnect_count = max(1, int(participants * 0.3))
            reconnect_started_at = time.perf_counter()
            reconnecting_sockets = user_sockets[:reconnect_count]
            await asyncio.gather(
                *(websocket.close() for websocket in reconnecting_sockets)
            )
            replacements = list(
                await asyncio.gather(
                    *(
                        websockets.connect(
                            f"{websocket_base_url}/ws/user/{participant_id}",
                            max_size=2**24,
                            open_timeout=10,
                        )
                        for participant_id in participant_ids[:reconnect_count]
                    )
                )
            )
            await asyncio.gather(
                *(
                    receive_snapshot(
                        websocket,
                        lambda snapshot, expected=winner_id: (
                            (snapshot["quiz"].get("candidate") or {}).get(
                                "participant_id"
                            )
                            == expected
                        ),
                    )
                    for websocket in replacements
                )
            )
            user_sockets[:reconnect_count] = replacements
            reconnect_seconds = time.perf_counter() - reconnect_started_at
            if reconnect_seconds > 10:
                raise AssertionError("websocket_reconnect_timeout")

            await asyncio.sleep(duration)
            open_sockets = sum(
                websocket.state.name == "OPEN" for websocket in user_sockets
            )
            if open_sockets != participants or operator.state.name != "OPEN":
                raise AssertionError("websocket_disconnected_during_soak")

            health_status, health = await asyncio.to_thread(
                request_json, base_url, "/api/health"
            )
            if health_status != 200:
                raise AssertionError("health_check_failed")

            return {
                "participants": participants,
                "join_seconds": round(join_seconds, 3),
                "websocket_connect_seconds": round(connect_seconds, 3),
                "answer_and_propagation_seconds": round(answer_seconds, 3),
                "reconnected_sockets": reconnect_count,
                "reconnect_seconds": round(reconnect_seconds, 3),
                "soak_seconds": duration,
                "open_user_sockets": open_sockets,
                "winner_id": winner_id,
                "health": health,
                "total_seconds": round(time.perf_counter() - started_at, 3),
            }
        finally:
            await asyncio.gather(
                *(websocket.close() for websocket in user_sockets),
                return_exceptions=True,
            )
            if operator is not None:
                await operator.close()
            executor.shutdown(wait=True, cancel_futures=True)
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run a live HTTP/WebSocket load test against a temporary server."
    )
    parser.add_argument("--participants", type=int, default=150)
    parser.add_argument("--duration", type=float, default=10)
    arguments = parser.parse_args()

    if arguments.participants < 1 or arguments.participants > 500:
        parser.error("--participants must be between 1 and 500")
    if arguments.duration < 0:
        parser.error("--duration must be non-negative")

    result = asyncio.run(
        run_load_test(arguments.participants, arguments.duration)
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
