const joinPanel = document.querySelector("#joinPanel");
const joinForm = document.querySelector("#joinForm");
const nicknameInput = document.querySelector("#nicknameInput");
const realNameInput = document.querySelector("#realNameInput");
const joinButton = document.querySelector("#joinButton");
const formMessage = document.querySelector("#formMessage");
const answerPanel = document.querySelector("#answerPanel");
const answerState = document.querySelector("#answerState");
const answerButton = document.querySelector("#answerButton");
const answerMessage = document.querySelector("#answerMessage");
const socketState = document.querySelector("#socketState");
const sessionStatus = document.querySelector("#sessionStatus");
const nicknameStatus = document.querySelector("#nicknameStatus");
const participantStatus = document.querySelector("#participantStatus");
const myScoreStatus = document.querySelector("#myScoreStatus");
const teamScoreStatus = document.querySelector("#teamScoreStatus");
const participantId = document.querySelector("#participantId");
const participantNickname = document.querySelector("#participantNickname");
const participantRealName = document.querySelector("#participantRealName");
const participantTeam = document.querySelector("#participantTeam");

const participantIdKey = "recreation.participant_id";
const nicknameKey = "recreation.nickname";
const realNameKey = "recreation.real_name";

let currentParticipantId = window.localStorage.getItem(participantIdKey);
let currentNickname = window.localStorage.getItem(nicknameKey);
let currentRealName = window.localStorage.getItem(realNameKey);
let socket;
let reconnectTimer;
let pingTimer;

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
  answer_available: "정답 버튼을 누를 수 있습니다.",
  judgment_pending: "정답 기회를 얻었습니다.",
  candidate_selected: "다른 참가자의 판정 대기 중입니다.",
  judged_correct: "정답 처리되었습니다.",
  judged_wrong: "오답 처리되었습니다.",
  wrong_limited: "오답 제한 중입니다.",
  unavailable: "정답 버튼 대기 중입니다.",
};

function websocketUrl(path) {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

function setSocketState(label, className) {
  socketState.textContent = label;
  socketState.className = `connection ${className}`;
}

function setFormMessage(message, isError = false) {
  formMessage.textContent = message;
  formMessage.classList.toggle("is-error", isError);
}

function setAnswerMessage(message, isError = false) {
  answerMessage.textContent = message;
  answerMessage.classList.toggle("is-error", isError);
}

function renderAnswerState(participant, quiz, session) {
  const quizIsVisible = participant && quiz.status && quiz.status !== "idle";
  answerPanel.hidden = !quizIsVisible;

  if (!quizIsVisible) {
    answerButton.disabled = true;
    setAnswerMessage("");
    return;
  }

  const responseStatus = participant.response_status || "unavailable";
  const limitSuffix =
    responseStatus === "wrong_limited" && participant.wrong_limit_remaining
      ? ` (${participant.wrong_limit_remaining}회 남음)`
      : "";

  answerState.textContent =
    quiz.question_number > 0
      ? `문제 ${quiz.question_number}`
      : "정답 버튼 대기";
  setAnswerMessage(`${responseLabels[responseStatus] || responseStatus}${limitSuffix}`);
  answerButton.disabled = session.status === "ended" || !participant.can_answer;
}

function renderState(snapshot) {
  const session = snapshot.session || { status: "ready" };
  const quiz = snapshot.quiz || { status: "idle", question_number: 0 };
  const participants = snapshot.participants || [];
  const participant = participants.find(
    (item) => item.participant_id === currentParticipantId,
  );

  sessionStatus.textContent = sessionLabels[session.status] || session.status;
  const sessionActive = session.status === "active";
  joinButton.disabled = !sessionActive;
  nicknameInput.disabled = Boolean(participant) || !sessionActive;
  realNameInput.disabled = Boolean(participant) || !sessionActive;
  joinPanel.hidden = Boolean(participant);

  if (!participant) {
    nicknameStatus.textContent = currentNickname || "-";
    participantStatus.textContent =
      session.status === "ready"
        ? "세션 시작 대기"
        : session.status === "ended"
        ? "세션 종료"
        : "미접속";
    myScoreStatus.textContent = "0";
    teamScoreStatus.textContent = "0";
    participantId.textContent = currentParticipantId || "-";
    participantNickname.textContent = currentNickname || "-";
    participantRealName.textContent = currentRealName || "-";
    participantTeam.textContent = "미배정";
    renderAnswerState(null, quiz, session);
    return;
  }

  currentNickname = participant.nickname;
  currentRealName = participant.real_name || "";
  window.localStorage.setItem(nicknameKey, participant.nickname);
  window.localStorage.setItem(realNameKey, currentRealName);

  nicknameStatus.textContent = participant.nickname;
  participantStatus.textContent =
    connectionLabels[participant.connection_status] || participant.connection_status;
  myScoreStatus.textContent = String(participant.score ?? 0);
  teamScoreStatus.textContent = String(participant.team_score ?? 0);
  participantId.textContent = participant.participant_id;
  participantNickname.textContent = participant.nickname;
  participantRealName.textContent = currentRealName || "-";
  participantTeam.textContent = participant.team || "미배정";
  renderAnswerState(participant, quiz, session);
}

async function fetchSnapshot() {
  const response = await fetch("/api/state");
  if (!response.ok) {
    throw new Error("state_fetch_failed");
  }
  const snapshot = await response.json();
  renderState(snapshot);
  return snapshot;
}

async function joinParticipant(nickname, realName, participantIdToRestore) {
  joinButton.disabled = true;
  setFormMessage("");

  const response = await fetch("/api/participants/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nickname,
      real_name: realName,
      participant_id: participantIdToRestore || null,
    }),
  });

  if (!response.ok) {
    const detail = await response.json().catch(() => ({ detail: "join_failed" }));
    throw new Error(detail.detail || "join_failed");
  }

  const payload = await response.json();
  currentParticipantId = payload.participant.participant_id;
  currentNickname = payload.participant.nickname;
  currentRealName = payload.participant.real_name;
  window.localStorage.setItem(participantIdKey, currentParticipantId);
  window.localStorage.setItem(nicknameKey, currentNickname);
  window.localStorage.setItem(realNameKey, currentRealName);
  renderState(payload.state);
  connectParticipantSocket();
}

async function submitAnswer() {
  if (!currentParticipantId) {
    return;
  }

  answerButton.disabled = true;
  try {
    const response = await fetch("/api/quiz/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participant_id: currentParticipantId }),
    });

    if (!response.ok) {
      const detail = await response.json().catch(() => ({ detail: "answer_failed" }));
      throw new Error(detail.detail || "answer_failed");
    }

    const payload = await response.json();
    renderState(payload.state);
  } catch (error) {
    const messages = {
      answer_not_accepting: "지금은 정답 버튼을 누를 수 없습니다.",
      answer_blocked: "오답 제한 중입니다.",
      candidate_already_selected: "이미 정답 기회 대상자가 선정되었습니다.",
      unknown_participant: "참가자 정보를 찾을 수 없습니다.",
    };
    setAnswerMessage(messages[error.message] || "정답 버튼 입력에 실패했습니다.", true);
    await fetchSnapshot().catch(() => setSocketState("조회 실패", "is-closed"));
  }
}

function connectParticipantSocket() {
  if (!currentParticipantId) {
    return;
  }

  window.clearTimeout(reconnectTimer);
  window.clearInterval(pingTimer);

  socket = new WebSocket(websocketUrl(`/ws/user/${currentParticipantId}`));
  setSocketState("연결 중", "");

  socket.addEventListener("open", () => {
    setSocketState("연결됨", "is-open");
    pingTimer = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "ping" }));
      }
    }, 25000);
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "state_snapshot") {
      renderState(message.payload);
    }
  });

  socket.addEventListener("close", () => {
    window.clearInterval(pingTimer);
    setSocketState("끊김", "is-closed");
    reconnectTimer = window.setTimeout(connectParticipantSocket, 1200);
  });
}

joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nickname = nicknameInput.value.trim();
  const realName = realNameInput.value.trim();
  if (!nickname) {
    setFormMessage("닉네임을 입력하세요.", true);
    return;
  }
  if (!realName) {
    setFormMessage("실명을 입력하세요.", true);
    return;
  }

  try {
    await joinParticipant(nickname, realName, currentParticipantId);
  } catch (error) {
    joinButton.disabled = ["session_not_started", "session_ended"].includes(
      error.message,
    );
    const message =
      error.message === "session_not_started"
        ? "세션 시작 후 접속할 수 있습니다."
        : error.message === "session_ended"
        ? "세션이 종료되었습니다."
        : "접속할 수 없습니다.";
    setFormMessage(message, true);
  }
});

answerButton.addEventListener("click", submitAnswer);

async function boot() {
  if (currentNickname) {
    nicknameInput.value = currentNickname;
  }
  if (currentRealName) {
    realNameInput.value = currentRealName;
  }

  await fetchSnapshot().catch(() => setSocketState("조회 실패", "is-closed"));

  if (currentParticipantId && currentNickname && currentRealName) {
    try {
      await joinParticipant(currentNickname, currentRealName, currentParticipantId);
    } catch (error) {
      if (!["session_not_started", "session_ended"].includes(error.message)) {
        connectParticipantSocket();
      }
    }
  }
}

boot();
