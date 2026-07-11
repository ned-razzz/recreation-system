from __future__ import annotations

import asyncio
import json
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from src.recreation_service.main import (
    ConnectionManager,
    build_access_info,
    build_presentation_access_info,
    build_presentation_mvp,
    build_presentation_team_ranking,
    get_configured_base_url,
    OPERATOR_TOKEN,
    require_operator_token,
)


class FakeWebSocket:
    def __init__(self, *, delay: float = 0, fail: bool = False) -> None:
        self.delay = delay
        self.fail = fail
        self.accepted = False
        self.closed = False
        self.messages: list[str] = []

    async def accept(self) -> None:
        self.accepted = True

    async def send_text(self, message: str) -> None:
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.fail:
            raise RuntimeError("closed")
        self.messages.append(message)

    async def close(self, code: int = 1000) -> None:
        del code
        self.closed = True


def request_for(host: str = "127.0.0.1", port: int = 8000) -> Request:
    return Request(
        {
            "type": "http",
            "scheme": "http",
            "server": (host, port),
            "path": "/api/access-info",
            "query_string": b"",
            "headers": [],
        }
    )


class AccessInfoTest(unittest.TestCase):
    def test_detected_lan_address_is_used_for_local_request(self) -> None:
        with (
            patch.dict(os.environ, {}, clear=False),
            patch(
                "src.recreation_service.main.get_lan_ipv4_addresses",
                return_value=["192.168.10.25"],
            ),
        ):
            os.environ.pop("RECREATION_BASE_URL", None)
            access_info = build_access_info(request_for())

        self.assertEqual(
            access_info["recommended_user_url"],
            "http://192.168.10.25:8000/user?v=20260711-3",
        )

    def test_configured_base_url_controls_all_presentation_links(self) -> None:
        with patch.dict(
            os.environ,
            {"RECREATION_BASE_URL": "https://games.local:8443/"},
        ):
            access_info = build_presentation_access_info(request_for())

        self.assertEqual(
            access_info["participant_url"],
            "https://games.local:8443/user?v=20260711-3",
        )
        self.assertEqual(
            access_info["qr_code_url"],
            "https://games.local:8443/api/presentation/participant-access/qr.png",
        )
        self.assertEqual(
            access_info["connect_page_url"], "https://games.local:8443/connect"
        )

    def test_configured_base_url_rejects_paths(self) -> None:
        with patch.dict(
            os.environ,
            {"RECREATION_BASE_URL": "https://games.local/event"},
        ):
            with self.assertRaises(RuntimeError):
                get_configured_base_url()


class OperatorAuthenticationTest(unittest.TestCase):
    def test_valid_bearer_token_is_accepted(self) -> None:
        require_operator_token(f"Bearer {OPERATOR_TOKEN}")

    def test_missing_or_wrong_token_is_rejected(self) -> None:
        for authorization in (None, "", "Bearer wrong-token", OPERATOR_TOKEN):
            with self.subTest(authorization=authorization):
                with self.assertRaises(HTTPException) as raised:
                    require_operator_token(authorization)
                self.assertEqual(raised.exception.status_code, 401)


class PresentationTeamRankingTest(unittest.TestCase):
    def snapshot(self, status: str) -> dict[str, object]:
        return {
            "session": {"status": status},
            "teams": ["소망팀", "사랑팀", "은혜팀"],
            "participants": [
                {"nickname": "다윗", "team": "사랑팀"},
                {"nickname": "바울", "team": "은혜팀"},
                {"nickname": "루디아", "team": "사랑팀"},
            ],
            "scores": {
                "teams": [
                    {"team": "사랑팀", "score": 1000, "rank": 1},
                    {"team": "은혜팀", "score": 850, "rank": 2},
                    {"team": "소망팀", "score": 720, "rank": 3},
                ]
            },
        }

    def test_ranking_is_available_after_session_ends(self) -> None:
        response = build_presentation_team_ranking(
            self.snapshot("ended")  # type: ignore[arg-type]
        )

        self.assertEqual(
            response["rankings"],
            [
                {
                    "rank": 1,
                    "team": "사랑팀",
                    "score": 1000,
                    "nicknames": ["다윗", "루디아"],
                },
                {"rank": 2, "team": "은혜팀", "score": 850, "nicknames": ["바울"]},
                {"rank": 3, "team": "소망팀", "score": 720, "nicknames": []},
            ],
        )

    def test_ranking_is_available_while_session_is_active(self) -> None:
        response = build_presentation_team_ranking(
            self.snapshot("active")  # type: ignore[arg-type]
        )

        self.assertEqual(response["rankings"][0]["team"], "사랑팀")

    def test_ranking_is_blocked_before_session_starts(self) -> None:
        with self.assertRaises(HTTPException) as raised:
            build_presentation_team_ranking(
                self.snapshot("ready")  # type: ignore[arg-type]
            )

        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(raised.exception.detail, "session_not_started")


class PresentationMvpTest(unittest.TestCase):
    def test_mvp_is_available_while_active_and_after_session_ends(self) -> None:
        automatic_mvp = {
            "median_scorer": [{"nickname": "평균 득점자", "score": 50}],
            "quiz_challenger": [{"nickname": "도전자", "attempt_count": 3}],
            "activity_ace": [{"nickname": "활동왕", "activity_score": 80}],
        }
        ended_snapshot = {
            "session": {"status": "ended"},
            "results": {"automatic_mvp": automatic_mvp},
        }

        response = build_presentation_mvp(ended_snapshot)
        self.assertEqual(response["categories"], automatic_mvp)

        active_snapshot = {**ended_snapshot, "session": {"status": "active"}}
        active_response = build_presentation_mvp(active_snapshot)
        self.assertEqual(active_response["categories"], automatic_mvp)

    def test_mvp_is_blocked_before_session_starts(self) -> None:
        ready_snapshot = {
            "session": {"status": "ready"},
            "results": {"automatic_mvp": {}},
        }
        with self.assertRaises(HTTPException) as raised:
            build_presentation_mvp(ready_snapshot)
        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(raised.exception.detail, "session_not_started")


class ConnectionManagerTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.snapshot = {"value": 0}

        async def snapshot_provider() -> dict[str, int]:
            return dict(self.snapshot)

        self.manager = ConnectionManager(snapshot_provider)

    async def asyncTearDown(self) -> None:
        await self.manager.close()

    async def test_rapid_changes_are_coalesced_to_latest_snapshot(self) -> None:
        operator = FakeWebSocket()
        participant = FakeWebSocket()
        await self.manager.connect_operator(operator)  # type: ignore[arg-type]
        await self.manager.connect_user("P-1", participant)  # type: ignore[arg-type]

        for value in range(1, 6):
            self.snapshot = {"value": value}
            await self.manager.publish_state({"value": value})

        await asyncio.sleep(0.12)

        self.assertEqual(len(operator.messages), 1)
        self.assertEqual(len(participant.messages), 1)
        self.assertEqual(json.loads(operator.messages[0])["payload"], {"value": 5})

    async def test_slow_or_failed_socket_does_not_block_healthy_socket(self) -> None:
        healthy = FakeWebSocket()
        slow = FakeWebSocket(delay=0.1)
        await self.manager.connect_operator(healthy)  # type: ignore[arg-type]
        await self.manager.connect_user("P-slow", slow)  # type: ignore[arg-type]

        with patch(
            "src.recreation_service.main.WEBSOCKET_SEND_TIMEOUT_SECONDS", 0.01
        ):
            self.snapshot = {"value": 1}
            await self.manager.publish_state(self.snapshot)
            await asyncio.sleep(0.1)

        diagnostics = await self.manager.diagnostics()
        self.assertEqual(len(healthy.messages), 1)
        self.assertEqual(diagnostics["sockets"], 1)
        self.assertEqual(diagnostics["broadcast"]["last_failures"], 1)

    async def test_participant_is_disconnected_after_last_socket_only(self) -> None:
        first = FakeWebSocket()
        second = FakeWebSocket()
        await self.manager.connect_user("P-1", first)  # type: ignore[arg-type]
        await self.manager.connect_user("P-1", second)  # type: ignore[arg-type]

        self.assertFalse(
            await self.manager.disconnect_user("P-1", first)  # type: ignore[arg-type]
        )
        self.assertTrue(
            await self.manager.disconnect_user("P-1", second)  # type: ignore[arg-type]
        )

    async def test_failed_last_user_socket_updates_connection_state(self) -> None:
        connection_updates: list[tuple[str, bool]] = []

        async def update_connection(participant_id: str, connected: bool) -> dict[str, int]:
            connection_updates.append((participant_id, connected))
            return {"value": 2}

        manager = ConnectionManager(
            lambda: asyncio.sleep(0, result={"value": 1}),
            update_connection,
        )
        failed = FakeWebSocket(fail=True)
        await manager.connect_user("P-failed", failed)  # type: ignore[arg-type]

        await manager.publish_state({"value": 1})
        await asyncio.sleep(0.15)

        self.assertEqual(connection_updates, [("P-failed", False)])
        await manager.close()


if __name__ == "__main__":
    unittest.main()
