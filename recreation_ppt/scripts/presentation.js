const slideSources = [
  {
    src: "./slides/01-cover.html",
    title: "합동 수련회 레크레이션",
    type: "cover"
  },
  {
    src: "./slides/02-agenda.html",
    title: "목차",
    type: "agenda"
  },
  {
    src: "./slides/03-access/03-section-access.html",
    title: "시스템 접속 안내",
    type: "section"
  },
  {
    src: "./slides/03-access/03-01-access-join-01.html",
    title: "참여자 접속 방법",
    type: "content"
  },
  {
    src: "./slides/03-access/03-02-access-usage-01.html",
    title: "시스템 사용 방법",
    type: "content"
  },
  {
    src: "./slides/03-access/03-03-access-team-01.html",
    title: "팀 배정",
    type: "content"
  },
  {
    src: "./slides/04-section-quiz.html",
    title: "퀴즈 게임",
    type: "section"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-cover.html",
    title: "브랜드 맞추기",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-description.html",
    title: "브랜드 맞추기 설명",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-01.html",
    title: "브랜드 맞추기 문제 1",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-01.html",
    title: "브랜드 맞추기 정답 1",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-02.html",
    title: "브랜드 맞추기 문제 2",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-02.html",
    title: "브랜드 맞추기 정답 2",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-03.html",
    title: "브랜드 맞추기 문제 3",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-03.html",
    title: "브랜드 맞추기 정답 3",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-04.html",
    title: "브랜드 맞추기 문제 4",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-04.html",
    title: "브랜드 맞추기 정답 4",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-05.html",
    title: "브랜드 맞추기 문제 5",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-05.html",
    title: "브랜드 맞추기 정답 5",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-06.html",
    title: "브랜드 맞추기 문제 6",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-06.html",
    title: "브랜드 맞추기 정답 6",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-07.html",
    title: "브랜드 맞추기 문제 7",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-07.html",
    title: "브랜드 맞추기 정답 7",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-question-08.html",
    title: "브랜드 맞추기 문제 8",
    type: "content"
  },
  {
    src: "./slides/04-01-quiz-brand/04-01-quiz-brand-answer-08.html",
    title: "브랜드 맞추기 정답 8",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-cover.html",
    title: "이모티콘으로 영화 제목 맞추기",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-description.html",
    title: "이모티콘으로 영화 제목 맞추기 설명",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-01.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 1",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-01.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 1",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-02.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 2",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-02.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 2",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-03.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 3",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-03.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 3",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-04.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 4",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-04.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 4",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-05.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 5",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-05.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 5",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-06.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 6",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-06.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 6",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-07.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 7",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-07.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 7",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-08.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 8",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-08.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 8",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-09.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 9",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-09.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 9",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-10.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 10",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-10.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 10",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-question-11.html",
    title: "이모티콘으로 영화 제목 맞추기 문제 11",
    type: "content"
  },
  {
    src: "./slides/04-02-quiz-emoji-movie/04-02-quiz-emoji-movie-answer-11.html",
    title: "이모티콘으로 영화 제목 맞추기 정답 11",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-section-activity.html",
    title: "활동 게임",
    type: "section"
  },
  {
    src: "./slides/05-activity/05-01-activity-color-board-flip-cover.html",
    title: "청홍판 뒤집기",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-01-activity-color-board-flip-description.html",
    title: "청홍판 뒤집기 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-02-activity-tongtong-goal-cover.html",
    title: "통통 골인!",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-02-activity-tongtong-goal-description.html",
    title: "통통 골인! 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-03-activity-bottle-cap-curling-cover.html",
    title: "병뚜껑 컬링",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-03-activity-bottle-cap-curling-description.html",
    title: "병뚜껑 컬링 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-04-activity-snack-cover.html",
    title: "과자 따먹기",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-04-activity-snack-description.html",
    title: "과자 따먹기 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-cover.html",
    title: "가사 맞추기",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-description.html",
    title: "가사 맞추기 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-01.html",
    title: "가사 맞추기 문제 1",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-01.html",
    title: "가사 맞추기 정답 1",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-02.html",
    title: "가사 맞추기 문제 2",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-02.html",
    title: "가사 맞추기 정답 2",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-03.html",
    title: "가사 맞추기 문제 3",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-03.html",
    title: "가사 맞추기 정답 3",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-04.html",
    title: "가사 맞추기 문제 4",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-04.html",
    title: "가사 맞추기 정답 4",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-05.html",
    title: "가사 맞추기 문제 5",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-05.html",
    title: "가사 맞추기 정답 5",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-06.html",
    title: "가사 맞추기 문제 6",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-06.html",
    title: "가사 맞추기 정답 6",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-07.html",
    title: "가사 맞추기 문제 7",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-07.html",
    title: "가사 맞추기 정답 7",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-08.html",
    title: "가사 맞추기 문제 8",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-08.html",
    title: "가사 맞추기 정답 8",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-09.html",
    title: "가사 맞추기 문제 9",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-09.html",
    title: "가사 맞추기 정답 9",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-10.html",
    title: "가사 맞추기 문제 10",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-10.html",
    title: "가사 맞추기 정답 10",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-11.html",
    title: "가사 맞추기 문제 11",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-11.html",
    title: "가사 맞추기 정답 11",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-question-12.html",
    title: "가사 맞추기 문제 12",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-05-activity-lyrics/05-05-activity-lyrics-answer-12.html",
    title: "가사 맞추기 정답 12",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-06-activity-long-jump-cover.html",
    title: "뒤로 멀리뛰기",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-06-activity-long-jump-description.html",
    title: "뒤로 멀리뛰기 설명",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-07-activity-jump-rope-cover.html",
    title: "줄넘기",
    type: "content"
  },
  {
    src: "./slides/05-activity/05-08-activity-tug-cover.html",
    title: "줄다리기",
    type: "content"
  },
  {
    src: "./slides/06-section-winner.html",
    title: "우승팀 선정",
    type: "section"
  },
  {
    src: "./slides/06-01-winner-ranking.html",
    title: "우승팀 발표",
    type: "content"
  },
  {
    src: "./slides/07-section-mvp.html",
    title: "개인별 MVP 선정",
    type: "section"
  },
  {
    src: "./slides/07-01-mvp-top-scorer.html",
    title: "개인 최다 득점 MVP",
    type: "content"
  },
  {
    src: "./slides/07-02-mvp-quiz-attempts.html",
    title: "퀴즈 최다 시도 MVP",
    type: "content"
  },
  {
    src: "./slides/07-03-mvp-activity-scorer.html",
    title: "활동 게임 최다 득점 MVP",
    type: "content"
  },
  {
    src: "./slides/04-end.html",
    title: "함께해 주셔서 감사합니다",
    type: "end"
  }
];

const root = document.documentElement;
const deck = document.querySelector(".deck");
const slidesContainer = document.getElementById("slides");
const counter = document.getElementById("counter");
const agendaToggle = document.getElementById("agendaToggle");
const agendaPanel = document.getElementById("agendaPanel");
const agendaClose = document.getElementById("agendaClose");
const agendaList = document.getElementById("agendaList");
const rankingToggle = document.getElementById("rankingToggle");
const rankingDialog = document.getElementById("rankingDialog");
const rankingDialogClose = document.getElementById("rankingDialogClose");
const rankingDialogBody = document.getElementById("rankingDialogBody");
const configuredApiBase = new URLSearchParams(window.location.search).get("apiBase");

let slides = [];
let index = 0;
let wheelLocked = false;
let agendaOpen = false;
let agendaLinks = [];
const boundFrameDocuments = new WeakSet();
const boundFrameWindows = new WeakSet();

function isEditableBrandAnswerSlide(src) {
  return /04-01-quiz-brand-answer-\d+\.html$/.test(src);
}

function slideFrameSrc(src) {
  if (!configuredApiBase) return src;
  const separator = src.includes("?") ? "&" : "?";
  return `${src}${separator}apiBase=${encodeURIComponent(configuredApiBase)}`;
}

function getApiBase() {
  if (configuredApiBase) return configuredApiBase.replace(/\/$/, "");
  if (["http:", "https:"].includes(window.location.protocol)) return window.location.origin;
  return "http://127.0.0.1:8000";
}

function setRankingStatus(message) {
  const status = document.createElement("p");
  status.className = "ranking-status";
  status.textContent = message;
  rankingDialogBody.replaceChildren(status);
}

function renderTeamRanking(teams) {
  if (!teams.length) {
    setRankingStatus("등록된 팀이 없습니다.");
    return;
  }

  const table = document.createElement("table");
  table.className = "ranking-table";
  table.innerHTML = "<thead><tr><th>순위</th><th>팀명</th><th>점수</th></tr></thead>";
  const body = document.createElement("tbody");

  teams.forEach((team) => {
    const row = document.createElement("tr");
    const rank = document.createElement("td");
    const name = document.createElement("td");
    const score = document.createElement("td");
    rank.textContent = `${team.rank}위`;
    name.textContent = team.team;
    score.textContent = `${Number(team.score).toLocaleString("ko-KR")}점`;
    row.append(rank, name, score);
    body.appendChild(row);
  });

  table.appendChild(body);
  rankingDialogBody.replaceChildren(table);
}

async function loadCurrentTeamRanking() {
  setRankingStatus("최신 팀 순위를 불러오는 중입니다.");
  try {
    const response = await fetch(`${getApiBase()}/api/presentation/state`, { cache: "no-store" });
    if (!response.ok) throw new Error("team_ranking_unavailable");
    const payload = await response.json();
    const teams = [...(payload.scores?.teams || [])].sort(
      (left, right) => left.rank - right.rank || left.team.localeCompare(right.team, "ko")
    );
    renderTeamRanking(teams);
  } catch (error) {
    setRankingStatus("팀 순위를 불러오지 못했습니다. recreation_service 연결을 확인하세요.");
  }
}

function renderSlides() {
  slidesContainer.replaceChildren();

  slideSources.forEach((slideSource, slideIndex) => {
    const slide = document.createElement("section");
    slide.className = "slide slide-shell";
    slide.dataset.title = slideSource.title;
    slide.dataset.type = slideSource.type;
    slide.setAttribute("aria-label", slideSource.title);

    const frame = document.createElement("iframe");
    frame.className = "slide-frame";
    const isEditableFrame = isEditableBrandAnswerSlide(slideSource.src);
    if (isEditableFrame) {
      frame.classList.add("slide-frame-editable");
    }
    frame.title = slideSource.title;
    frame.loading = slideIndex === 0 ? "eager" : "lazy";
    frame.setAttribute("scrolling", "no");
    frame.addEventListener("load", () => {
      if (!isEditableFrame) {
        bindFrameControls(frame);
      }
    });
    frame.src = slideFrameSrc(slideSource.src);

    slide.appendChild(frame);
    slidesContainer.appendChild(slide);
    if (!isEditableFrame) {
      bindFrameControls(frame);
    }
  });

  slides = Array.from(slidesContainer.querySelectorAll(".slide"));
}

function focusDeck() {
  deck.focus({ preventScroll: true });
}

function setSlide(nextIndex) {
  const clampedIndex = Math.max(0, Math.min(slides.length - 1, nextIndex));
  index = clampedIndex;
  root.style.setProperty("--index", index);
  root.style.setProperty("--progress", slides.length <= 1 ? 1 : index / (slides.length - 1));
  counter.textContent = `${index + 1} / ${slides.length}`;
  history.replaceState(null, "", `#${index + 1}`);
  focusDeck();
  updateActiveAgendaLink();
}

function setAgendaOpen(nextOpen) {
  agendaOpen = nextOpen;
  agendaPanel.classList.toggle("is-open", agendaOpen);
  agendaPanel.setAttribute("aria-hidden", String(!agendaOpen));
  agendaToggle.setAttribute("aria-expanded", String(agendaOpen));
  if (agendaOpen) updateActiveAgendaLink();
}

function updateActiveAgendaLink() {
  agendaLinks.forEach((link) => {
    const active = Number(link.dataset.slideIndex) === index;
    link.classList.toggle("is-active", active);
    link.setAttribute("aria-current", active ? "true" : "false");
  });
}

function getSlideTitle(slide) {
  return slide.dataset.title || "슬라이드";
}

function createAgendaButton(label, slideIndex, level) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `agenda-link agenda-link-${level}`;
  button.dataset.slideIndex = String(slideIndex);
  button.textContent = label;
  button.addEventListener("click", () => {
    setSlide(slideIndex);
    setAgendaOpen(false);
  });
  return button;
}

function isAgendaSubSlide(slide) {
  if (slide.dataset.type !== "content") return false;
  return !/(설명|문제 \d+|정답 \d+)/.test(getSlideTitle(slide));
}

function buildAgenda() {
  agendaList.replaceChildren();

  let currentGroup = null;

  slides.forEach((slide, slideIndex) => {
    const type = slide.dataset.type;
    const isCover = type === "cover";
    const isAgenda = type === "agenda";
    const isSection = type === "section";
    const isEnd = type === "end";

    if (isCover || isAgenda) return;

    if (isSection || isEnd || currentGroup === null) {
      currentGroup = document.createElement("div");
      currentGroup.className = "agenda-group";
      agendaList.appendChild(currentGroup);
      currentGroup.appendChild(createAgendaButton(getSlideTitle(slide), slideIndex, "main"));
      return;
    }

    if (!isAgendaSubSlide(slide)) return;

    const subTitle = getSlideTitle(slide);
    currentGroup.appendChild(createAgendaButton(subTitle, slideIndex, "sub"));
  });

  agendaLinks = Array.from(agendaList.querySelectorAll(".agenda-link"));
  updateActiveAgendaLink();
}

function handleWheel(event) {
  if (window.matchMedia("(max-width: 900px)").matches) return;
  if (rankingDialog.open) return;
  event.preventDefault();
  if (agendaOpen) {
    agendaList.scrollBy({
      top: event.deltaY,
      left: event.deltaX,
      behavior: "auto"
    });
    return;
  }
  if (wheelLocked || Math.abs(event.deltaY) < 24 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;

  wheelLocked = true;
  setSlide(index + (event.deltaY > 0 ? 1 : -1));
  window.setTimeout(() => {
    wheelLocked = false;
  }, 520);
}

function handleKeydown(event) {
  if (rankingDialog.open) {
    if (event.key === "Escape") rankingDialog.close();
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    document.documentElement.requestFullscreen?.();
    return;
  }
  if (event.ctrlKey && event.key.toLowerCase() === "m") {
    event.preventDefault();
    setAgendaOpen(!agendaOpen);
    return;
  }
  if (["ArrowDown", "ArrowRight", "PageDown", " "].includes(event.key)) {
    event.preventDefault();
    setSlide(index + 1);
  }
  if (["ArrowUp", "ArrowLeft", "PageUp"].includes(event.key)) {
    event.preventDefault();
    setSlide(index - 1);
  }
  if (event.key === "Home") setSlide(0);
  if (event.key === "End") setSlide(slides.length - 1);
  if (event.key === "Escape") setAgendaOpen(false);
}

function isKnownFrameWindow(source) {
  return Array.from(slidesContainer.querySelectorAll(".slide-frame")).some((frame) => frame.contentWindow === source);
}

function broadcastFullscreenState() {
  const isFullscreen = Boolean(document.fullscreenElement);
  slidesContainer.querySelectorAll(".slide-frame-editable").forEach((frame) => {
    frame.contentWindow?.postMessage({ type: "recreation-fullscreen-state", isFullscreen }, "*");
  });
}

function handleFrameNavigationMessage(event) {
  if (!event.data || event.data.type !== "recreation-slide-nav" || !isKnownFrameWindow(event.source)) {
    return;
  }

  const payload = event.data;

  if (payload.action === "fullscreen") {
    document.documentElement.requestFullscreen?.();
    return;
  }

  if (payload.action === "toggle-agenda") {
    setAgendaOpen(!agendaOpen);
    return;
  }

  if (payload.action === "close-agenda") {
    setAgendaOpen(false);
    return;
  }

  if (payload.action === "home") {
    setSlide(0);
    return;
  }

  if (payload.action === "end") {
    setSlide(slides.length - 1);
    return;
  }

  if (payload.action === "next") {
    setSlide(index + 1);
    return;
  }

  if (payload.action === "previous") {
    setSlide(index - 1);
  }
}

function bindFrameControls(frame) {
  try {
    const frameWindow = frame.contentWindow;
    const frameDocument = frame.contentDocument;

    if (frameWindow && !boundFrameWindows.has(frameWindow)) {
      frameWindow.addEventListener("wheel", handleWheel, { passive: false, capture: true });
      frameWindow.addEventListener("keydown", handleKeydown, true);
      boundFrameWindows.add(frameWindow);
    }

    if (frameDocument && !boundFrameDocuments.has(frameDocument)) {
      frameDocument.addEventListener("wheel", handleWheel, { passive: false, capture: true });
      frameDocument.addEventListener("keydown", handleKeydown, true);
      boundFrameDocuments.add(frameDocument);
    }
  } catch (error) {
    console.warn("슬라이드 제어 이벤트를 연결하지 못했습니다.", error);
  }
}

function bindControls() {
  rankingToggle.addEventListener("click", () => {
    setAgendaOpen(false);
    rankingDialog.showModal();
    loadCurrentTeamRanking();
  });

  rankingDialogClose.addEventListener("click", () => {
    rankingDialog.close();
  });

  rankingDialog.addEventListener("click", (event) => {
    if (event.target === rankingDialog) rankingDialog.close();
  });

  rankingDialog.addEventListener("close", focusDeck);

  agendaToggle.addEventListener("click", () => {
    setAgendaOpen(!agendaOpen);
  });

  agendaToggle.addEventListener("keydown", (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      setAgendaOpen(!agendaOpen);
    }
  });

  agendaPanel.addEventListener("click", (event) => {
    event.stopPropagation();
  });

  agendaClose.addEventListener("click", () => {
    setAgendaOpen(false);
  });

  document.addEventListener("click", (event) => {
    if (!agendaOpen || agendaPanel.contains(event.target) || agendaToggle.contains(event.target)) return;
    setAgendaOpen(false);
  });

  window.addEventListener("wheel", handleWheel, { passive: false });
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("message", handleFrameNavigationMessage);
  document.addEventListener("fullscreenchange", broadcastFullscreenState);
}

function init() {
  renderSlides();
  bindControls();
  buildAgenda();

  const fromHash = Number.parseInt(location.hash.replace("#", ""), 10);
  setSlide(Number.isFinite(fromHash) ? fromHash - 1 : 0);
}

init();
