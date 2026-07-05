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
    src: "./slides/03-section-access.html",
    title: "시스템 접속 안내",
    type: "section"
  },
  {
    src: "./slides/04-section-quiz.html",
    title: "퀴즈 게임",
    type: "section"
  },
  {
    src: "./slides/05-section-activity.html",
    title: "활동 게임",
    type: "section"
  },
  {
    src: "./slides/06-section-winner.html",
    title: "우승팀 선정",
    type: "section"
  },
  {
    src: "./slides/07-section-mvp.html",
    title: "개인별 MVP 선정",
    type: "section"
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

let slides = [];
let index = 0;
let wheelLocked = false;
let agendaOpen = false;
let agendaLinks = [];
const boundFrameDocuments = new WeakSet();
const boundFrameWindows = new WeakSet();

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
    frame.title = slideSource.title;
    frame.loading = slideIndex === 0 ? "eager" : "lazy";
    frame.setAttribute("scrolling", "no");
    frame.addEventListener("load", () => {
      bindFrameControls(frame);
    });
    frame.src = slideSource.src;

    slide.appendChild(frame);
    slidesContainer.appendChild(slide);
    bindFrameControls(frame);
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

function buildAgenda() {
  agendaList.replaceChildren();

  let currentGroup = null;
  const seenSubTitles = new Set();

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

    const subTitle = getSlideTitle(slide);
    if (seenSubTitles.has(subTitle)) return;
    seenSubTitles.add(subTitle);
    currentGroup.appendChild(createAgendaButton(subTitle, slideIndex, "sub"));
  });

  agendaLinks = Array.from(agendaList.querySelectorAll(".agenda-link"));
  updateActiveAgendaLink();
}

function handleWheel(event) {
  if (window.matchMedia("(max-width: 900px)").matches) return;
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
}

function init() {
  renderSlides();
  bindControls();
  buildAgenda();

  const fromHash = Number.parseInt(location.hash.replace("#", ""), 10);
  setSlide(Number.isFinite(fromHash) ? fromHash - 1 : 0);
}

init();
