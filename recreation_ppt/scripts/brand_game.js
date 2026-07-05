(function () {
  var STORAGE_PREFIX = "recreation.brandCrop.";
  var CROP_RE = /^brand-crop-\d+$/;
  var HANDLE_NAMES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  var MIN_CROP_SIZE = 0.04;
  var wheelLocked = false;

  function readPercent(value) {
    var trimmed = value.trim();
    if (!trimmed.endsWith("%")) {
      return null;
    }
    var number = Number(trimmed.slice(0, -1));
    return Number.isFinite(number) ? number / 100 : null;
  }

  function readRatio(value) {
    var trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    var parts = trimmed.split("/").map(function (part) {
      return Number(part.trim());
    });

    if (parts.length === 1 && Number.isFinite(parts[0]) && parts[0] > 0) {
      return parts[0];
    }

    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] > 0 && parts[1] > 0) {
      return parts[0] / parts[1];
    }

    return null;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function formatPercent(value) {
    return String(Math.round(value * 10000) / 100) + "%";
  }

  function getCropId(element) {
    for (var index = 0; index < element.classList.length; index += 1) {
      var className = element.classList.item(index);
      if (CROP_RE.test(className)) {
        return className;
      }
    }

    return null;
  }

  function getCropFromElement(element) {
    var style = getComputedStyle(element);
    var left = readPercent(style.getPropertyValue("--crop-left"));
    var top = readPercent(style.getPropertyValue("--crop-top"));
    var width = readPercent(style.getPropertyValue("--crop-width"));
    var height = readPercent(style.getPropertyValue("--crop-height"));

    if (left === null || top === null || width === null || height === null) {
      return null;
    }

    return { left: left, top: top, width: width, height: height };
  }

  function applyCropToElement(element, crop) {
    element.style.setProperty("--crop-left", formatPercent(crop.left));
    element.style.setProperty("--crop-top", formatPercent(crop.top));
    element.style.setProperty("--crop-width", formatPercent(crop.width));
    element.style.setProperty("--crop-height", formatPercent(crop.height));
  }

  function clearCropFromElement(element) {
    element.style.removeProperty("--crop-left");
    element.style.removeProperty("--crop-top");
    element.style.removeProperty("--crop-width");
    element.style.removeProperty("--crop-height");
  }

  function getStorageKey(cropId) {
    return STORAGE_PREFIX + cropId;
  }

  function readStoredCrop(cropId) {
    try {
      var rawValue = window.localStorage.getItem(getStorageKey(cropId));
      if (!rawValue) {
        return null;
      }

      var crop = JSON.parse(rawValue);
      if (
        typeof crop.left !== "number" ||
        typeof crop.top !== "number" ||
        typeof crop.width !== "number" ||
        typeof crop.height !== "number"
      ) {
        return null;
      }

      return {
        left: clamp(crop.left, 0, 1),
        top: clamp(crop.top, 0, 1),
        width: clamp(crop.width, MIN_CROP_SIZE, 1),
        height: clamp(crop.height, MIN_CROP_SIZE, 1)
      };
    } catch (error) {
      return null;
    }
  }

  function storeCrop(cropId, crop) {
    try {
      window.localStorage.setItem(getStorageKey(cropId), JSON.stringify(crop));
      return true;
    } catch (error) {
      return false;
    }
  }

  function removeStoredCrop(cropId) {
    try {
      window.localStorage.removeItem(getStorageKey(cropId));
      return true;
    } catch (error) {
      return false;
    }
  }

  function getCropElements(cropId) {
    return Array.prototype.filter.call(
      document.querySelectorAll(".brand-question-window, .brand-answer-stage"),
      function (element) {
        return !cropId || getCropId(element) === cropId;
      }
    );
  }

  function applyStoredCrops() {
    getCropElements().forEach(function (element) {
      var cropId = getCropId(element);
      var crop = cropId ? readStoredCrop(cropId) : null;

      if (crop) {
        applyCropToElement(element, crop);
      }
    });
  }

  function applyCropToMatchingElements(cropId, crop) {
    getCropElements(cropId).forEach(function (element) {
      applyCropToElement(element, crop);
    });
  }

  function clearCropFromMatchingElements(cropId) {
    getCropElements(cropId).forEach(clearCropFromElement);
  }

  function syncQuestionCrop(windowElement) {
    var logo = windowElement.querySelector(".brand-question-logo");
    if (!logo) {
      return;
    }

    var style = getComputedStyle(windowElement);
    var cropLeft = readPercent(style.getPropertyValue("--crop-left"));
    var cropTop = readPercent(style.getPropertyValue("--crop-top"));
    var cropWidth = readPercent(style.getPropertyValue("--crop-width"));
    var cropHeight = readPercent(style.getPropertyValue("--crop-height"));
    var logoRatio = readRatio(style.getPropertyValue("--logo-ratio"));

    if (
      cropLeft === null ||
      cropTop === null ||
      cropWidth === null ||
      cropHeight === null ||
      !logoRatio ||
      cropWidth <= 0 ||
      cropHeight <= 0
    ) {
      return;
    }

    windowElement.style.aspectRatio = String((logoRatio * cropWidth) / cropHeight);
    logo.style.width = String(100 / cropWidth) + "%";
    logo.style.left = String((-cropLeft / cropWidth) * 100) + "%";
    logo.style.top = String((-cropTop / cropHeight) * 100) + "%";
  }

  function syncAllQuestionCrops() {
    document.querySelectorAll(".brand-question-window").forEach(syncQuestionCrop);
  }

  function setToolbarEditing(toolbar, isEditing) {
    toolbar.querySelector(".brand-edit-toggle").textContent = isEditing ? "Done" : "Edit";
    toolbar.querySelector(".brand-edit-copy").hidden = !isEditing;
    toolbar.querySelector(".brand-edit-reset").hidden = !isEditing;
  }

  function setStatus(toolbar, message) {
    toolbar.querySelector(".brand-edit-status").textContent = message;
  }

  function makeToolbar() {
    var toolbar = document.createElement("div");
    toolbar.className = "brand-edit-toolbar";
    toolbar.innerHTML = [
      '<button class="brand-edit-toggle" type="button">Edit</button>',
      '<button class="brand-edit-copy" type="button" hidden>Copy CSS</button>',
      '<button class="brand-edit-reset" type="button" hidden>Reset</button>',
      '<output class="brand-edit-status" aria-live="polite"></output>'
    ].join("");
    return toolbar;
  }

  function ensureHandles(mark) {
    HANDLE_NAMES.forEach(function (handleName) {
      if (mark.querySelector('[data-handle="' + handleName + '"]')) {
        return;
      }

      var handle = document.createElement("span");
      handle.className = "brand-edit-handle";
      handle.dataset.handle = handleName;
      mark.appendChild(handle);
    });
  }

  function getAdjustedCrop(startCrop, action, dx, dy) {
    var crop = {
      left: startCrop.left,
      top: startCrop.top,
      width: startCrop.width,
      height: startCrop.height
    };

    if (action === "move") {
      crop.left = clamp(startCrop.left + dx, 0, 1 - startCrop.width);
      crop.top = clamp(startCrop.top + dy, 0, 1 - startCrop.height);
      return crop;
    }

    if (action.indexOf("w") !== -1) {
      crop.left = clamp(startCrop.left + dx, 0, startCrop.left + startCrop.width - MIN_CROP_SIZE);
      crop.width = startCrop.left + startCrop.width - crop.left;
    }

    if (action.indexOf("e") !== -1) {
      crop.width = clamp(startCrop.width + dx, MIN_CROP_SIZE, 1 - startCrop.left);
    }

    if (action.indexOf("n") !== -1) {
      crop.top = clamp(startCrop.top + dy, 0, startCrop.top + startCrop.height - MIN_CROP_SIZE);
      crop.height = startCrop.top + startCrop.height - crop.top;
    }

    if (action.indexOf("s") !== -1) {
      crop.height = clamp(startCrop.height + dy, MIN_CROP_SIZE, 1 - startCrop.top);
    }

    return crop;
  }

  function buildCssSnippet(cropId, crop) {
    return [
      "." + cropId + " {",
      "  --crop-left: " + formatPercent(crop.left) + ";",
      "  --crop-top: " + formatPercent(crop.top) + ";",
      "  --crop-width: " + formatPercent(crop.width) + ";",
      "  --crop-height: " + formatPercent(crop.height) + ";",
      "}"
    ].join("\n");
  }

  function copyText(text) {
    function copyWithTextarea() {
      return new Promise(function (resolve, reject) {
        var textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();

        try {
          if (document.execCommand("copy")) {
            resolve();
          } else {
            reject(new Error("copy command failed"));
          }
        } catch (error) {
          reject(error);
        } finally {
          textarea.remove();
        }
      });
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(copyWithTextarea);
    }

    return copyWithTextarea();
  }

  function initAnswerEditor(stage) {
    var cropId = getCropId(stage);
    var mark = stage.querySelector(".brand-answer-mark");
    var container = stage.closest(".brand-logo-stage");

    if (!cropId || !mark || !container) {
      return;
    }

    ensureHandles(mark);

    var toolbar = makeToolbar();
    container.appendChild(toolbar);

    toolbar.querySelector(".brand-edit-toggle").addEventListener("click", function () {
      var isEditing = !stage.classList.contains("is-editing");
      stage.classList.toggle("is-editing", isEditing);
      setToolbarEditing(toolbar, isEditing);
      setStatus(toolbar, isEditing ? "Editing" : "Saved");
    });

    toolbar.querySelector(".brand-edit-copy").addEventListener("click", function () {
      var crop = getCropFromElement(stage);
      if (!crop) {
        setStatus(toolbar, "Error");
        return;
      }

      copyText(buildCssSnippet(cropId, crop)).then(
        function () {
          setStatus(toolbar, "Copied");
        },
        function () {
          setStatus(toolbar, "Copy failed");
        }
      );
    });

    toolbar.querySelector(".brand-edit-reset").addEventListener("click", function () {
      removeStoredCrop(cropId);
      clearCropFromMatchingElements(cropId);
      syncAllQuestionCrops();
      setStatus(toolbar, "Reset");
    });

    mark.addEventListener("pointerdown", function (event) {
      if (!stage.classList.contains("is-editing")) {
        return;
      }

      event.preventDefault();

      var stageRect = stage.getBoundingClientRect();
      var startCrop = getCropFromElement(stage);
      if (!startCrop || !stageRect.width || !stageRect.height) {
        return;
      }

      var action = event.target.dataset.handle || "move";
      var startX = event.clientX;
      var startY = event.clientY;
      mark.setPointerCapture(event.pointerId);

      function handlePointerMove(moveEvent) {
        var dx = (moveEvent.clientX - startX) / stageRect.width;
        var dy = (moveEvent.clientY - startY) / stageRect.height;
        var nextCrop = getAdjustedCrop(startCrop, action, dx, dy);

        applyCropToMatchingElements(cropId, nextCrop);
        storeCrop(cropId, nextCrop);
        syncAllQuestionCrops();
        setStatus(toolbar, "Saved");
      }

      function handlePointerUp(upEvent) {
        mark.releasePointerCapture(upEvent.pointerId);
        mark.removeEventListener("pointermove", handlePointerMove);
        mark.removeEventListener("pointerup", handlePointerUp);
        mark.removeEventListener("pointercancel", handlePointerUp);
      }

      mark.addEventListener("pointermove", handlePointerMove);
      mark.addEventListener("pointerup", handlePointerUp);
      mark.addEventListener("pointercancel", handlePointerUp);
    });
  }

  function initAnswerEditors() {
    document.querySelectorAll(".brand-answer-stage").forEach(initAnswerEditor);
  }

  function refreshCrops() {
    applyStoredCrops();
    syncAllQuestionCrops();
  }

  function postNavigation(action) {
    if (window.parent === window) {
      return;
    }

    window.parent.postMessage({ type: "recreation-slide-nav", action: action }, "*");
  }

  function getNavigationAction(event) {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "f") {
      return "fullscreen";
    }

    if (event.ctrlKey && event.key.toLowerCase() === "m") {
      return "toggle-agenda";
    }

    if (["ArrowDown", "ArrowRight", "PageDown", " "].includes(event.key)) {
      return "next";
    }

    if (["ArrowUp", "ArrowLeft", "PageUp"].includes(event.key)) {
      return "previous";
    }

    if (event.key === "Home") {
      return "home";
    }

    if (event.key === "End") {
      return "end";
    }

    if (event.key === "Escape") {
      return "close-agenda";
    }

    return null;
  }

  function shouldKeepKeyForControl(event) {
    var target = event.target;
    if (!target) {
      return false;
    }

    var tagName = target.tagName ? target.tagName.toLowerCase() : "";
    if (tagName === "input" || tagName === "textarea" || tagName === "select" || target.isContentEditable) {
      return true;
    }

    return tagName === "button" && ["Enter", " "].includes(event.key);
  }

  function bindParentNavigationBridge() {
    if (window.parent === window) {
      return;
    }

    window.addEventListener(
      "wheel",
      function (event) {
        if (window.matchMedia("(max-width: 900px)").matches) {
          return;
        }

        event.preventDefault();

        if (wheelLocked || Math.abs(event.deltaY) < 24 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) {
          return;
        }

        wheelLocked = true;
        postNavigation(event.deltaY > 0 ? "next" : "previous");
        window.setTimeout(function () {
          wheelLocked = false;
        }, 520);
      },
      { passive: false, capture: true }
    );

    window.addEventListener(
      "keydown",
      function (event) {
        if (shouldKeepKeyForControl(event)) {
          return;
        }

        var action = getNavigationAction(event);
        if (!action) {
          return;
        }

        event.preventDefault();
        postNavigation(action);
      },
      true
    );
  }

  function setPresentationFullscreen(isFullscreen) {
    document.documentElement.classList.toggle("is-presentation-fullscreen", isFullscreen);
    if (isFullscreen) {
      document.querySelectorAll(".brand-answer-stage.is-editing").forEach(function (stage) {
        stage.classList.remove("is-editing");
      });
      document.querySelectorAll(".brand-edit-toolbar").forEach(function (toolbar) {
        setToolbarEditing(toolbar, false);
        setStatus(toolbar, "");
      });
    }
  }

  function bindFullscreenStateBridge() {
    window.addEventListener("message", function (event) {
      if (!event.data || event.data.type !== "recreation-fullscreen-state") {
        return;
      }

      setPresentationFullscreen(Boolean(event.data.isFullscreen));
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      refreshCrops();
      initAnswerEditors();
      bindParentNavigationBridge();
      bindFullscreenStateBridge();
    });
  } else {
    refreshCrops();
    initAnswerEditors();
    bindParentNavigationBridge();
    bindFullscreenStateBridge();
  }

  window.addEventListener("storage", function (event) {
    if (event.key && event.key.indexOf(STORAGE_PREFIX) === 0) {
      refreshCrops();
    }
  });
})();
