const connectionState = document.querySelector("#connectionState");
const pageTabs = document.querySelectorAll("[data-page-link]");
const pages = document.querySelectorAll("[data-page]");
const sessionStatus = document.querySelector("#sessionStatus");
const participantCount = document.querySelector("#participantCount");
const connectedCount = document.querySelector("#connectedCount");
const quizStatus = document.querySelector("#quizStatus");
const participantRows = document.querySelector("#participantRows");
const lastUpdated = document.querySelector("#lastUpdated");
const sessionMessage = document.querySelector("#sessionMessage");
const homeTeamCount = document.querySelector("#homeTeamCount");
const homeTeamSummary = document.querySelector("#homeTeamSummary");
const homeParticipantSummary = document.querySelector("#homeParticipantSummary");
const homeQuestionNumber = document.querySelector("#homeQuestionNumber");
const homeCandidateInfo = document.querySelector("#homeCandidateInfo");
const homeWinningTeam = document.querySelector("#homeWinningTeam");
const homeScoreSummary = document.querySelector("#homeScoreSummary");
const startSessionButton = document.querySelector("#startSessionButton");
const endSessionButton = document.querySelector("#endSessionButton");
const resetSessionButton = document.querySelector("#resetSessionButton");
const participantAccessLink = document.querySelector("#participantAccessLink");
const teamForm = document.querySelector("#teamForm");
const teamNameInput = document.querySelector("#teamNameInput");
const addTeamButton = document.querySelector("#addTeamButton");
const teamMessage = document.querySelector("#teamMessage");
const teamList = document.querySelector("#teamList");
const teamCount = document.querySelector("#teamCount");
const startQuestionButton = document.querySelector("#startQuestionButton");
const reopenQuestionButton = document.querySelector("#reopenQuestionButton");
const judgeCorrectButton = document.querySelector("#judgeCorrectButton");
const judgeWrongButton = document.querySelector("#judgeWrongButton");
const questionNumber = document.querySelector("#questionNumber");
const quizStateLabel = document.querySelector("#quizStateLabel");
const candidateInfo = document.querySelector("#candidateInfo");
const quizMessage = document.querySelector("#quizMessage");
const scoreForm = document.querySelector("#scoreForm");
const scoreParticipantSelect = document.querySelector("#scoreParticipantSelect");
const scorePointsInput = document.querySelector("#scorePointsInput");
const scoreReasonInput = document.querySelector("#scoreReasonInput");
const addScoreButton = document.querySelector("#addScoreButton");
const scoreMessage = document.querySelector("#scoreMessage");
const scoreRows = document.querySelector("#scoreRows");
const winningTeam = document.querySelector("#winningTeam");
const teamRankings = document.querySelector("#teamRankings");
const participantRankings = document.querySelector("#participantRankings");
const mvpParticipantSelect = document.querySelector("#mvpParticipantSelect");
const confirmMvpButton = document.querySelector("#confirmMvpButton");
const mvpMessage = document.querySelector("#mvpMessage");

let socket;
let reconnectTimer;
let latestTeams = [];
let latestParticipants = [];
let latestSessionStatus = "ready";

const sessionLabels = {
  ready: "준비 중",
  active: "진행 중",
  ended: "종료",
};

const connectionLabels = {
  connected: "참가 중",
  disconnected: "일시 연결 끊김",
  session_ended: "세션 종료",
};

const quizLabels = {
  idle: "대기",
  accepting: "응답 접수 중",
  candidate_selected: "판정 대기",
  judged_correct: "정답 처리",
  judged_wrong: "오답 처리",
};

function websocketUrl(path) {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

function setConnectionState(label, className) {
  connectionState.textContent = label;
  connectionState.className = `connection ${className}`;
}

function sendCommand(type) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }
  socket.send(JSON.stringify({ type }));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function formatCandidate(candidate) {
  if (!candidate) {
    return "대상자 없음";
  }

  const team = candidate.team ? ` / ${candidate.team}` : "";
  return `${candidate.nickname}${team}`;
}

function activatePage(pageName) {
  const safePageName = ["home", "participants", "game"].includes(pageName)
    ? pageName
    : "home";

  pages.forEach((page) => {
    page.classList.toggle("is-active", page.dataset.page === safePageName);
  });

  pageTabs.forEach((tab) => {
    const isActive = tab.dataset.pageLink === safePageName;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-current", isActive ? "page" : "false");
  });
}

function activatePageFromHash() {
  activatePage(window.location.hash.replace("#", "") || "home");
}

function participantOptions(selectedParticipantId = "") {
  if (!latestParticipants.length) {
    return '<option value="">참가자 없음</option>';
  }

  return latestParticipants
    .map((participant) => {
      const selected =
        participant.participant_id === selectedParticipantId ? " selected" : "";
      const teamLabel = participant.team ? ` / ${participant.team}` : "";
      return `<option value="${escapeHtml(participant.participant_id)}"${selected}>${escapeHtml(participant.nickname + teamLabel)}</option>`;
    })
    .join("");
}

function teamOptionList(currentTeam) {
  const unassignedSelected = currentTeam ? "" : " selected";
  const teamOptions = latestTeams
    .map((team) => {
      const selected = team === currentTeam ? " selected" : "";
      return `<option value="${escapeHtml(team)}"${selected}>${escapeHtml(team)}</option>`;
    })
    .join("");

  return `<option value=""${unassignedSelected}>미배정</option>${teamOptions}`;
}

function renderTeams(teams, session) {
  latestTeams = teams;
  teamCount.textContent = `${teams.length}개 팀`;
  homeTeamCount.textContent = `${teams.length}개 팀`;

  if (!teams.length) {
    teamList.textContent = "팀 없음";
    return;
  }

  teamList.innerHTML = teams
    .map(
      (team) => `
        <div class="team-item">
          <span>${escapeHtml(team)}</span>
          <button
            class="small danger"
            type="button"
            data-team-delete="${escapeHtml(team)}"
            ${session.status === "active" ? "" : "disabled"}
          >
            삭제
          </button>
        </div>
      `,
    )
    .join("");
}

function renderHomeSummary(snapshot) {
  const participants = snapshot.participants || [];
  const teams = snapshot.teams || [];
  const quiz = snapshot.quiz || { status: "idle", question_number: 0 };
  const scoreEvents = snapshot.score_events || [];
  const results = snapshot.results || {};
  const teamScores = snapshot.scores?.teams || [];
  const participantScores = snapshot.scores?.participants || [];

  if (!teams.length) {
    homeTeamSummary.textContent = "팀 없음";
  } else {
    homeTeamSummary.innerHTML = teams
      .map((team) => {
        const memberCount = participants.filter(
          (participant) => participant.team === team,
        ).length;
        const teamScore =
          teamScores.find((scoreRow) => scoreRow.team === team)?.score ?? 0;
        return `
          <div class="summary-item">
            <span>${escapeHtml(team)}</span>
            <strong>${escapeHtml(memberCount)}명 · ${escapeHtml(teamScore)}점</strong>
          </div>
        `;
      })
      .join("");
  }

  if (!participants.length) {
    homeParticipantSummary.textContent = "참가자 없음";
  } else {
    const connected = participants.filter(
      (participant) => participant.connection_status === "connected",
    ).length;
    const unassigned = participants.filter((participant) => !participant.team).length;
    const topParticipant = participantScores[0];
    const topLabel = topParticipant
      ? `${topParticipant.nickname} ${topParticipant.score}점`
      : "점수 없음";

    homeParticipantSummary.innerHTML = `
      <div class="summary-item">
        <span>접속</span>
        <strong>${escapeHtml(connected)} / ${escapeHtml(participants.length)}명</strong>
      </div>
      <div class="summary-item">
        <span>미배정</span>
        <strong>${escapeHtml(unassigned)}명</strong>
      </div>
      <div class="summary-item">
        <span>개인 1위</span>
        <strong>${escapeHtml(topLabel)}</strong>
      </div>
    `;
  }

  homeQuestionNumber.textContent =
    quiz.question_number > 0 ? `문제 ${quiz.question_number}` : "문제 없음";
  homeCandidateInfo.textContent = formatCandidate(quiz.candidate);
  homeWinningTeam.textContent = results.winning_team
    ? `${results.winning_team.team} ${results.winning_team.score}점`
    : "우승 팀 없음";

  if (!scoreEvents.length) {
    homeScoreSummary.textContent = "점수 이력 없음";
  } else {
    homeScoreSummary.innerHTML = scoreEvents
      .slice(-5)
      .reverse()
      .map(
        (event) => `
          <div class="summary-item">
            <span>${escapeHtml(event.nickname)}</span>
            <strong>${escapeHtml(event.points)}점 · ${escapeHtml(event.reason || "-")}</strong>
          </div>
        `,
      )
      .join("");
  }
}

function renderQuiz(quiz, session) {
  const statusLabel = quizLabels[quiz.status] || quiz.status || "-";
  const sessionActive = session.status === "active";
  quizStatus.textContent = statusLabel;
  quizStateLabel.textContent = statusLabel;
  questionNumber.textContent =
    quiz.question_number > 0 ? `문제 ${quiz.question_number}` : "문제 없음";
  candidateInfo.textContent = formatCandidate(quiz.candidate);

  startQuestionButton.disabled = !sessionActive;
  reopenQuestionButton.disabled = !sessionActive || quiz.question_number < 1;
  judgeCorrectButton.disabled = !sessionActive || quiz.status !== "candidate_selected";
  judgeWrongButton.disabled = !sessionActive || quiz.status !== "candidate_selected";
}

function renderScoreControls(participants, quiz, session) {
  const sessionActive = session.status === "active";
  const currentSelection = scoreParticipantSelect.value;
  const candidateId = quiz.candidate?.participant_id || "";
  const selectedParticipantId =
    participants.some((participant) => participant.participant_id === currentSelection)
      ? currentSelection
      : candidateId || participants[0]?.participant_id || "";

  scoreParticipantSelect.innerHTML = participantOptions(selectedParticipantId);
  scoreParticipantSelect.disabled = !sessionActive || !participants.length;
  scorePointsInput.disabled = !sessionActive || !participants.length;
  scoreReasonInput.disabled = !sessionActive || !participants.length;
  addScoreButton.disabled = !sessionActive || !participants.length;

  mvpParticipantSelect.innerHTML = participantOptions(mvpParticipantSelect.value);
  mvpParticipantSelect.disabled = !sessionActive || !participants.length;
  confirmMvpButton.disabled = !sessionActive || !participants.length;
}

function renderScoreEvents(scoreEvents, session) {
  const disabled = session.status === "active" ? "" : " disabled";
  if (!scoreEvents.length) {
    scoreRows.innerHTML = '<tr><td colspan="4" class="empty">점수 이력 없음</td></tr>';
    return;
  }

  scoreRows.innerHTML = scoreEvents
    .map(
      (event) => `
        <tr data-score-id="${escapeHtml(event.score_id)}">
          <td>${escapeHtml(event.nickname)}</td>
          <td>
            <input class="score-edit-points" type="number" step="1" value="${escapeHtml(event.points)}"${disabled} />
          </td>
          <td>
            <input class="score-edit-reason" type="text" maxlength="80" value="${escapeHtml(event.reason)}"${disabled} />
          </td>
          <td>
            <button class="small secondary score-update-button" type="button"${disabled}>저장</button>
          </td>
        </tr>
      `,
    )
    .join("");
}

function renderRankingList(element, rows, getLabel) {
  if (!rows.length) {
    element.innerHTML = '<li class="empty-rank">결과 없음</li>';
    return;
  }

  element.innerHTML = rows
    .map((row) => `<li>${escapeHtml(getLabel(row))}</li>`)
    .join("");
}

function renderResults(results) {
  winningTeam.textContent = results.winning_team
    ? `우승 팀 후보: ${results.winning_team.team}`
    : "우승 팀 없음";

  renderRankingList(
    teamRankings,
    results.team_rankings || [],
    (row) => `${row.rank}위 ${row.team} ${row.score}점`,
  );
  renderRankingList(
    participantRankings,
    results.participant_rankings || [],
    (row) =>
      `${row.rank}위 ${row.nickname} ${row.score}점 / 정답 ${row.correct_count}회`,
  );

  if (results.confirmed_mvp) {
    const team = results.confirmed_mvp.team ? ` / ${results.confirmed_mvp.team}` : "";
    setMessage(mvpMessage, `확정 MVP: ${results.confirmed_mvp.nickname}${team}`);
  } else {
    setMessage(mvpMessage, "");
  }
}

function renderParticipants(participants, session) {
  if (!participants.length) {
    participantRows.innerHTML = '<tr><td colspan="7" class="empty">참가자 없음</td></tr>';
    return;
  }

  const disabled = session.status === "active" ? "" : " disabled";
  participantRows.innerHTML = participants
    .map((participant) => {
      const status = participant.connection_status;
      const statusLabel = connectionLabels[status] || status;
      return `
        <tr>
          <td>${escapeHtml(participant.participant_id)}</td>
          <td>${escapeHtml(participant.nickname)}</td>
          <td>${escapeHtml(participant.real_name || "-")}</td>
          <td><span class="badge ${escapeHtml(status)}">${escapeHtml(statusLabel)}</span></td>
          <td>
            <select class="team-select" data-participant-id="${escapeHtml(participant.participant_id)}"${disabled}>
              ${teamOptionList(participant.team)}
            </select>
          </td>
          <td>${escapeHtml(participant.score ?? 0)}</td>
          <td>${escapeHtml(participant.correct_count ?? 0)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderState(snapshot) {
  const participants = snapshot.participants || [];
  const session = snapshot.session || { status: "ready" };
  const teams = snapshot.teams || [];
  const quiz = snapshot.quiz || { status: "idle", question_number: 0 };
  const scoreEvents = snapshot.score_events || [];
  const results = snapshot.results || {
    team_rankings: [],
    participant_rankings: [],
  };
  const activeConnections = participants.filter(
    (participant) => participant.connection_status === "connected",
  ).length;

  latestParticipants = participants;
  latestSessionStatus = session.status;
  renderHomeSummary(snapshot);
  renderTeams(teams, session);
  renderQuiz(quiz, session);
  renderScoreControls(participants, quiz, session);
  renderScoreEvents(scoreEvents, session);
  renderResults(results);
  renderParticipants(participants, session);

  sessionStatus.textContent = sessionLabels[session.status] || session.status;
  participantCount.textContent = String(participants.length);
  connectedCount.textContent = String(activeConnections);
  lastUpdated.textContent = new Date().toLocaleTimeString("ko-KR");

  const sessionActive = session.status === "active";
  startSessionButton.disabled = session.status !== "ready";
  endSessionButton.disabled = session.status !== "active";
  resetSessionButton.disabled = session.status !== "ended";
  addTeamButton.disabled = !sessionActive;
  teamNameInput.disabled = !sessionActive;
  participantAccessLink.classList.toggle("is-disabled", !sessionActive);
  participantAccessLink.setAttribute(
    "aria-disabled",
    sessionActive ? "false" : "true",
  );
}

async function fetchSnapshot() {
  const response = await fetch("/api/state");
  if (!response.ok) {
    throw new Error("state_fetch_failed");
  }
  renderState(await response.json());
}

async function requestJson(path, options) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!response.ok) {
    const detail = await response.json().catch(() => ({ detail: "request_failed" }));
    throw new Error(detail.detail || "request_failed");
  }

  const payload = await response.json();
  if (payload.state) {
    renderState(payload.state);
  }
  return payload;
}

async function addTeam(name) {
  addTeamButton.disabled = true;
  setMessage(teamMessage, "");

  try {
    await requestJson("/api/teams", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    teamForm.reset();
  } catch (error) {
    const message =
      error.message === "team_duplicate"
        ? "이미 등록된 팀입니다."
        : error.message === "team_required"
        ? "팀 이름을 입력하세요."
        : error.message === "session_not_started"
        ? "세션 시작 후 팀을 추가할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 팀을 추가할 수 없습니다."
        : "팀을 추가할 수 없습니다.";
    setMessage(teamMessage, message, true);
  } finally {
    addTeamButton.disabled = latestSessionStatus !== "active";
  }
}

async function deleteTeam(team) {
  setMessage(teamMessage, "");
  try {
    await requestJson(`/api/teams/${encodeURIComponent(team)}`, {
      method: "DELETE",
    });
  } catch (error) {
    const message =
      error.message === "unknown_team"
        ? "이미 삭제된 팀입니다."
        : error.message === "session_not_started"
        ? "세션 시작 후 팀을 삭제할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 팀을 삭제할 수 없습니다."
        : "팀을 삭제할 수 없습니다.";
    setMessage(teamMessage, message, true);
  }
}

async function resetSession() {
  const confirmed = window.confirm(
    "세션을 초기화하면 참가자, 팀, 퀴즈, 점수, MVP 데이터가 모두 삭제됩니다. 계속할까요?",
  );
  if (!confirmed) {
    return;
  }

  resetSessionButton.disabled = true;
  setMessage(sessionMessage, "");
  try {
    await requestJson("/api/session/reset", {
      method: "POST",
      body: "{}",
    });
    setMessage(sessionMessage, "세션이 초기화되었습니다. 다시 세션을 시작할 수 있습니다.");
  } catch (error) {
    const message =
      error.message === "session_not_ended"
        ? "세션 종료 후 초기화할 수 있습니다."
        : "세션을 초기화할 수 없습니다.";
    setMessage(sessionMessage, message, true);
  } finally {
    resetSessionButton.disabled = latestSessionStatus !== "ended";
  }
}

async function assignParticipantTeam(participantId, team) {
  await requestJson(`/api/participants/${encodeURIComponent(participantId)}/team`, {
    method: "POST",
    body: JSON.stringify({ team: team || null }),
  });
}

async function controlQuiz(path, body = {}) {
  setMessage(quizMessage, "");
  try {
    await requestJson(path, {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (error) {
    const messages = {
      candidate_required: "정답 기회 대상자가 없습니다.",
      question_not_started: "문제를 먼저 시작하세요.",
      session_not_started: "세션 시작 후 사용할 수 있습니다.",
      session_ended: "세션이 종료되었습니다.",
      invalid_judgment: "판정 값을 확인하세요.",
    };
    setMessage(quizMessage, messages[error.message] || "퀴즈 상태를 변경할 수 없습니다.", true);
  }
}

async function addScore(participantId, points, reason) {
  addScoreButton.disabled = true;
  setMessage(scoreMessage, "");
  try {
    await requestJson("/api/scores", {
      method: "POST",
      body: JSON.stringify({ participant_id: participantId, points, reason }),
    });
    scoreReasonInput.value = "";
  } catch (error) {
    const message =
      error.message === "unknown_participant"
        ? "참가자를 찾을 수 없습니다."
        : error.message === "session_not_started"
        ? "세션 시작 후 점수를 입력할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 점수를 입력할 수 없습니다."
        : "점수를 입력할 수 없습니다.";
    setMessage(scoreMessage, message, true);
  } finally {
    addScoreButton.disabled =
      latestSessionStatus !== "active" || !latestParticipants.length;
  }
}

async function updateScore(scoreId, points, reason) {
  setMessage(scoreMessage, "");
  try {
    await requestJson(`/api/scores/${encodeURIComponent(scoreId)}`, {
      method: "PATCH",
      body: JSON.stringify({ points, reason }),
    });
  } catch (error) {
    const message =
      error.message === "unknown_score"
        ? "점수 이력을 찾을 수 없습니다."
        : error.message === "session_not_started"
        ? "세션 시작 후 점수를 수정할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 점수를 수정할 수 없습니다."
        : "점수를 수정할 수 없습니다.";
    setMessage(scoreMessage, message, true);
  }
}

async function confirmMvp(participantId) {
  setMessage(mvpMessage, "");
  try {
    await requestJson("/api/results/confirm", {
      method: "POST",
      body: JSON.stringify({ participant_id: participantId }),
    });
  } catch (error) {
    const message =
      error.message === "unknown_participant"
        ? "참가자를 찾을 수 없습니다."
        : error.message === "session_not_started"
        ? "세션 시작 후 MVP를 확정할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 MVP를 확정할 수 없습니다."
        : "MVP를 확정할 수 없습니다.";
    setMessage(mvpMessage, message, true);
  }
}

function connectOperatorSocket() {
  window.clearTimeout(reconnectTimer);
  socket = new WebSocket(websocketUrl("/ws/operator"));
  setConnectionState("연결 중", "");

  socket.addEventListener("open", () => {
    setConnectionState("연결됨", "is-open");
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "state_snapshot") {
      renderState(message.payload);
    }
  });

  socket.addEventListener("close", () => {
    setConnectionState("끊김", "is-closed");
    reconnectTimer = window.setTimeout(connectOperatorSocket, 1200);
  });
}

startSessionButton.addEventListener("click", () => sendCommand("start_session"));
endSessionButton.addEventListener("click", () => sendCommand("end_session"));
resetSessionButton.addEventListener("click", resetSession);
participantAccessLink.addEventListener("click", (event) => {
  if (participantAccessLink.getAttribute("aria-disabled") === "true") {
    event.preventDefault();
  }
});
startQuestionButton.addEventListener("click", () =>
  controlQuiz("/api/quiz/start-question"),
);
reopenQuestionButton.addEventListener("click", () =>
  controlQuiz("/api/quiz/reopen"),
);
judgeCorrectButton.addEventListener("click", () =>
  controlQuiz("/api/quiz/judge", { result: "correct" }),
);
judgeWrongButton.addEventListener("click", () =>
  controlQuiz("/api/quiz/judge", { result: "wrong" }),
);

teamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  addTeam(teamNameInput.value.trim());
});

teamList.addEventListener("click", (event) => {
  const deleteButton = event.target.closest("[data-team-delete]");
  if (!deleteButton) {
    return;
  }

  deleteTeam(deleteButton.dataset.teamDelete);
});

participantRows.addEventListener("change", async (event) => {
  const select = event.target.closest(".team-select");
  if (!select) {
    return;
  }

  select.disabled = true;
  try {
    await assignParticipantTeam(select.dataset.participantId, select.value);
  } catch (error) {
    await fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
  } finally {
    select.disabled = false;
  }
});

scoreForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!scoreParticipantSelect.value) {
    setMessage(scoreMessage, "참가자를 선택하세요.", true);
    return;
  }

  addScore(
    scoreParticipantSelect.value,
    Number(scorePointsInput.value),
    scoreReasonInput.value.trim(),
  );
});

scoreRows.addEventListener("click", (event) => {
  const button = event.target.closest(".score-update-button");
  if (!button) {
    return;
  }

  const row = button.closest("[data-score-id]");
  const pointsInput = row.querySelector(".score-edit-points");
  const reasonInput = row.querySelector(".score-edit-reason");
  updateScore(row.dataset.scoreId, Number(pointsInput.value), reasonInput.value.trim());
});

confirmMvpButton.addEventListener("click", () => {
  if (!mvpParticipantSelect.value) {
    setMessage(mvpMessage, "참가자를 선택하세요.", true);
    return;
  }

  confirmMvp(mvpParticipantSelect.value);
});

window.addEventListener("hashchange", activatePageFromHash);
activatePageFromHash();
fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
connectOperatorSocket();
