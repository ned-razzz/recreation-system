function getMvpApiBase() {
  const configuredApiBase = new URLSearchParams(window.location.search).get("apiBase");
  if (configuredApiBase) return configuredApiBase.replace(/\/$/, "");
  if (["http:", "https:"].includes(window.location.protocol)) return window.location.origin;
  return "http://127.0.0.1:8000";
}

function renderMvp(candidate) {
  const name = document.querySelector(".person-name");
  const team = document.querySelector(".team-name");
  const record = document.querySelector(".record");
  const metric = document.body.dataset.mvpMetric;
  const suffix = document.body.dataset.mvpSuffix || "";

  name.textContent = candidate?.nickname || "-";
  team.textContent = candidate?.team || "-";
  record.textContent = candidate ? `${candidate[metric]}${suffix}` : "-";
}

async function loadMvp() {
  renderMvp(null);
  const response = await fetch(`${getMvpApiBase()}/api/presentation/mvp`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error("mvp_unavailable");
  const payload = await response.json();
  const candidates = payload.categories?.[document.body.dataset.mvpCategory] || [];
  renderMvp(candidates[0]);
}

loadMvp().catch(() => renderMvp(null));

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.type !== "recreation-slide-activate") {
    return;
  }
  loadMvp().catch(() => renderMvp(null));
});
