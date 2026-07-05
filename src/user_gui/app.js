const joinPanel = document.querySelector("#joinPanel");
const joinForm = document.querySelector("#joinForm");
const nicknameInput = document.querySelector("#nicknameInput");
const realNameInput = document.querySelector("#realNameInput");
const joinButton = document.querySelector("#joinButton");
const formMessage = document.querySelector("#formMessage");
const socketState = document.querySelector("#socketState");
const sessionStatus = document.querySelector("#sessionStatus");
const nicknameStatus = document.querySelector("#nicknameStatus");
const participantStatus = document.querySelector("#participantStatus");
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

function renderState(snapshot) {
  const session = snapshot.session || { status: "ready" };
  const participants = snapshot.participants || [];
  const participant = participants.find(
    (item) => item.participant_id === currentParticipantId,
  );

  sessionStatus.textContent = sessionLabels[session.status] || session.status;
  joinButton.disabled = session.status === "ended";
  nicknameInput.disabled = Boolean(participant) || session.status === "ended";
  realNameInput.disabled = Boolean(participant) || session.status === "ended";
  joinPanel.hidden = Boolean(participant);

  if (!participant) {
    nicknameStatus.textContent = currentNickname || "-";
    participantStatus.textContent =
      session.status === "ended" ? "세션 종료" : "미접속";
    participantId.textContent = currentParticipantId || "-";
    participantNickname.textContent = currentNickname || "-";
    participantRealName.textContent = currentRealName || "-";
    participantTeam.textContent = "미배정";
    return;
  }

  currentNickname = participant.nickname;
  currentRealName = participant.real_name || "";
  window.localStorage.setItem(nicknameKey, participant.nickname);
  window.localStorage.setItem(realNameKey, currentRealName);

  nicknameStatus.textContent = participant.nickname;
  participantStatus.textContent =
    connectionLabels[participant.connection_status] || participant.connection_status;
  participantId.textContent = participant.participant_id;
  participantNickname.textContent = participant.nickname;
  participantRealName.textContent = currentRealName || "-";
  participantTeam.textContent = participant.team || "미배정";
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
    joinButton.disabled = false;
    const message =
      error.message === "session_ended"
        ? "세션이 종료되었습니다."
        : "접속할 수 없습니다.";
    setFormMessage(message, true);
  }
});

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
      connectParticipantSocket();
    }
  }
}

boot();
