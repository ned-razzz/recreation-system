const connectionState = document.querySelector("#connectionState");
const sessionStatus = document.querySelector("#sessionStatus");
const participantCount = document.querySelector("#participantCount");
const connectedCount = document.querySelector("#connectedCount");
const participantRows = document.querySelector("#participantRows");
const lastUpdated = document.querySelector("#lastUpdated");
const startSessionButton = document.querySelector("#startSessionButton");
const endSessionButton = document.querySelector("#endSessionButton");
const teamForm = document.querySelector("#teamForm");
const teamNameInput = document.querySelector("#teamNameInput");
const addTeamButton = document.querySelector("#addTeamButton");
const teamMessage = document.querySelector("#teamMessage");
const teamList = document.querySelector("#teamList");
const teamCount = document.querySelector("#teamCount");

let socket;
let reconnectTimer;
let latestTeams = [];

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

function setTeamMessage(message, isError = false) {
  teamMessage.textContent = message;
  teamMessage.classList.toggle("is-error", isError);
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

function renderTeams(teams) {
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
          >
            삭제
          </button>
        </div>
      `,
    )
    .join("");
}

function renderState(snapshot) {
  const participants = snapshot.participants || [];
  const session = snapshot.session || { status: "ready" };
  const teams = snapshot.teams || [];
  const activeConnections = participants.filter(
    (participant) => participant.connection_status === "connected",
  ).length;

  renderTeams(teams);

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
          <td>
            <select class="team-select" data-participant-id="${escapeHtml(participant.participant_id)}">
              ${teamOptionList(participant.team)}
            </select>
          </td>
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
  setTeamMessage("");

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
        : "팀을 추가할 수 없습니다.";
    setTeamMessage(message, true);
  } finally {
    addTeamButton.disabled = false;
  }
}

async function deleteTeam(team) {
  setTeamMessage("");
  try {
    await requestJson(`/api/teams/${encodeURIComponent(team)}`, {
      method: "DELETE",
    });
  } catch (error) {
    const message =
      error.message === "unknown_team"
        ? "이미 삭제된 팀입니다."
        : "팀을 삭제할 수 없습니다.";
    setTeamMessage(message, true);
  }
}

async function assignParticipantTeam(participantId, team) {
  await requestJson(`/api/participants/${encodeURIComponent(participantId)}/team`, {
    method: "POST",
    body: JSON.stringify({ team: team || null }),
  });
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

fetchSnapshot().catch(() => setConnectionState("조회 실패", "is-closed"));
connectOperatorSocket();
