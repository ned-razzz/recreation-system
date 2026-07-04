const connectionState = document.querySelector("#connectionState");
const sessionStatus = document.querySelector("#sessionStatus");
const participantCount = document.querySelector("#participantCount");
const connectedCount = document.querySelector("#connectedCount");
const participantRows = document.querySelector("#participantRows");
const lastUpdated = document.querySelector("#lastUpdated");
const startSessionButton = document.querySelector("#startSessionButton");
const endSessionButton = document.querySelector("#endSessionButton");
const accessState = document.querySelector("#accessState");
const participantQr = document.querySelector("#participantQr");
const participantUrl = document.querySelector("#participantUrl");
const copyUrlButton = document.querySelector("#copyUrlButton");
const candidateUrls = document.querySelector("#candidateUrls");

let socket;
let reconnectTimer;
let currentParticipantUrl = "";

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

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

async function copyParticipantUrl() {
  if (!currentParticipantUrl) {
    return;
  }

  if (navigator.clipboard) {
    await navigator.clipboard.writeText(currentParticipantUrl);
  } else {
    const textarea = document.createElement("textarea");
    textarea.value = currentParticipantUrl;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }

  copyUrlButton.textContent = "복사됨";
  window.setTimeout(() => {
    copyUrlButton.textContent = "주소 복사";
  }, 1200);
}

function renderAccessInfo(accessInfo) {
  currentParticipantUrl = accessInfo.recommended_user_url;
  participantUrl.textContent = currentParticipantUrl;
  participantUrl.href = currentParticipantUrl;
  participantQr.src = `/api/qr?url=${encodeURIComponent(currentParticipantUrl)}`;
  participantQr.hidden = false;

  const candidateUrlList = uniqueValues([
    accessInfo.request_user_url,
    ...(accessInfo.lan_user_urls || []),
  ]);
  candidateUrls.replaceChildren(
    ...candidateUrlList.map((url) => {
      const link = document.createElement("a");
      link.href = url;
      link.textContent = url;
      link.target = "_blank";
      link.rel = "noreferrer";
      return link;
    }),
  );

  accessState.textContent = (accessInfo.lan_user_urls || []).length
    ? "LAN 주소 준비"
    : "LAN 주소 확인 필요";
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
    participantRows.innerHTML = '<tr><td colspan="5" class="empty">참가자 없음</td></tr>';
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

async function fetchAccessInfo() {
  const response = await fetch("/api/access-info");
  if (!response.ok) {
    throw new Error("access_info_failed");
  }
  renderAccessInfo(await response.json());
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
copyUrlButton.addEventListener("click", () => {
  copyParticipantUrl().catch(() => {
    accessState.textContent = "복사 실패";
  });
});

fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
fetchAccessInfo().catch(() => {
  accessState.textContent = "주소 확인 실패";
});
connectOperatorSocket();
