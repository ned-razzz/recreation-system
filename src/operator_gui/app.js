const connectionState = document.querySelector("#connectionState");
const pageTabs = document.querySelectorAll("[data-page-link]");
const pages = document.querySelectorAll("[data-page]");
const sessionStatus = document.querySelector("#sessionStatus");
const participantCount = document.querySelector("#participantCount");
const connectedCount = document.querySelector("#connectedCount");
const participantRows = document.querySelector("#participantRows");
const participantMessage = document.querySelector("#participantMessage");
const openDummyDialogButton = document.querySelector("#openDummyDialogButton");
const dummyParticipantDialog = document.querySelector("#dummyParticipantDialog");
const dummyParticipantForm = document.querySelector("#dummyParticipantForm");
const dummyRealNameInput = document.querySelector("#dummyRealNameInput");
const dummyNicknameInput = document.querySelector("#dummyNicknameInput");
const dummyParticipantMessage = document.querySelector("#dummyParticipantMessage");
const addDummyParticipantButton = document.querySelector("#addDummyParticipantButton");
const closeDummyDialogButton = document.querySelector("#closeDummyDialogButton");
const cancelDummyDialogButton = document.querySelector("#cancelDummyDialogButton");
const lastUpdated = document.querySelector("#lastUpdated");
const sessionMessage = document.querySelector("#sessionMessage");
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
const scoreTypeSelect = document.querySelector("#scoreTypeSelect");
const scorePointsInput = document.querySelector("#scorePointsInput");
const addScoreButton = document.querySelector("#addScoreButton");
const scoreMessage = document.querySelector("#scoreMessage");
const scoreRows = document.querySelector("#scoreRows");
const winningTeam = document.querySelector("#winningTeam");
const teamRankings = document.querySelector("#teamRankings");
const participantRankings = document.querySelector("#participantRankings");
const medianScorerMvp = document.querySelector("#medianScorerMvp");
const quizChallengerMvp = document.querySelector("#quizChallengerMvp");
const activityAceMvp = document.querySelector("#activityAceMvp");
const operatorTokenKey = "recreation.operator_token";
const tokenFromUrl = new URLSearchParams(window.location.search).get("token");

let socket;
let reconnectTimer;
let latestTeams = [];
let latestParticipants = [];
let latestSessionStatus = "ready";
let operatorToken = tokenFromUrl || readOperatorToken();

function readOperatorToken() {
  try {
    return window.localStorage.getItem(operatorTokenKey) || "";
  } catch (_error) {
    return "";
  }
}

function storeOperatorToken(token) {
  operatorToken = token.trim();
  try {
    window.localStorage.setItem(operatorTokenKey, operatorToken);
  } catch (_error) {
    // 저장소가 차단되어도 현재 페이지에서는 입력한 토큰을 계속 사용한다.
  }
}

function ensureOperatorToken() {
  if (!operatorToken) {
    storeOperatorToken(window.prompt("서버 시작 로그의 운영자 토큰을 입력하세요.") || "");
  } else if (tokenFromUrl) {
    storeOperatorToken(tokenFromUrl);
  }
  return operatorToken;
}
let latestQuizCandidateId = "";
let scoreParticipantSelectionOverride = "";

const sessionLabels = {
  ready: "준비 중",
  active: "진행 중",
  ended: "종료",
};

const connectionLabels = {
  connected: "참가 중",
  disconnected: "일시 연결 끊김",
  session_ended: "세션 종료",
  dummy: "더미",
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
  const safePageName = ["home", "participants", "game", "results"].includes(pageName)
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

function renderQuiz(quiz, session) {
  const statusLabel = quizLabels[quiz.status] || quiz.status || "-";
  const sessionActive = session.status === "active";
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
  const overrideIsValid = participants.some(
    (participant) => participant.participant_id === scoreParticipantSelectionOverride,
  );
  const selectedParticipantId =
    overrideIsValid
      ? scoreParticipantSelectionOverride
      : participants.some(
          (participant) => participant.participant_id === currentSelection,
        )
      ? currentSelection
      : candidateId || participants[0]?.participant_id || "";

  if (!overrideIsValid) {
    scoreParticipantSelectionOverride = "";
  }

  scoreParticipantSelect.innerHTML = participantOptions(selectedParticipantId);
  scoreParticipantSelect.disabled = !sessionActive || !participants.length;
  scoreTypeSelect.disabled = !sessionActive || !participants.length;
  scorePointsInput.disabled = !sessionActive || !participants.length;
  addScoreButton.disabled = !sessionActive || !participants.length;

}

function renderScoreEvents(scoreEvents, session) {
  const disabled = session.status === "active" ? "" : " disabled";
  if (!scoreEvents.length) {
    scoreRows.innerHTML = '<tr><td colspan="5" class="empty">점수 이력 없음</td></tr>';
    return;
  }

  scoreRows.innerHTML = scoreEvents
    .map(
      (event) => `
        <tr data-score-id="${escapeHtml(event.score_id)}">
          <td>${escapeHtml(event.nickname)}</td>
          <td>${escapeHtml(event.team || "-")}</td>
          <td>${event.score_type === "activity" ? "활동 게임" : "기타"}</td>
          <td>
            <input class="score-edit-points" type="number" step="1" value="${escapeHtml(event.points)}"${disabled} />
          </td>
          <td>
            <button class="small secondary score-update-button" type="button"${disabled}>저장</button>
            <button class="small danger score-delete-button" type="button"${disabled}>삭제</button>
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

  const automaticMvp = results.automatic_mvp || {};
  renderAutomaticMvp(
    medianScorerMvp,
    automaticMvp.median_scorer,
    "score",
    "점",
  );
  renderAutomaticMvp(
    quizChallengerMvp,
    automaticMvp.quiz_challenger,
    "attempt_count",
    "회 시도",
  );
  renderAutomaticMvp(
    activityAceMvp,
    automaticMvp.activity_ace,
    "activity_score",
    "점",
  );
  renderRankingList(
    participantRankings,
    results.participant_rankings || [],
    (row) =>
      `${row.rank}위 ${row.nickname} ${row.score}점 / 정답 ${row.correct_count}회`,
  );

}

function renderAutomaticMvp(element, candidates = [], valueKey, suffix) {
  if (!candidates.length) {
    element.textContent = "-";
    return;
  }
  element.textContent = candidates
    .slice(0, 3)
    .map((candidate) => {
      const team = candidate.team ? ` / ${candidate.team}` : "";
      return `${candidate.nickname}${team} (${candidate[valueKey]}${suffix})`;
    })
    .join(", ");
}

function renderParticipants(participants, session) {
  if (!participants.length) {
    participantRows.innerHTML = '<tr><td colspan="8" class="empty">참가자 없음</td></tr>';
    return;
  }

  const disabled = session.status === "active" ? "" : " disabled";
  const canDeleteDummy = ["active", "ended"].includes(session.status);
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
          <td>${participant.is_dummy ? `
            <button
              class="danger small dummy-delete-button"
              type="button"
              data-dummy-delete="${escapeHtml(participant.participant_id)}"
              data-dummy-name="${escapeHtml(participant.nickname)}"
              ${canDeleteDummy ? "" : "disabled"}
            >삭제</button>
          ` : "-"}</td>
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
  latestQuizCandidateId = quiz.candidate?.participant_id || "";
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
  openDummyDialogButton.disabled = session.status === "ended";
  participantAccessLink.classList.toggle("is-disabled", !sessionActive);
  participantAccessLink.setAttribute(
    "aria-disabled",
    sessionActive ? "false" : "true",
  );
}

function openDummyParticipantDialog() {
  dummyParticipantForm.reset();
  setMessage(dummyParticipantMessage, "");
  if (typeof dummyParticipantDialog.showModal === "function") {
    dummyParticipantDialog.showModal();
  } else {
    dummyParticipantDialog.setAttribute("open", "");
  }
  dummyRealNameInput.focus();
}

function closeDummyParticipantDialog() {
  if (typeof dummyParticipantDialog.close === "function") {
    dummyParticipantDialog.close();
  } else {
    dummyParticipantDialog.removeAttribute("open");
  }
  dummyParticipantForm.reset();
  setMessage(dummyParticipantMessage, "");
}

async function addDummyParticipant(realName, nickname) {
  addDummyParticipantButton.disabled = true;
  setMessage(dummyParticipantMessage, "");
  try {
    await requestJson("/api/participants/dummies", {
      method: "POST",
      body: JSON.stringify({ real_name: realName, nickname }),
    });
    closeDummyParticipantDialog();
    setMessage(participantMessage, `더미 참가자 ${nickname}을(를) 추가했습니다.`);
  } catch (error) {
    const messages = {
      nickname_required: "닉네임을 입력하세요.",
      real_name_required: "실명을 입력하세요.",
      session_ended: "종료된 세션에는 더미 참가자를 추가할 수 없습니다.",
    };
    setMessage(
      dummyParticipantMessage,
      messages[error.message] || "더미 참가자를 추가할 수 없습니다.",
      true,
    );
  } finally {
    addDummyParticipantButton.disabled = false;
  }
}

async function deleteDummyParticipant(participantId, nickname) {
  const confirmed = window.confirm(
    `${nickname} 더미 참가자를 삭제할까요? 관련 점수와 MVP 기록도 함께 삭제됩니다.`,
  );
  if (!confirmed) {
    return;
  }

  setMessage(participantMessage, "");
  try {
    await requestJson(
      `/api/participants/dummies/${encodeURIComponent(participantId)}`,
      { method: "DELETE" },
    );
    setMessage(participantMessage, `더미 참가자 ${nickname}을(를) 삭제했습니다.`);
  } catch (error) {
    const messages = {
      unknown_participant: "이미 삭제되었거나 존재하지 않는 참가자입니다.",
      not_dummy_participant: "일반 참가자는 이 기능으로 삭제할 수 없습니다.",
    };
    setMessage(
      participantMessage,
      messages[error.message] || "더미 참가자를 삭제할 수 없습니다.",
      true,
    );
  }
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
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ensureOperatorToken()}`,
      ...(options?.headers || {}),
    },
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
    return true;
  } catch (error) {
    const messages = {
      candidate_required: "정답 기회 대상자가 없습니다.",
      question_not_started: "문제를 먼저 시작하세요.",
      session_not_started: "세션 시작 후 사용할 수 있습니다.",
      session_ended: "세션이 종료되었습니다.",
      invalid_judgment: "판정 값을 확인하세요.",
    };
    setMessage(quizMessage, messages[error.message] || "퀴즈 상태를 변경할 수 없습니다.", true);
    return false;
  }
}

async function judgeCorrectCandidate() {
  const correctParticipantId = latestQuizCandidateId;
  const judged = await controlQuiz("/api/quiz/judge", { result: "correct" });

  if (
    judged &&
    correctParticipantId &&
    latestParticipants.some(
      (participant) => participant.participant_id === correctParticipantId,
    )
  ) {
    scoreParticipantSelectionOverride = correctParticipantId;
    scoreParticipantSelect.value = correctParticipantId;
  }
}

async function addScore(participantId, points, scoreType) {
  addScoreButton.disabled = true;
  setMessage(scoreMessage, "");
  try {
    await requestJson("/api/scores", {
      method: "POST",
      body: JSON.stringify({
        participant_id: participantId,
        points,
        score_type: scoreType,
      }),
    });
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

async function updateScore(scoreId, points) {
  setMessage(scoreMessage, "");
  try {
    await requestJson(`/api/scores/${encodeURIComponent(scoreId)}`, {
      method: "PATCH",
      body: JSON.stringify({ points }),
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

async function deleteScore(scoreId) {
  if (!window.confirm("이 점수 이력을 삭제할까요?")) {
    return;
  }

  setMessage(scoreMessage, "");
  try {
    await requestJson(`/api/scores/${encodeURIComponent(scoreId)}`, {
      method: "DELETE",
    });
  } catch (error) {
    const message =
      error.message === "unknown_score"
        ? "이미 삭제되었거나 존재하지 않는 점수 이력입니다."
        : error.message === "session_not_started"
        ? "세션 시작 후 점수 이력을 삭제할 수 있습니다."
        : error.message === "session_ended"
        ? "종료된 세션에서는 점수 이력을 삭제할 수 없습니다."
        : "점수 이력을 삭제할 수 없습니다.";
    setMessage(scoreMessage, message, true);
  }
}

function connectOperatorSocket() {
  window.clearTimeout(reconnectTimer);
  const token = ensureOperatorToken();
  if (!token) {
    setConnectionState("토큰 필요", "is-closed");
    return;
  }
  socket = new WebSocket(
    websocketUrl(`/ws/operator?token=${encodeURIComponent(token)}`),
  );
  setConnectionState("연결 중", "");

  socket.addEventListener("open", () => {
    setConnectionState("연결됨", "is-open");
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "state_snapshot") {
      renderState(message.payload);
    } else if (message.type === "error") {
      if (message.message === "operator_unauthorized") {
        storeOperatorToken("");
        setMessage(sessionMessage, "운영자 토큰이 올바르지 않습니다.", true);
      } else {
        setMessage(sessionMessage, `명령을 처리하지 못했습니다: ${message.message}`, true);
      }
    }
  });

  socket.addEventListener("close", (event) => {
    if (event.code === 1008) {
      storeOperatorToken("");
      setMessage(sessionMessage, "운영자 토큰을 다시 입력하세요.", true);
    }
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
judgeCorrectButton.addEventListener("click", judgeCorrectCandidate);
judgeWrongButton.addEventListener("click", () =>
  controlQuiz("/api/quiz/judge", { result: "wrong" }),
);

teamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  addTeam(teamNameInput.value.trim());
});

openDummyDialogButton.addEventListener("click", openDummyParticipantDialog);
closeDummyDialogButton.addEventListener("click", closeDummyParticipantDialog);
cancelDummyDialogButton.addEventListener("click", closeDummyParticipantDialog);
dummyParticipantDialog.addEventListener("click", (event) => {
  if (event.target === dummyParticipantDialog) {
    closeDummyParticipantDialog();
  }
});
dummyParticipantForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const realName = dummyRealNameInput.value.trim();
  const nickname = dummyNicknameInput.value.trim();
  if (!realName || !nickname) {
    setMessage(dummyParticipantMessage, "실명과 닉네임을 모두 입력하세요.", true);
    return;
  }
  addDummyParticipant(realName, nickname);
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

participantRows.addEventListener("click", (event) => {
  const deleteButton = event.target.closest("[data-dummy-delete]");
  if (!deleteButton) {
    return;
  }
  deleteDummyParticipant(
    deleteButton.dataset.dummyDelete,
    deleteButton.dataset.dummyName,
  );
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
    scoreTypeSelect.value,
  );
});

scoreParticipantSelect.addEventListener("change", () => {
  scoreParticipantSelectionOverride = "";
});

scoreRows.addEventListener("click", (event) => {
  const button = event.target.closest(
    ".score-update-button, .score-delete-button",
  );
  if (!button) {
    return;
  }

  const row = button.closest("[data-score-id]");
  if (button.classList.contains("score-delete-button")) {
    deleteScore(row.dataset.scoreId);
    return;
  }

  const pointsInput = row.querySelector(".score-edit-points");
  updateScore(row.dataset.scoreId, Number(pointsInput.value));
});

window.addEventListener("hashchange", activatePageFromHash);
activatePageFromHash();
fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
connectOperatorSocket();
