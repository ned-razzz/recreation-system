from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from uuid import uuid4

from fastapi import HTTPException


DEFAULT_DB_PATH = Path(__file__).resolve().parent / "recreation.sqlite3"
SQLITE_TIMEOUT_SECONDS = 5.0
WRONG_ANSWER_LIMIT = 2
RESET_TABLES = (
    "result_confirmation",
    "score_events",
    "wrong_limits",
    "quiz_answers",
    "participants",
    "teams",
)


class RecreationRepository:
    def __init__(self, db_path: Path | str | None = None) -> None:
        self.db_path = Path(
            db_path or os.environ.get("RECREATION_DB_PATH", DEFAULT_DB_PATH)
        )
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def snapshot(self) -> dict[str, Any]:
        with self._connect() as connection:
            return self._snapshot(connection)

    def health(self) -> dict[str, Any]:
        with self._connect() as connection:
            connection.execute("SELECT 1").fetchone()
            journal_mode = connection.execute("PRAGMA journal_mode").fetchone()[0]
            return {"status": "ok", "journal_mode": journal_mode}

    def join_participant(
        self, nickname: str, real_name: str, participant_id: str | None
    ) -> tuple[dict[str, Any], bool, dict[str, Any]]:
        normalized_nickname = self._required_text(nickname, "nickname_required")
        normalized_real_name = self._required_text(real_name, "real_name_required")

        with self._connect(write=True) as connection:
            self._assert_session_active(connection)

            restored = False
            now = self._now()
            participant = None
            if participant_id:
                participant = connection.execute(
                    """
                    SELECT participant_id FROM participants
                    WHERE participant_id = ? AND is_dummy = 0
                    """,
                    (participant_id,),
                ).fetchone()

            if participant:
                restored = True
                connection.execute(
                    """
                    UPDATE participants
                    SET nickname = ?, real_name = ?, connection_status = ?, last_seen_at = ?
                    WHERE participant_id = ?
                    """,
                    (
                        normalized_nickname,
                        normalized_real_name,
                        "connected",
                        now,
                        participant_id,
                    ),
                )
            else:
                participant_id = f"P-{uuid4().hex[:8].upper()}"
                connection.execute(
                    """
                    INSERT INTO participants (
                        participant_id, nickname, real_name, connection_status,
                        joined_at, last_seen_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        participant_id,
                        normalized_nickname,
                        normalized_real_name,
                        "connected",
                        now,
                        now,
                    ),
                )

            snapshot = self._snapshot(connection)
            return self._participant_from_snapshot(snapshot, participant_id), restored, snapshot

    def add_dummy_participant(
        self, nickname: str, real_name: str
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        normalized_nickname = self._required_text(nickname, "nickname_required")
        normalized_real_name = self._required_text(real_name, "real_name_required")

        with self._connect(write=True) as connection:
            self._assert_session_not_ended(connection)
            participant_id = f"D-{uuid4().hex[:8].upper()}"
            now = self._now()
            connection.execute(
                """
                INSERT INTO participants (
                    participant_id, nickname, real_name, connection_status,
                    joined_at, last_seen_at, is_dummy
                )
                VALUES (?, ?, ?, 'dummy', ?, ?, 1)
                """,
                (
                    participant_id,
                    normalized_nickname,
                    normalized_real_name,
                    now,
                    now,
                ),
            )
            snapshot = self._snapshot(connection)
            return self._participant_from_snapshot(snapshot, participant_id), snapshot

    def delete_dummy_participant(self, participant_id: str) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            session = self._get_session(connection)
            participant = self._get_participant_row(connection, participant_id)
            if not participant:
                raise HTTPException(status_code=404, detail="unknown_participant")
            if not participant["is_dummy"]:
                raise HTTPException(status_code=409, detail="not_dummy_participant")

            replacement_status = (
                "accepting" if session["status"] == "active" else "idle"
            )
            connection.execute(
                """
                UPDATE quiz_state
                SET status = ?, candidate_participant_id = NULL,
                    candidate_received_at = NULL, judged_at = NULL, last_result = NULL
                WHERE candidate_participant_id = ?
                """,
                (replacement_status, participant_id),
            )
            connection.execute(
                "DELETE FROM result_confirmation WHERE mvp_participant_id = ?",
                (participant_id,),
            )
            connection.execute(
                "DELETE FROM score_events WHERE participant_id = ?",
                (participant_id,),
            )
            connection.execute(
                "DELETE FROM wrong_limits WHERE participant_id = ?",
                (participant_id,),
            )
            connection.execute(
                "DELETE FROM quiz_answers WHERE participant_id = ?",
                (participant_id,),
            )
            connection.execute(
                "DELETE FROM participants WHERE participant_id = ?",
                (participant_id,),
            )
            return self._snapshot(connection)

    def set_participant_connection(
        self, participant_id: str, connected: bool
    ) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            participant = self._get_participant_row(connection, participant_id)
            if participant and not participant["is_dummy"]:
                session = self._get_session(connection)
                connection_status = (
                    "session_ended"
                    if session["status"] == "ended"
                    else "connected"
                    if connected
                    else "disconnected"
                )
                connection.execute(
                    """
                    UPDATE participants
                    SET connection_status = ?, last_seen_at = ?
                    WHERE participant_id = ?
                    """,
                    (connection_status, self._now(), participant_id),
                )
            return self._snapshot(connection)

    def has_connectable_participant(self, participant_id: str) -> bool:
        with self._connect() as connection:
            participant = self._get_participant_row(connection, participant_id)
            return bool(participant and not participant["is_dummy"])

    def add_team(self, name: str) -> dict[str, Any]:
        normalized_name = self._required_text(name, "team_required")

        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            if self._get_team_row(connection, normalized_name):
                raise HTTPException(status_code=409, detail="team_duplicate")

            connection.execute(
                "INSERT INTO teams (name, created_at) VALUES (?, ?)",
                (normalized_name, self._now()),
            )
            return self._snapshot(connection)

    def delete_team(self, name: str) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            if not self._get_team_row(connection, name):
                raise HTTPException(status_code=404, detail="unknown_team")

            connection.execute(
                "UPDATE participants SET team_name = NULL WHERE team_name = ?",
                (name,),
            )
            connection.execute("DELETE FROM teams WHERE name = ?", (name,))
            return self._snapshot(connection)

    def set_participant_team(
        self, participant_id: str, team: str | None
    ) -> dict[str, Any]:
        normalized_team = (
            self._required_text(team, "team_required") if team is not None else None
        )

        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            if not self._get_participant_row(connection, participant_id):
                raise HTTPException(status_code=404, detail="unknown_participant")

            if normalized_team is not None and not self._get_team_row(
                connection, normalized_team
            ):
                raise HTTPException(status_code=404, detail="unknown_team")

            connection.execute(
                "UPDATE participants SET team_name = ? WHERE participant_id = ?",
                (normalized_team, participant_id),
            )
            return self._snapshot(connection)

    def start_session(self) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            session = self._get_session(connection)
            if session["status"] != "ended":
                now = self._now()
                connection.execute(
                    """
                    UPDATE session
                    SET status = ?, started_at = COALESCE(started_at, ?), ended_at = NULL
                    WHERE id = 1
                    """,
                    ("active", now),
                )
            return self._snapshot(connection)

    def end_session(self) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            now = self._now()
            connection.execute(
                "UPDATE session SET status = ?, ended_at = ? WHERE id = 1",
                ("ended", now),
            )
            connection.execute(
                """
                UPDATE participants
                SET connection_status = ?, last_seen_at = ?
                WHERE is_dummy = 0
                """,
                ("session_ended", now),
            )
            return self._snapshot(connection)

    def reset_session(self) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            session = self._get_session(connection)
            if session["status"] != "ended":
                raise HTTPException(status_code=409, detail="session_not_ended")

            connection.execute(
                """
                UPDATE quiz_state
                SET question_number = 0, status = 'idle', accepting_started_at = NULL,
                    candidate_participant_id = NULL, candidate_received_at = NULL,
                    judged_at = NULL, last_result = NULL
                WHERE id = 1
                """
            )
            for table in RESET_TABLES:
                connection.execute(f"DELETE FROM {table}")
            connection.execute(
                """
                UPDATE session
                SET status = 'ready', started_at = NULL, ended_at = NULL
                WHERE id = 1
                """
            )
            return self._snapshot(connection)

    def start_question(self) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            quiz = self._get_quiz_state(connection)
            now = self._now()
            connection.execute("DELETE FROM wrong_limits")
            connection.execute(
                """
                UPDATE quiz_state
                SET question_number = ?, status = ?, accepting_started_at = ?,
                    candidate_participant_id = NULL, candidate_received_at = NULL,
                    judged_at = NULL, last_result = NULL
                WHERE id = 1
                """,
                (quiz["question_number"] + 1, "accepting", now),
            )
            return self._snapshot(connection)

    def reopen_question(self) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            quiz = self._get_quiz_state(connection)
            if quiz["question_number"] < 1:
                raise HTTPException(status_code=409, detail="question_not_started")

            connection.execute(
                """
                UPDATE quiz_state
                SET status = ?, accepting_started_at = ?,
                    candidate_participant_id = NULL, candidate_received_at = NULL,
                    judged_at = NULL, last_result = NULL
                WHERE id = 1
                """,
                ("accepting", self._now()),
            )
            return self._snapshot(connection)

    def submit_answer(self, participant_id: str) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            participant = self._get_participant_row(connection, participant_id)
            if not participant:
                raise HTTPException(status_code=404, detail="unknown_participant")
            if participant["is_dummy"]:
                raise HTTPException(
                    status_code=409, detail="dummy_participant_cannot_answer"
                )

            if self._wrong_limit_remaining(connection, participant_id) > 0:
                raise HTTPException(status_code=409, detail="answer_blocked")

            now = self._now()
            accepted = connection.execute(
                """
                UPDATE quiz_state
                SET status = ?, candidate_participant_id = ?, candidate_received_at = ?
                WHERE id = 1
                    AND status = 'accepting'
                    AND candidate_participant_id IS NULL
                """,
                ("candidate_selected", participant_id, now),
            )
            if accepted.rowcount != 1:
                quiz = self._get_quiz_state(connection)
                detail = (
                    "candidate_already_selected"
                    if quiz["candidate_participant_id"]
                    else "answer_not_accepting"
                )
                raise HTTPException(status_code=409, detail=detail)

            question_number = self._get_quiz_state(connection)["question_number"]
            self._decrement_wrong_limits(connection)
            connection.execute(
                """
                INSERT INTO quiz_answers (
                    answer_id, question_number, participant_id, received_at, accepted
                )
                VALUES (?, ?, ?, ?, 1)
                """,
                (
                    f"QA-{uuid4().hex[:10].upper()}",
                    question_number,
                    participant_id,
                    now,
                ),
            )
            return self._snapshot(connection)

    def judge_answer(self, result: str) -> dict[str, Any]:
        normalized_result = result.strip().lower()
        if normalized_result not in {"correct", "wrong"}:
            raise HTTPException(status_code=400, detail="invalid_judgment")

        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            quiz = self._get_quiz_state(connection)
            candidate_id = quiz["candidate_participant_id"]
            if not candidate_id:
                raise HTTPException(status_code=409, detail="candidate_required")

            now = self._now()
            status = "judged_correct" if normalized_result == "correct" else "judged_wrong"
            connection.execute(
                """
                UPDATE quiz_state
                SET status = ?, judged_at = ?, last_result = ?
                WHERE id = 1
                """,
                (status, now, normalized_result),
            )
            if normalized_result == "correct":
                connection.execute(
                    """
                    UPDATE participants
                    SET correct_count = correct_count + 1
                    WHERE participant_id = ?
                    """,
                    (candidate_id,),
                )
            else:
                connection.execute(
                    """
                    INSERT INTO wrong_limits (participant_id, remaining_attempts, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(participant_id) DO UPDATE SET
                        remaining_attempts = excluded.remaining_attempts,
                        updated_at = excluded.updated_at
                    """,
                    (candidate_id, WRONG_ANSWER_LIMIT, now),
                )

            return self._snapshot(connection)

    def add_score(
        self,
        participant_id: str,
        points: int,
        reason: str | None,
        score_type: str = "general",
    ) -> dict[str, Any]:
        normalized_score_type = self._score_type(score_type)
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            if not self._get_participant_row(connection, participant_id):
                raise HTTPException(status_code=404, detail="unknown_participant")

            now = self._now()
            connection.execute(
                """
                INSERT INTO score_events (
                    score_id, participant_id, points, reason, score_type,
                    created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"SC-{uuid4().hex[:10].upper()}",
                    participant_id,
                    points,
                    (reason or "").strip(),
                    normalized_score_type,
                    now,
                    now,
                ),
            )
            return self._snapshot(connection)

    def update_score(
        self,
        score_id: str,
        points: int,
        reason: str | None,
        score_type: str | None = None,
    ) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            existing = connection.execute(
                "SELECT score_id, score_type FROM score_events WHERE score_id = ?",
                (score_id,),
            ).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="unknown_score")

            normalized_score_type = (
                self._score_type(score_type)
                if score_type is not None
                else existing["score_type"]
            )
            connection.execute(
                """
                UPDATE score_events
                SET points = ?, reason = ?, score_type = ?, updated_at = ?
                WHERE score_id = ?
                """,
                (
                    points,
                    (reason or "").strip(),
                    normalized_score_type,
                    self._now(),
                    score_id,
                ),
            )
            return self._snapshot(connection)

    def delete_score(self, score_id: str) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            deleted = connection.execute(
                "DELETE FROM score_events WHERE score_id = ?",
                (score_id,),
            )
            if deleted.rowcount == 0:
                raise HTTPException(status_code=404, detail="unknown_score")
            return self._snapshot(connection)

    def confirm_mvp(self, participant_id: str) -> dict[str, Any]:
        with self._connect(write=True) as connection:
            self._assert_session_active(connection)
            if not self._get_participant_row(connection, participant_id):
                raise HTTPException(status_code=404, detail="unknown_participant")

            connection.execute(
                """
                INSERT INTO result_confirmation (id, mvp_participant_id, confirmed_at)
                VALUES (1, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    mvp_participant_id = excluded.mvp_participant_id,
                    confirmed_at = excluded.confirmed_at
                """,
                (participant_id, self._now()),
            )
            return self._snapshot(connection)

    def _initialize(self) -> None:
        connection = sqlite3.connect(self.db_path, timeout=SQLITE_TIMEOUT_SECONDS)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA synchronous = NORMAL")
        try:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS session (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    status TEXT NOT NULL,
                    started_at TEXT,
                    ended_at TEXT
                );

                CREATE TABLE IF NOT EXISTS teams (
                    name TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS participants (
                    participant_id TEXT PRIMARY KEY,
                    nickname TEXT NOT NULL,
                    real_name TEXT NOT NULL,
                    connection_status TEXT NOT NULL,
                    joined_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    team_name TEXT REFERENCES teams(name) ON DELETE SET NULL,
                    correct_count INTEGER NOT NULL DEFAULT 0,
                    is_dummy INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS quiz_state (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    question_number INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    accepting_started_at TEXT,
                    candidate_participant_id TEXT REFERENCES participants(participant_id),
                    candidate_received_at TEXT,
                    judged_at TEXT,
                    last_result TEXT
                );

                CREATE TABLE IF NOT EXISTS quiz_answers (
                    answer_id TEXT PRIMARY KEY,
                    question_number INTEGER NOT NULL,
                    participant_id TEXT NOT NULL REFERENCES participants(participant_id),
                    received_at TEXT NOT NULL,
                    accepted INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS wrong_limits (
                    participant_id TEXT PRIMARY KEY REFERENCES participants(participant_id),
                    remaining_attempts INTEGER NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS score_events (
                    score_id TEXT PRIMARY KEY,
                    participant_id TEXT NOT NULL REFERENCES participants(participant_id),
                    points INTEGER NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    score_type TEXT NOT NULL DEFAULT 'general',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS result_confirmation (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    mvp_participant_id TEXT REFERENCES participants(participant_id),
                    confirmed_at TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_participants_joined_at
                    ON participants(joined_at, participant_id);
                CREATE INDEX IF NOT EXISTS idx_score_events_participant
                    ON score_events(participant_id);
                CREATE INDEX IF NOT EXISTS idx_score_events_created_at
                    ON score_events(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_quiz_answers_question
                    ON quiz_answers(question_number, participant_id);
                """
            )
            # Older databases allowed only one accepted candidate per question.
            # A reopened question must accept another candidate after a wrong answer.
            connection.execute(
                "DROP INDEX IF EXISTS uq_quiz_answers_accepted_question"
            )
            score_event_columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(score_events)")
            }
            if "score_type" not in score_event_columns:
                connection.execute(
                    "ALTER TABLE score_events "
                    "ADD COLUMN score_type TEXT NOT NULL DEFAULT 'general'"
                )
            participant_columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(participants)")
            }
            if "is_dummy" not in participant_columns:
                connection.execute(
                    "ALTER TABLE participants "
                    "ADD COLUMN is_dummy INTEGER NOT NULL DEFAULT 0"
                )
            connection.execute(
                """
                INSERT OR IGNORE INTO session (id, status, started_at, ended_at)
                VALUES (1, 'ready', NULL, NULL)
                """
            )
            connection.execute(
                """
                INSERT OR IGNORE INTO quiz_state (
                    id, question_number, status, accepting_started_at,
                    candidate_participant_id, candidate_received_at, judged_at, last_result
                )
                VALUES (1, 0, 'idle', NULL, NULL, NULL, NULL, NULL)
                """
            )
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    @contextmanager
    def _connect(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(
            self.db_path,
            timeout=SQLITE_TIMEOUT_SECONDS,
        )
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")
        connection.execute("PRAGMA synchronous = NORMAL")
        try:
            connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _snapshot(self, connection: sqlite3.Connection) -> dict[str, Any]:
        session = dict(self._get_session(connection))
        teams = [
            row["name"]
            for row in connection.execute(
                "SELECT name FROM teams ORDER BY created_at, name"
            ).fetchall()
        ]
        quiz = dict(self._get_quiz_state(connection))
        wrong_limits = {
            row["participant_id"]: row["remaining_attempts"]
            for row in connection.execute(
                "SELECT participant_id, remaining_attempts FROM wrong_limits"
            ).fetchall()
        }
        score_totals = self._score_totals(connection)
        raw_participants = [
            dict(row)
            for row in connection.execute(
                """
                SELECT participant_id, nickname, real_name, connection_status,
                    joined_at, last_seen_at, team_name, correct_count, is_dummy
                FROM participants
                ORDER BY joined_at, participant_id
                """
            ).fetchall()
        ]
        team_scores = self._team_scores(teams, raw_participants, score_totals)
        participants = [
            self._participant_snapshot(
                participant, score_totals, team_scores, wrong_limits, quiz
            )
            for participant in raw_participants
        ]
        participant_rankings = self._rank_participants(participants)
        team_rankings = self._rank_teams(teams, team_scores)
        score_events = self._score_event_snapshots(connection)
        results = self._result_snapshot(
            connection, participants, participant_rankings, team_rankings
        )
        candidate = self._candidate_snapshot(quiz, participants)

        quiz_snapshot = {
            "question_number": quiz["question_number"],
            "status": quiz["status"],
            "accepting_started_at": quiz["accepting_started_at"],
            "candidate": candidate,
            "candidate_received_at": quiz["candidate_received_at"],
            "judged_at": quiz["judged_at"],
            "last_result": quiz["last_result"],
        }

        return {
            "session": session,
            "participants": participants,
            "participant_count": len(participants),
            "teams": teams,
            "quiz": quiz_snapshot,
            "score_events": score_events,
            "scores": {
                "participants": participant_rankings,
                "teams": team_rankings,
            },
            "results": results,
        }

    def _participant_snapshot(
        self,
        participant: dict[str, Any],
        score_totals: dict[str, int],
        team_scores: dict[str, int],
        wrong_limits: dict[str, int],
        quiz: dict[str, Any],
    ) -> dict[str, Any]:
        participant_id = participant["participant_id"]
        team = participant["team_name"]
        wrong_limit_remaining = wrong_limits.get(participant_id, 0)
        response_status, can_answer = self._response_state(
            participant_id, wrong_limit_remaining, quiz
        )
        return {
            "participant_id": participant_id,
            "nickname": participant["nickname"],
            "real_name": participant["real_name"],
            "connection_status": participant["connection_status"],
            "joined_at": participant["joined_at"],
            "last_seen_at": participant["last_seen_at"],
            "team": team,
            "score": score_totals.get(participant_id, 0),
            "team_score": team_scores.get(team, 0) if team else 0,
            "correct_count": participant["correct_count"],
            "response_status": response_status,
            "can_answer": can_answer,
            "wrong_limit_remaining": wrong_limit_remaining,
            "is_dummy": bool(participant["is_dummy"]),
        }

    def _response_state(
        self, participant_id: str, wrong_limit_remaining: int, quiz: dict[str, Any]
    ) -> tuple[str, bool]:
        if wrong_limit_remaining > 0:
            return "wrong_limited", False

        status = quiz["status"]
        candidate_id = quiz["candidate_participant_id"]
        if status == "accepting":
            return "answer_available", True
        if candidate_id == participant_id and status == "candidate_selected":
            return "judgment_pending", False
        if candidate_id == participant_id and status == "judged_correct":
            return "judged_correct", False
        if candidate_id == participant_id and status == "judged_wrong":
            return "judged_wrong", False
        if status == "candidate_selected":
            return "candidate_selected", False
        return "unavailable", False

    def _score_totals(self, connection: sqlite3.Connection) -> dict[str, int]:
        return {
            row["participant_id"]: row["score"]
            for row in connection.execute(
                """
                SELECT participant_id, COALESCE(SUM(points), 0) AS score
                FROM score_events
                GROUP BY participant_id
                """
            ).fetchall()
        }

    def _team_scores(
        self,
        teams: list[str],
        participants: list[dict[str, Any]],
        score_totals: dict[str, int],
    ) -> dict[str, int]:
        team_scores = {team: 0 for team in teams}
        for participant in participants:
            team = participant["team_name"]
            if team:
                team_scores[team] = team_scores.get(team, 0) + score_totals.get(
                    participant["participant_id"], 0
                )
        return team_scores

    def _rank_participants(
        self, participants: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        rows = [
            {
                "participant_id": participant["participant_id"],
                "nickname": participant["nickname"],
                "team": participant["team"],
                "score": participant["score"],
                "correct_count": participant["correct_count"],
            }
            for participant in participants
        ]
        return self._assign_ranks(
            sorted(rows, key=lambda item: (-item["score"], item["nickname"]))
        )

    def _rank_teams(
        self, teams: list[str], team_scores: dict[str, int]
    ) -> list[dict[str, Any]]:
        rows = [{"team": team, "score": team_scores.get(team, 0)} for team in teams]
        return self._assign_ranks(
            sorted(rows, key=lambda item: (-item["score"], item["team"]))
        )

    def _assign_ranks(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        previous_score: int | None = None
        previous_rank = 0
        for index, row in enumerate(rows, start=1):
            if previous_score is None or row["score"] != previous_score:
                previous_rank = index
                previous_score = row["score"]
            row["rank"] = previous_rank
        return rows

    def _score_event_snapshots(
        self, connection: sqlite3.Connection
    ) -> list[dict[str, Any]]:
        return [
            {
                "score_id": row["score_id"],
                "participant_id": row["participant_id"],
                "nickname": row["nickname"],
                "team": row["team_name"],
                "points": row["points"],
                "reason": row["reason"],
                "score_type": row["score_type"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
            }
            for row in connection.execute(
                """
                SELECT score_events.score_id, score_events.participant_id,
                    participants.nickname, participants.team_name, score_events.points,
                    score_events.reason, score_events.score_type,
                    score_events.created_at, score_events.updated_at
                FROM score_events
                JOIN participants
                    ON participants.participant_id = score_events.participant_id
                ORDER BY score_events.created_at DESC
                """
            ).fetchall()
        ]

    def _result_snapshot(
        self,
        connection: sqlite3.Connection,
        participants: list[dict[str, Any]],
        participant_rankings: list[dict[str, Any]],
        team_rankings: list[dict[str, Any]],
    ) -> dict[str, Any]:
        winning_team = team_rankings[0] if team_rankings else None
        winning_team_candidates = (
            [
                row
                for row in team_rankings
                if winning_team and row["score"] == winning_team["score"]
            ]
            if winning_team
            else []
        )
        median_score_candidates: list[dict[str, Any]] = []
        if participant_rankings:
            scores = sorted(row["score"] for row in participant_rankings)
            middle = len(scores) // 2
            median_scores = (
                {scores[middle]}
                if len(scores) % 2
                else {scores[middle - 1], scores[middle]}
            )
            median_score_candidates = sorted(
                (
                    row
                    for row in participant_rankings
                    if row["score"] in median_scores
                ),
                key=lambda row: (row["score"], row["nickname"]),
            )
        quiz_attempt_counts = {
            row["participant_id"]: row["attempt_count"]
            for row in connection.execute(
                """
                SELECT participant_id, COUNT(*) AS attempt_count
                FROM quiz_answers
                WHERE accepted = 1
                GROUP BY participant_id
                """
            ).fetchall()
        }
        activity_scores = {
            row["participant_id"]: row["activity_score"]
            for row in connection.execute(
                """
                SELECT participant_id, COALESCE(SUM(points), 0) AS activity_score
                FROM score_events
                WHERE score_type = 'activity'
                GROUP BY participant_id
                """
            ).fetchall()
        }

        def metric_candidates(
            values: dict[str, int], metric_name: str
        ) -> list[dict[str, Any]]:
            top_value = max(values.values(), default=0)
            if top_value <= 0:
                return []
            candidates = []
            for participant in participants:
                if values.get(participant["participant_id"], 0) != top_value:
                    continue
                candidate = self._ranking_participant(participant)
                candidate[metric_name] = top_value
                candidates.append(candidate)
            return sorted(candidates, key=lambda row: row["nickname"])

        automatic_mvp = {
            "median_scorer": median_score_candidates,
            "quiz_challenger": metric_candidates(quiz_attempt_counts, "attempt_count"),
            "activity_ace": metric_candidates(activity_scores, "activity_score"),
        }
        top_correct_count = max(
            (participant["correct_count"] for participant in participants), default=0
        )
        correct_count_candidates = [
            self._ranking_participant(participant)
            for participant in participants
            if top_correct_count > 0
            and participant["correct_count"] == top_correct_count
        ]
        winning_team_top_candidates = []
        if winning_team:
            winning_team_participants = [
                participant
                for participant in participants
                if participant["team"] == winning_team["team"]
            ]
            winning_team_top_score = max(
                (participant["score"] for participant in winning_team_participants),
                default=None,
            )
            winning_team_top_candidates = [
                self._ranking_participant(participant)
                for participant in winning_team_participants
                if participant["score"] == winning_team_top_score
            ]

        confirmation = connection.execute(
            "SELECT mvp_participant_id, confirmed_at FROM result_confirmation WHERE id = 1"
        ).fetchone()
        confirmed_mvp = None
        if confirmation and confirmation["mvp_participant_id"]:
            confirmed_mvp = next(
                (
                    self._ranking_participant(participant)
                    for participant in participants
                    if participant["participant_id"] == confirmation["mvp_participant_id"]
                ),
                None,
            )
            if confirmed_mvp:
                confirmed_mvp["confirmed_at"] = confirmation["confirmed_at"]

        return {
            "team_rankings": team_rankings,
            "participant_rankings": participant_rankings,
            "winning_team": winning_team,
            "winning_team_candidates": winning_team_candidates,
            "mvp_candidates": {
                "median_score": median_score_candidates,
                "top_correct_count": correct_count_candidates,
                "winning_team_top_score": winning_team_top_candidates,
            },
            "automatic_mvp": automatic_mvp,
            "confirmed_mvp": confirmed_mvp,
        }

    def _ranking_participant(self, participant: dict[str, Any]) -> dict[str, Any]:
        return {
            "participant_id": participant["participant_id"],
            "nickname": participant["nickname"],
            "team": participant["team"],
            "score": participant["score"],
            "correct_count": participant["correct_count"],
        }

    def _candidate_snapshot(
        self, quiz: dict[str, Any], participants: list[dict[str, Any]]
    ) -> dict[str, Any] | None:
        candidate_id = quiz["candidate_participant_id"]
        if not candidate_id:
            return None
        for participant in participants:
            if participant["participant_id"] == candidate_id:
                return {
                    "participant_id": participant["participant_id"],
                    "nickname": participant["nickname"],
                    "team": participant["team"],
                    "score": participant["score"],
                    "correct_count": participant["correct_count"],
                }
        return None

    def _get_session(self, connection: sqlite3.Connection) -> sqlite3.Row:
        return connection.execute("SELECT * FROM session WHERE id = 1").fetchone()

    def _get_quiz_state(self, connection: sqlite3.Connection) -> sqlite3.Row:
        return connection.execute("SELECT * FROM quiz_state WHERE id = 1").fetchone()

    def _get_participant_row(
        self, connection: sqlite3.Connection, participant_id: str
    ) -> sqlite3.Row | None:
        return connection.execute(
            "SELECT * FROM participants WHERE participant_id = ?",
            (participant_id,),
        ).fetchone()

    def _get_team_row(
        self, connection: sqlite3.Connection, name: str
    ) -> sqlite3.Row | None:
        return connection.execute(
            "SELECT name FROM teams WHERE name = ?",
            (name,),
        ).fetchone()

    def _wrong_limit_remaining(
        self, connection: sqlite3.Connection, participant_id: str
    ) -> int:
        row = connection.execute(
            "SELECT remaining_attempts FROM wrong_limits WHERE participant_id = ?",
            (participant_id,),
        ).fetchone()
        return row["remaining_attempts"] if row else 0

    def _decrement_wrong_limits(self, connection: sqlite3.Connection) -> None:
        connection.execute(
            """
            UPDATE wrong_limits
            SET remaining_attempts = remaining_attempts - 1, updated_at = ?
            WHERE remaining_attempts > 0
            """,
            (self._now(),),
        )
        connection.execute("DELETE FROM wrong_limits WHERE remaining_attempts <= 0")

    def _assert_session_active(self, connection: sqlite3.Connection) -> None:
        session = self._get_session(connection)
        if session["status"] != "active":
            detail = (
                "session_not_started"
                if session["status"] == "ready"
                else "session_ended"
            )
            raise HTTPException(status_code=409, detail=detail)

    def _assert_session_not_ended(self, connection: sqlite3.Connection) -> None:
        if self._get_session(connection)["status"] == "ended":
            raise HTTPException(status_code=409, detail="session_ended")

    @staticmethod
    def _required_text(value: str, error_detail: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise HTTPException(status_code=400, detail=error_detail)
        return normalized

    @staticmethod
    def _score_type(value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"general", "activity"}:
            raise HTTPException(status_code=400, detail="invalid_score_type")
        return normalized

    def _participant_from_snapshot(
        self, snapshot: dict[str, Any], participant_id: str
    ) -> dict[str, Any]:
        for participant in snapshot["participants"]:
            if participant["participant_id"] == participant_id:
                return participant
        raise HTTPException(status_code=404, detail="unknown_participant")

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat()
