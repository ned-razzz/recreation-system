const page = document.body.dataset.page;
const participantIdKey = "recreation.participant_id";
const nicknameKey = "recreation.nickname";
const realNameKey = "recreation.real_name";
const participantIdFromUrl = new URLSearchParams(window.location.search).get(
  "participant_id",
);

function readStoredValue(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (_error) {
    return null;
  }
}

function writeStoredValue(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_error) {
    // 일부 인앱 브라우저는 저장소 접근을 차단한다. URL의 참가자 ID로 계속 진행한다.
  }
}

function removeStoredValue(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (_error) {
    // 저장소가 차단된 환경에서도 페이지 이동은 계속되어야 한다.
  }
}

let currentParticipantId = participantIdFromUrl || readStoredValue(participantIdKey);
let currentNickname = readStoredValue(nicknameKey);
let currentRealName = readStoredValue(realNameKey);
let currentParticipant = null;
let socket;
let reconnectTimer;
let pingTimer;
let isLeavingPage = false;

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

const responseLabels = {
  answer_available: "지금 정답 버튼을 누를 수 있습니다.",
  judgment_pending: "정답 기회를 얻었습니다. 판정을 기다려 주세요.",
  candidate_selected: "다른 참가자의 판정을 기다리고 있습니다.",
  judged_correct: "정답 처리되었습니다.",
  judged_wrong: "오답 처리되었습니다.",
  wrong_limited: "오답 제한 중입니다.",
  unavailable: "정답 버튼 대기 중입니다.",
};

function element(id) {
  return document.getElementById(id);
}

function websocketUrl(path) {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

function setText(id, value) {
  const target = element(id);
  if (target) {
    target.textContent = value;
  }
}

function setMessage(target, message, isError = false) {
  if (!target) {
    return;
  }
  target.textContent = message;
  target.classList.toggle("is-error", isError);
}

function storeParticipant(participant) {
  currentParticipantId = participant.participant_id;
  currentNickname = participant.nickname;
  currentRealName = participant.real_name || "";
  currentParticipant = participant;
  writeStoredValue(participantIdKey, currentParticipantId);
  writeStoredValue(nicknameKey, currentNickname);
  writeStoredValue(realNameKey, currentRealName);
}

function clearParticipant() {
  currentParticipantId = null;
  currentNickname = null;
  currentRealName = null;
  currentParticipant = null;
  removeStoredValue(participantIdKey);
  removeStoredValue(nicknameKey);
  removeStoredValue(realNameKey);
}

function participantPageUrl(path) {
  const url = new URL(path, window.location.origin);
  if (currentParticipantId) {
    url.searchParams.set("participant_id", currentParticipantId);
  }
  return `${url.pathname}${url.search}`;
}

async function requestJson(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.detail || "request_failed");
  }
  return payload;
}

async function fetchSnapshot() {
  return requestJson("/api/state");
}

async function joinParticipant(nickname, realName, participantId = null) {
  return requestJson("/api/participants/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nickname,
      real_name: realName,
      participant_id: participantId,
    }),
  });
}

function findCurrentParticipant(snapshot) {
  return (snapshot.participants || []).find(
    (participant) => participant.participant_id === currentParticipantId,
  );
}

function redirectToJoin() {
  isLeavingPage = true;
  clearParticipant();
  window.location.replace("/user");
}

function updateParticipantLinks() {
  document.querySelectorAll("[data-participant-link]").forEach((link) => {
    link.href = participantPageUrl(link.getAttribute("href"));
  });
}

function renderSessionStatus(session) {
  setText("sessionStatus", sessionLabels[session.status] || session.status || "-");
}

function renderLobby(snapshot, participant) {
  const session = snapshot.session || { status: "ready" };
  renderSessionStatus(session);
  setText("profileInitial", participant.nickname.slice(0, 1).toUpperCase());
  setText("profileNickname", participant.nickname);
  setText("profileTeam", participant.team || "팀 미배정");
  setText("participantId", participant.participant_id);
  setText("participantRealName", participant.real_name || "-");
  setText("participantTeam", participant.team || "미배정");
  setText(
    "participantStatus",
    connectionLabels[participant.connection_status] || participant.connection_status,
  );
  const nicknameInput = element("nicknameInput");
  if (nicknameInput && document.activeElement !== nicknameInput) {
    nicknameInput.value = participant.nickname;
  }
}

function rankingRow(row, type, isMine = false) {
  const item = document.createElement("li");
  if (isMine) {
    item.classList.add("is-mine");
  }

  const rank = document.createElement("strong");
  rank.className = "rank-number";
  rank.textContent = String(row.rank);

  const identity = document.createElement("span");
  identity.className = "rank-identity";
  const name = document.createElement("b");
  name.textContent = type === "team" ? row.team : row.nickname;
  identity.append(name);
  if (type === "participant") {
    const team = document.createElement("small");
    team.textContent = row.team || "팀 미배정";
    identity.append(team);
  }

  const score = document.createElement("strong");
  score.className = "rank-score";
  score.textContent = `${row.score}점`;
  item.append(rank, identity, score);
  return item;
}

function renderRanking(listId, ownId, rows, type, ownMatcher) {
  const list = element(listId);
  const own = element(ownId);
  if (!list || !own) {
    return;
  }

  list.replaceChildren();
  const topRows = rows.slice(0, 5);
  if (!topRows.length) {
    const empty = document.createElement("li");
    empty.className = "ranking-empty";
    empty.textContent = "아직 순위가 없습니다.";
    list.append(empty);
  } else {
    topRows.forEach((row) => list.append(rankingRow(row, type, ownMatcher(row))));
  }

  const ownRow = rows.find(ownMatcher);
  const ownIsVisible = topRows.some(ownMatcher);
  own.replaceChildren();
  own.hidden = !ownRow || ownIsVisible;
  if (ownRow && !ownIsVisible) {
    const label = document.createElement("span");
    label.textContent = type === "team" ? "내 팀 순위" : "내 순위";
    const row = rankingRow(ownRow, type, true);
    own.append(label, row);
  }
}

function renderAnswerState(participant, quiz, session) {
  const answerButton = element("answerButton");
  if (!answerButton) {
    return;
  }

  const responseStatus = participant.response_status || "unavailable";
  const questionActive = quiz.status && quiz.status !== "idle";
  const candidateIsOther =
    quiz.candidate?.participant_id &&
    quiz.candidate.participant_id !== participant.participant_id;
  const limitSuffix =
    responseStatus === "wrong_limited" && participant.wrong_limit_remaining
      ? ` (${participant.wrong_limit_remaining}회 남음)`
      : "";

  let activityState = "대기";
  if (responseStatus === "judged_correct") {
    activityState = "정답";
  } else if (["judged_wrong", "wrong_limited"].includes(responseStatus)) {
    activityState = "오답";
  } else if (questionActive && candidateIsOther) {
    activityState = "다른 참가자";
  } else if (questionActive) {
    activityState = "진행";
  }
  setText("answerState", activityState);
  setMessage(
    element("answerMessage"),
    `${responseLabels[responseStatus] || responseStatus}${limitSuffix}`,
  );
  answerButton.disabled = session.status !== "active" || !participant.can_answer;
  answerButton.classList.toggle("is-ready", !answerButton.disabled);
}

function renderActivity(snapshot, participant) {
  const session = snapshot.session || { status: "ready" };
  const quiz = snapshot.quiz || { status: "idle", question_number: 0 };
  const participantRows = snapshot.scores?.participants || [];
  const teamRows = snapshot.scores?.teams || [];
  const myRanking = participantRows.find(
    (row) => row.participant_id === participant.participant_id,
  );
  const myTeamRanking = teamRows.find((row) => row.team === participant.team);

  renderSessionStatus(session);
  setText("participantNickname", participant.nickname);
  setText("participantId", participant.participant_id);
  setText("myScore", String(participant.score ?? 0));
  setText("myRank", myRanking ? `${myRanking.rank}위` : "순위 -");
  setText("teamName", participant.team || "팀 미배정");
  setText("teamScore", String(participant.team_score ?? 0));
  setText("teamRank", myTeamRanking ? `${myTeamRanking.rank}위` : "순위 -");
  renderAnswerState(participant, quiz, session);
  renderRanking(
    "participantRanking",
    "myParticipantRanking",
    participantRows,
    "participant",
    (row) => row.participant_id === participant.participant_id,
  );
  renderRanking(
    "teamRanking",
    "myTeamRanking",
    teamRows,
    "team",
    (row) => Boolean(participant.team) && row.team === participant.team,
  );
}

function renderParticipantPage(snapshot) {
  const participant = findCurrentParticipant(snapshot);
  if (!participant) {
    redirectToJoin();
    return false;
  }

  storeParticipant(participant);
  currentParticipant = participant;
  updateParticipantLinks();
  if (page === "lobby") {
    renderLobby(snapshot, participant);
  } else if (page === "activity") {
    renderActivity(snapshot, participant);
  }
  setText("lastUpdatedAt", new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }));
  return true;
}

function setSocketState(label, className = "") {
  const socketState = element("socketState");
  if (socketState) {
    socketState.textContent = label;
    socketState.className = `status-pill ${className}`.trim();
  }
  setText("serverNetworkState", label);
}

function renderBrowserNetworkState() {
  const online = window.navigator.onLine;
  setText("browserNetworkState", online ? "온라인" : "오프라인");
  const target = element("browserNetworkState");
  target?.classList.toggle("is-error", !online);
  if (!online) {
    setSocketState("오프라인", "is-closed");
  }
}

function connectParticipantSocket() {
  if (!currentParticipantId || !window.navigator.onLine) {
    return;
  }

  window.clearTimeout(reconnectTimer);
  window.clearInterval(pingTimer);
  const previousSocket = socket;
  if (
    previousSocket &&
    [WebSocket.OPEN, WebSocket.CONNECTING].includes(previousSocket.readyState)
  ) {
    previousSocket.close();
  }

  const activeSocket = new WebSocket(
    websocketUrl(`/ws/user/${currentParticipantId}`),
  );
  socket = activeSocket;
  setSocketState("연결 중");

  activeSocket.addEventListener("open", () => {
    if (socket !== activeSocket) {
      return;
    }
    setSocketState("연결됨", "is-open");
    pingTimer = window.setInterval(() => {
      if (activeSocket.readyState === WebSocket.OPEN) {
        activeSocket.send(JSON.stringify({ type: "ping" }));
      }
    }, 25000);
  });

  activeSocket.addEventListener("message", (event) => {
    if (socket !== activeSocket) {
      return;
    }
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (_error) {
      return;
    }
    if (message.type === "state_snapshot") {
      renderParticipantPage(message.payload);
    } else if (message.type === "error" && message.message === "unknown_participant") {
      redirectToJoin();
    }
  });

  activeSocket.addEventListener("close", () => {
    if (socket !== activeSocket || isLeavingPage) {
      return;
    }
    window.clearInterval(pingTimer);
    if (!window.navigator.onLine) {
      setSocketState("오프라인", "is-closed");
      return;
    }
    setSocketState("재연결 중", "is-closed");
    reconnectTimer = window.setTimeout(connectParticipantSocket, 1200);
  });
}

function bindNetworkEvents() {
  renderBrowserNetworkState();
  window.addEventListener("online", () => {
    renderBrowserNetworkState();
    connectParticipantSocket();
  });
  window.addEventListener("offline", renderBrowserNetworkState);
  window.addEventListener("beforeunload", () => {
    isLeavingPage = true;
    window.clearTimeout(reconnectTimer);
    window.clearInterval(pingTimer);
  });
}

function bindJoinPage() {
  const form = element("joinForm");
  const nicknameInput = element("nicknameInput");
  const realNameInput = element("realNameInput");
  const joinButton = element("joinButton");
  const formMessage = element("formMessage");

  nicknameInput.value = currentNickname || "";
  realNameInput.value = currentRealName || "";
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const nickname = nicknameInput.value.trim();
    const realName = realNameInput.value.trim();
    if (!realName || !nickname) {
      setMessage(formMessage, "실명과 닉네임을 모두 입력하세요.", true);
      return;
    }

    joinButton.disabled = true;
    setMessage(formMessage, "접속하고 있습니다.");
    let payload;
    try {
      payload = await joinParticipant(nickname, realName, currentParticipantId);
    } catch (error) {
      const messages = {
        session_not_started: "세션이 아직 시작되지 않았습니다.",
        session_ended: "세션이 종료되었습니다.",
      };
      setMessage(formMessage, messages[error.message] || "접속할 수 없습니다.", true);
      joinButton.disabled = false;
      return;
    }

    storeParticipant(payload.participant);
    setMessage(formMessage, "접속했습니다. 로비로 이동합니다.");
    isLeavingPage = true;
    window.location.assign(participantPageUrl("/user/lobby"));
  });
}

function bindNicknameForm() {
  const form = element("nicknameForm");
  if (!form) {
    return;
  }
  const input = element("nicknameInput");
  const button = element("nicknameButton");
  const message = element("nicknameMessage");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const nickname = input.value.trim();
    if (!nickname) {
      setMessage(message, "닉네임을 입력하세요.", true);
      return;
    }

    button.disabled = true;
    try {
      const payload = await joinParticipant(
        nickname,
        currentParticipant.real_name,
        currentParticipantId,
      );
      storeParticipant(payload.participant);
      renderParticipantPage(payload.state);
      setMessage(message, "닉네임을 변경했습니다.");
    } catch (error) {
      const messages = {
        session_ended: "종료된 세션에서는 닉네임을 변경할 수 없습니다.",
        session_not_started: "진행 중인 세션에서 변경할 수 있습니다.",
      };
      setMessage(message, messages[error.message] || "닉네임을 변경하지 못했습니다.", true);
    } finally {
      button.disabled = false;
    }
  });
}

function bindAnswerButton() {
  const button = element("answerButton");
  if (!button) {
    return;
  }
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const payload = await requestJson("/api/quiz/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participant_id: currentParticipantId }),
      });
      renderParticipantPage(payload.state);
    } catch (error) {
      const messages = {
        answer_not_accepting: "지금은 정답 버튼을 누를 수 없습니다.",
        answer_blocked: "오답 제한 중입니다.",
        candidate_already_selected: "다른 참가자가 먼저 정답 기회를 얻었습니다.",
        unknown_participant: "참가자 정보를 찾을 수 없습니다.",
      };
      setMessage(
        element("answerMessage"),
        messages[error.message] || "정답 버튼 입력에 실패했습니다.",
        true,
      );
      const snapshot = await fetchSnapshot().catch(() => null);
      if (snapshot) {
        renderParticipantPage(snapshot);
      }
    }
  });
}

async function bootJoinPage() {
  bindJoinPage();
  try {
    const snapshot = await fetchSnapshot();
    const session = snapshot.session || { status: "ready" };
    renderSessionStatus(session);
    element("joinButton").disabled = session.status !== "active";
    if (session.status === "ready") {
      setMessage(element("formMessage"), "운영자가 세션을 시작하면 접속할 수 있습니다.");
    } else if (session.status === "ended") {
      setMessage(element("formMessage"), "세션이 종료되었습니다.");
    }
  } catch (_error) {
    setText("sessionStatus", "조회 실패");
    element("joinButton").disabled = true;
    setMessage(element("formMessage"), "서버 상태를 확인할 수 없습니다.", true);
  }
}

async function bootParticipantPage() {
  if (!currentParticipantId) {
    redirectToJoin();
    return;
  }

  bindNetworkEvents();
  bindNicknameForm();
  bindAnswerButton();
  await loadParticipantPage();
}

async function loadParticipantPage() {
  try {
    const snapshot = await fetchSnapshot();
    if (renderParticipantPage(snapshot)) {
      connectParticipantSocket();
    }
  } catch (_error) {
    setSocketState("조회 실패", "is-closed");
    reconnectTimer = window.setTimeout(loadParticipantPage, 1200);
  }
}

if (page === "join") {
  bootJoinPage();
} else {
  bootParticipantPage();
}
