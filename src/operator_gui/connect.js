const accessState = document.querySelector("#accessState");
const participantQr = document.querySelector("#participantQr");
const participantUrl = document.querySelector("#participantUrl");
const copyUrlButton = document.querySelector("#copyUrlButton");
const candidateUrls = document.querySelector("#candidateUrls");

let currentParticipantUrl = "";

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

async function fetchAccessInfo() {
  const response = await fetch("/api/access-info");
  if (!response.ok) {
    throw new Error("access_info_failed");
  }
  renderAccessInfo(await response.json());
}

copyUrlButton.addEventListener("click", () => {
  copyParticipantUrl().catch(() => {
    accessState.textContent = "복사 실패";
  });
});

fetchAccessInfo().catch(() => {
  accessState.textContent = "주소 확인 실패";
});
