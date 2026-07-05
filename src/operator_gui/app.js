const connectionState = document.querySelector("#connectionState");
const sessionStatus = document.querySelector("#sessionStatus");
const participantCount = document.querySelector("#participantCount");
const connectedCount = document.querySelector("#connectedCount");
const participantRows = document.querySelector("#participantRows");
const lastUpdated = document.querySelector("#lastUpdated");
const startSessionButton = document.querySelector("#startSessionButton");
const endSessionButton = document.querySelector("#endSessionButton");

let socket;
let reconnectTimer;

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

function renderState(snapshot) {
  const participants = snapshot.participants || [];
  const session = snapshot.session || { status: "ready" };
  const activeConnections = participants.filter(
    (participant) => participant.connection_status === "connected",
  ).length;

  sessionStatus.textContent = sessionLabels[session.status] || session.status;
  participantCount.textContent = String(participants.length);
  connectedCount.textContent = String(activeConnections);
  lastUpdated.textContent = new Date().toLocaleTimeString("ko-KR");

  startSessionButton.disabled = session.status === "active" || session.status === "ended";
  endSessionButton.disabled = session.status !== "active";

  if (!participants.length) {
    participantRows.innerHTML = '<tr><td colspan="6" class="empty">참가자 없음</td></tr>';
    return;
  }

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
          <td>${escapeHtml(participant.team || "미배정")}</td>
          <td>${escapeHtml(participant.score ?? 0)}</td>
        </tr>
      `;
    })
    .join("");
}

async function fetchSnapshot() {
  const response = await fetch("/api/state");
  if (!response.ok) {
    throw new Error("state_fetch_failed");
  }
  renderState(await response.json());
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

fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
connectOperatorSocket();
