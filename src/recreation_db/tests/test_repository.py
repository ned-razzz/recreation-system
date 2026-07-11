from __future__ import annotations

import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import HTTPException

from src.recreation_db.repository import RecreationRepository


class RecreationRepositoryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temporary_directory.name) / "recreation.sqlite3"
        self.repository = RecreationRepository(self.db_path)

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_database_uses_wal_and_required_indexes(self) -> None:
        self.assertEqual(self.repository.health()["journal_mode"], "wal")

        with sqlite3.connect(self.db_path) as connection:
            indexes = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'index'"
                )
            }

        self.assertIn("idx_participants_joined_at", indexes)
        self.assertIn("idx_score_events_participant", indexes)

        with sqlite3.connect(self.db_path) as connection:
            participant_columns = {
                row[1]
                for row in connection.execute("PRAGMA table_info(participants)")
            }
        self.assertIn("is_dummy", participant_columns)

    def test_existing_participant_table_gets_dummy_column(self) -> None:
        legacy_db_path = Path(self.temporary_directory.name) / "legacy.sqlite3"
        with sqlite3.connect(legacy_db_path) as connection:
            connection.execute(
                """
                CREATE TABLE participants (
                    participant_id TEXT PRIMARY KEY,
                    nickname TEXT NOT NULL,
                    real_name TEXT NOT NULL,
                    connection_status TEXT NOT NULL,
                    joined_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    team_name TEXT,
                    correct_count INTEGER NOT NULL DEFAULT 0
                )
                """
            )

        RecreationRepository(legacy_db_path)

        with sqlite3.connect(legacy_db_path) as connection:
            column = next(
                row
                for row in connection.execute("PRAGMA table_info(participants)")
                if row[1] == "is_dummy"
            )
        self.assertEqual(column[4], "0")

    def test_dummy_participant_is_not_connectable_or_allowed_to_answer(self) -> None:
        self.repository.start_session()
        dummy, snapshot = self.repository.add_dummy_participant("더미", "테스트")

        self.assertTrue(dummy["is_dummy"])
        self.assertTrue(dummy["participant_id"].startswith("D-"))
        self.assertEqual(dummy["connection_status"], "dummy")
        self.assertEqual(snapshot["participant_count"], 1)
        self.assertFalse(
            self.repository.has_connectable_participant(dummy["participant_id"])
        )

        self.repository.start_question()
        with self.assertRaises(HTTPException) as raised:
            self.repository.submit_answer(dummy["participant_id"])
        self.assertEqual(raised.exception.detail, "dummy_participant_cannot_answer")

        restored_participant, restored, snapshot = self.repository.join_participant(
            "일반", "참가자", dummy["participant_id"]
        )
        self.assertFalse(restored)
        self.assertNotEqual(restored_participant["participant_id"], dummy["participant_id"])
        self.assertEqual(snapshot["participant_count"], 2)

    def test_dummy_delete_removes_scores_and_confirmed_mvp_after_session_end(self) -> None:
        self.repository.start_session()
        self.repository.add_team("사랑팀")
        dummy, _ = self.repository.add_dummy_participant("더미", "테스트")
        participant_id = dummy["participant_id"]
        self.repository.set_participant_team(participant_id, "사랑팀")
        self.repository.add_score(participant_id, 50, "더미 점수")
        self.repository.confirm_mvp(participant_id)
        ended = self.repository.end_session()

        ended_dummy = next(
            participant
            for participant in ended["participants"]
            if participant["participant_id"] == participant_id
        )
        self.assertEqual(ended_dummy["connection_status"], "dummy")

        snapshot = self.repository.delete_dummy_participant(participant_id)

        self.assertEqual(snapshot["participant_count"], 0)
        self.assertEqual(snapshot["score_events"], [])
        self.assertIsNone(snapshot["results"]["confirmed_mvp"])
        self.assertEqual(snapshot["scores"]["teams"][0]["score"], 0)

    def test_dummy_delete_rejects_regular_participant(self) -> None:
        self.repository.start_session()
        participant = self.repository.join_participant("일반", "참가자", None)[0]
        with self.assertRaises(HTTPException) as raised:
            self.repository.delete_dummy_participant(participant["participant_id"])
        self.assertEqual(raised.exception.detail, "not_dummy_participant")

    def test_score_delete_removes_event_and_recalculates_totals(self) -> None:
        self.repository.start_session()
        participant = self.repository.join_participant("참가자", "참가자", None)[0]
        snapshot = self.repository.add_score(
            participant["participant_id"], 50, "삭제할 점수"
        )
        score_id = snapshot["score_events"][0]["score_id"]

        deleted = self.repository.delete_score(score_id)

        self.assertEqual(deleted["score_events"], [])
        scorer = next(
            row
            for row in deleted["scores"]["participants"]
            if row["participant_id"] == participant["participant_id"]
        )
        self.assertEqual(scorer["score"], 0)

        with self.assertRaises(HTTPException) as raised:
            self.repository.delete_score(score_id)
        self.assertEqual(raised.exception.detail, "unknown_score")

    def test_dummy_can_be_added_and_deleted_before_session_starts(self) -> None:
        dummy, snapshot = self.repository.add_dummy_participant("준비 더미", "테스트")
        self.assertEqual(snapshot["session"]["status"], "ready")
        self.assertEqual(snapshot["participant_count"], 1)

        snapshot = self.repository.delete_dummy_participant(dummy["participant_id"])
        self.assertEqual(snapshot["participant_count"], 0)

    def test_snapshot_and_restore_with_150_participants(self) -> None:
        self.repository.start_session()
        first_participant_id = ""
        for index in range(150):
            participant, restored, _ = self.repository.join_participant(
                f"참가자{index}", f"실명{index}", None
            )
            self.assertFalse(restored)
            if index == 0:
                first_participant_id = participant["participant_id"]

        restarted_repository = RecreationRepository(self.db_path)
        restored_participant, restored, snapshot = restarted_repository.join_participant(
            "수정된 닉네임", "수정된 실명", first_participant_id
        )

        self.assertTrue(restored)
        self.assertEqual(snapshot["participant_count"], 150)
        self.assertEqual(restored_participant["nickname"], "수정된 닉네임")
        self.assertEqual(restored_participant["real_name"], "수정된 실명")

    def test_only_one_of_150_simultaneous_answers_is_accepted(self) -> None:
        self.repository.start_session()
        participant_ids = [
            self.repository.join_participant(f"user-{index}", f"name-{index}", None)[0][
                "participant_id"
            ]
            for index in range(150)
        ]
        self.repository.start_question()
        barrier = threading.Barrier(len(participant_ids))

        def submit(participant_id: str) -> tuple[str, str]:
            barrier.wait(timeout=10)
            try:
                self.repository.submit_answer(participant_id)
                return participant_id, "accepted"
            except HTTPException as error:
                return participant_id, str(error.detail)

        with ThreadPoolExecutor(max_workers=len(participant_ids)) as executor:
            results = list(executor.map(submit, participant_ids))

        accepted_ids = [
            participant_id
            for participant_id, result in results
            if result == "accepted"
        ]
        rejected_results = [result for _, result in results if result != "accepted"]
        snapshot = self.repository.snapshot()

        self.assertEqual(len(accepted_ids), 1)
        self.assertEqual(set(rejected_results), {"candidate_already_selected"})
        self.assertEqual(
            snapshot["quiz"]["candidate"]["participant_id"], accepted_ids[0]
        )

        with sqlite3.connect(self.db_path) as connection:
            accepted_count = connection.execute(
                "SELECT COUNT(*) FROM quiz_answers WHERE accepted = 1"
            ).fetchone()[0]
        self.assertEqual(accepted_count, 1)

    def test_reopened_question_accepts_a_new_candidate_after_wrong_answer(self) -> None:
        self.repository.start_session()
        first = self.repository.join_participant("first", "First", None)[0]
        second = self.repository.join_participant("second", "Second", None)[0]
        self.repository.start_question()
        self.repository.submit_answer(first["participant_id"])
        judged_snapshot = self.repository.judge_answer("wrong")
        judged_first = next(
            participant
            for participant in judged_snapshot["participants"]
            if participant["participant_id"] == first["participant_id"]
        )
        self.assertEqual(judged_first["wrong_limit_remaining"], 2)
        self.repository.reopen_question()

        snapshot = self.repository.submit_answer(second["participant_id"])

        self.assertEqual(
            snapshot["quiz"]["candidate"]["participant_id"],
            second["participant_id"],
        )
        with sqlite3.connect(self.db_path) as connection:
            accepted_count = connection.execute(
                "SELECT COUNT(*) FROM quiz_answers WHERE accepted = 1"
            ).fetchone()[0]
        self.assertEqual(accepted_count, 2)

    def test_legacy_unique_answer_index_is_removed_on_startup(self) -> None:
        with sqlite3.connect(self.db_path) as connection:
            connection.execute(
                """
                CREATE UNIQUE INDEX uq_quiz_answers_accepted_question
                ON quiz_answers(question_number) WHERE accepted = 1
                """
            )

        repository = RecreationRepository(self.db_path)
        repository.start_session()
        first = repository.join_participant("first", "First", None)[0]
        second = repository.join_participant("second", "Second", None)[0]
        repository.start_question()
        repository.submit_answer(first["participant_id"])
        repository.judge_answer("wrong")
        repository.reopen_question()

        snapshot = repository.submit_answer(second["participant_id"])

        self.assertEqual(
            snapshot["quiz"]["candidate"]["participant_id"],
            second["participant_id"],
        )
        with sqlite3.connect(self.db_path) as connection:
            legacy_index = connection.execute(
                """
                SELECT name FROM sqlite_master
                WHERE type = 'index' AND name = ?
                """,
                ("uq_quiz_answers_accepted_question",),
            ).fetchone()
        self.assertIsNone(legacy_index)

    def test_automatic_mvp_categories_use_their_own_metrics(self) -> None:
        self.repository.start_session()
        self.repository.add_team("사랑팀")
        participants = [
            self.repository.join_participant(nickname, nickname, None)[0]
            for nickname in ("도전자", "활동왕", "고득점자")
        ]
        for participant in participants:
            self.repository.set_participant_team(
                participant["participant_id"], "사랑팀"
            )

        challenger, activity_ace, high_scorer = participants
        for _ in range(2):
            self.repository.start_question()
            self.repository.submit_answer(challenger["participant_id"])
            self.repository.judge_answer("wrong")
        self.repository.start_question()
        self.repository.submit_answer(activity_ace["participant_id"])
        self.repository.judge_answer("wrong")

        self.repository.add_score(
            activity_ace["participant_id"], 60, "컬링", "activity"
        )
        self.repository.add_score(high_scorer["participant_id"], 100, "보너스")
        snapshot = self.repository.snapshot()
        automatic_mvp = snapshot["results"]["automatic_mvp"]

        self.assertEqual(automatic_mvp["median_scorer"][0]["nickname"], "활동왕")
        self.assertEqual(automatic_mvp["median_scorer"][0]["score"], 60)
        self.assertEqual(
            automatic_mvp["quiz_challenger"][0]["attempt_count"], 2
        )
        self.assertEqual(
            automatic_mvp["quiz_challenger"][0]["nickname"], "도전자"
        )
        self.assertEqual(
            automatic_mvp["activity_ace"][0]["activity_score"], 60
        )
        self.assertEqual(automatic_mvp["activity_ace"][0]["nickname"], "활동왕")
        activity_event = next(
            event
            for event in snapshot["score_events"]
            if event["participant_id"] == activity_ace["participant_id"]
        )
        self.assertEqual(activity_event["score_type"], "activity")

    def test_median_scorer_uses_both_middle_scores_for_even_participants(self) -> None:
        self.repository.start_session()
        participants = [
            self.repository.join_participant(str(score), str(score), None)[0]
            for score in (10, 20, 30, 40)
        ]
        for participant, score in zip(participants, (10, 20, 30, 40)):
            self.repository.add_score(participant["participant_id"], score, "점수")

        candidates = self.repository.snapshot()["results"]["automatic_mvp"][
            "median_scorer"
        ]

        self.assertEqual([row["score"] for row in candidates], [20, 30])

        result_candidates = self.repository.snapshot()["results"]["mvp_candidates"]
        self.assertEqual(
            [row["score"] for row in result_candidates["median_score"]],
            [20, 30],
        )
        self.assertNotIn("top_score", result_candidates)


if __name__ == "__main__":
    unittest.main()
