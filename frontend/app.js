/**
 * LanDrop frontend
 * I keep this as plain JS with no bundler so anyone cloning the repo can
 * open the files and understand the whole UI in one sitting.
 */

(function () {
  "use strict";

  const API_FILES = "/api/files";
  const SKELETON_COUNT = 6;
  const PRESS_DURATION_MS = 130;
  const STAGGER_MS = 55;

  const VIDEO_EXTENSIONS = new Set([".mp4", ".webm", ".ogg", ".ogv"]);
  const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".opus"]);
  const ARCHIVE_EXTENSIONS = new Set([".zip", ".rar", ".7z", ".tar", ".gz"]);
  const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg"]);
  const DOC_EXTENSIONS = new Set([".pdf", ".txt", ".doc", ".docx", ".md", ".rtf"]);

  const fileSectionsEl = document.getElementById("file-sections");
  const mediaSectionEl = document.getElementById("media-section");
  const otherSectionEl = document.getElementById("other-section");
  const mediaListEl = document.getElementById("media-list");
  const otherListEl = document.getElementById("other-list");
  const skeletonListEl = document.getElementById("skeleton-list");
  const emptyStateEl = document.getElementById("empty-state");
  const statusBarEl = document.getElementById("status-bar");
  const refreshBtn = document.getElementById("refresh-btn");
  const playerModal = document.getElementById("player-modal");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const closeBtn = document.getElementById("close-btn");
  const playerTitleEl = document.getElementById("player-title");
  const videoPlayer = document.getElementById("media-player");
  const audioPlayer = document.getElementById("audio-player");

  // ---------------------------------------------------------------------------
  // Visibility — the empty state and file grids must never share the screen
  // ---------------------------------------------------------------------------

  function setVisible(el, visible) {
    el.hidden = !visible;
    el.classList.toggle("is-hidden", !visible);
  }

  function showEmptyState() {
    setVisible(emptyStateEl, true);
    setVisible(fileSectionsEl, false);
    setVisible(skeletonListEl, false);
  }

  function showFileSections() {
    setVisible(emptyStateEl, false);
    setVisible(fileSectionsEl, true);
    setVisible(skeletonListEl, false);
  }

  function showSkeletonState() {
    setVisible(emptyStateEl, false);
    setVisible(fileSectionsEl, false);
    setVisible(skeletonListEl, true);
  }

  function setSectionVisible(sectionEl, listEl, visible) {
    setVisible(sectionEl, visible);
    if (!visible) {
      listEl.innerHTML = "";
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function formatSize(bytes) {
    if (bytes === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    const value = bytes / Math.pow(1024, i);
    return `${value.toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
  }

  function fileUrl(path) {
    return `${API_FILES}/${encodeURIComponent(path).replace(/%2F/g, "/")}`;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatus(message, modifier) {
    statusBarEl.textContent = message;
    statusBarEl.className = "status-bar" + (modifier ? ` status-bar--${modifier}` : "");
  }

  // I trust the backend's streamable flag — .mkv and friends land in "Other Files" automatically.
  function splitFiles(files) {
    const mediaFiles = [];
    const otherFiles = [];

    files.forEach(function (file) {
      if (file.streamable) {
        mediaFiles.push(file);
      } else {
        otherFiles.push(file);
      }
    });

    return { mediaFiles: mediaFiles, otherFiles: otherFiles };
  }

  function iconNameFor(ext, streamable) {
    if (VIDEO_EXTENSIONS.has(ext)) return "video";
    if (AUDIO_EXTENSIONS.has(ext)) return "music";
    if (ARCHIVE_EXTENSIONS.has(ext)) return "archive";
    if (IMAGE_EXTENSIONS.has(ext)) return "image";
    if (DOC_EXTENSIONS.has(ext)) return "file-text";
    if (streamable) return "play-circle";
    return "file";
  }

  function iconClassFor(ext, streamable) {
    if (VIDEO_EXTENSIONS.has(ext)) return "bento-card__icon--video";
    if (AUDIO_EXTENSIONS.has(ext)) return "bento-card__icon--audio";
    if (ARCHIVE_EXTENSIONS.has(ext)) return "bento-card__icon--archive";
    if (IMAGE_EXTENSIONS.has(ext)) return "bento-card__icon--image";
    if (DOC_EXTENSIONS.has(ext)) return "bento-card__icon--doc";
    return "bento-card__icon--default";
  }

  function refreshIcons() {
    if (window.lucide && typeof lucide.createIcons === "function") {
      lucide.createIcons();
    }
  }

  function staggerDelay(index) {
    return `${Math.min(index, 12) * STAGGER_MS}ms`;
  }

  // ---------------------------------------------------------------------------
  // Skeleton loading
  // ---------------------------------------------------------------------------

  function showSkeleton() {
    showSkeletonState();
    skeletonListEl.innerHTML = "";

    for (let i = 0; i < SKELETON_COUNT; i++) {
      const li = document.createElement("li");
      li.className = "skeleton-card";
      li.setAttribute("aria-hidden", "true");
      li.style.setProperty("--stagger-delay", staggerDelay(i));
      li.innerHTML =
        `<div class="skeleton-card__row">` +
          `<div class="skeleton-block skeleton-block--icon"></div>` +
          `<div class="skeleton-block skeleton-block--badge"></div>` +
        `</div>` +
        `<div class="skeleton-block skeleton-block--title"></div>` +
        `<div class="skeleton-block skeleton-block--meta"></div>`;
      skeletonListEl.appendChild(li);
    }
  }

  // ---------------------------------------------------------------------------
  // TV focus ring — some remotes never trigger :hover, so I track focus manually
  // ---------------------------------------------------------------------------

  function bindCardFocus(card) {
    card.addEventListener("focus", function () {
      document.querySelectorAll(".bento-card.focused").forEach(function (el) {
        el.classList.remove("focused");
      });
      card.classList.add("focused");
    });

    card.addEventListener("blur", function () {
      card.classList.remove("focused");
    });
  }

  function runWithPressFeedback(card, action) {
    card.classList.add("bento-card--pressing");
    window.setTimeout(function () {
      card.classList.remove("bento-card--pressing");
      action();
    }, PRESS_DURATION_MS);
  }

  // ---------------------------------------------------------------------------
  // Modal player — class toggles drive the CSS transitions instead of snapping
  // ---------------------------------------------------------------------------

  function closePlayer() {
    if (playerModal.hidden || !playerModal.classList.contains("modal--open")) {
      return;
    }

    playerModal.classList.remove("modal--open");

    let finished = false;

    function finishClose() {
      if (finished) return;
      finished = true;

      playerModal.hidden = true;
      document.body.style.overflow = "";

      videoPlayer.pause();
      audioPlayer.pause();
      videoPlayer.removeAttribute("src");
      audioPlayer.removeAttribute("src");
      videoPlayer.hidden = false;
      audioPlayer.hidden = true;
      videoPlayer.load();
      audioPlayer.load();
    }

    playerModal.addEventListener(
      "transitionend",
      function onTransitionEnd(e) {
        if (e.target === playerModal.querySelector(".modal__panel")) {
          finishClose();
        }
      },
      { once: true }
    );

    // Fallback in case transitionend doesn't fire (older TV browsers can be flaky here).
    window.setTimeout(finishClose, 450);
  }

  function openPlayer(file) {
    const url = fileUrl(file.path);
    const ext = file.extension || "";
    const isAudio = AUDIO_EXTENSIONS.has(ext);

    playerTitleEl.textContent = file.name;

    if (isAudio) {
      videoPlayer.hidden = true;
      audioPlayer.hidden = false;
      audioPlayer.src = url;
      audioPlayer.load();
      audioPlayer.play().catch(function(){
        // Autoplay policies vary by browser — the controls are always there as a fallback.
      });
    } else {
      audioPlayer.hidden = true;
      videoPlayer.hidden = false;
      videoPlayer.src = url;
      videoPlayer.load();
      videoPlayer.play().catch(function(){});
    }

    playerModal.hidden = false;
    document.body.style.overflow = "hidden";

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        playerModal.classList.add("modal--open");
      });
    });

    closeBtn.focus();
  }

  function downloadFile(file) {
    const link = document.createElement("a");
    link.href = fileUrl(file.path);
    link.download = file.name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // ---------------------------------------------------------------------------
  // Bento cards
  // ---------------------------------------------------------------------------

  function createFileCard(file, index) {
    const li = document.createElement("li");
    const ext = file.extension || "";
    const streamable = file.streamable;
    const icon = iconNameFor(ext, streamable);

    li.className = "bento-card" + (streamable ? " bento-card--media" : "");
    li.setAttribute("role", "listitem");
    li.tabIndex = 0;
    li.style.setProperty("--stagger-delay", staggerDelay(index));

    li.innerHTML =
      `<div class="bento-card__top">` +
      `<span class="bento-card__icon ${iconClassFor(ext, streamable)}" aria-hidden="true">` +
      `<i data-lucide="${icon}"></i>` +
      `</span>` +

      `<div class="bento-card__actions">` +
      `<span class="bento-card__badge bento-card__badge--${streamable ? "stream" : "download"}">` +
      (streamable ? "Stream" : "Download") +
      `</span>` +

      `<button
        class="bento-card__copy-btn"
        aria-label="Copy file link"
        title="Copy link">` + 
        `<i data-lucide="copy"></i>` +
      `</button>` +
      `</div>` +
      `</div>` +

      `<div class="bento-card__body">` +
      `<p class="bento-card__name">${escapeHtml(file.name)}</p>` +
      `<p class="bento-card__meta">${formatSize(file.size)} · ${ext || "file"}</p>` +
      `</div>`;

    const copyBtn = li.querySelector(".bento-card__copy-btn");

    copyBtn.addEventListener("click", async function (e) {
      e.stopPropagation();

      try {
        await navigator.clipboard.writeText(fileUrl(file.path));

        copyBtn.innerHTML = `<i data-lucide="check"></i>`;
        refreshIcons();

        setTimeout(function () {
          copyBtn.innerHTML = `<i data-lucide="copy"></i>`;
          copyBtn.disabled = false;
          refreshIcons();
        }, 2000);
      } catch (err) {
        console.error("Failed to copy link", err);
      }
    });

    function activate() {
      runWithPressFeedback(li, function () {
        if (streamable) {
          openPlayer(file);
        } else {
          downloadFile(file);
        }
      });
    }

    li.addEventListener("click", activate);
    li.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });

    bindCardFocus(li);
    return li;
  }

  function renderSection(sectionEl, listEl, files, staggerOffset) {
    if (files.length === 0) {
      setSectionVisible(sectionEl, listEl, false);
      return staggerOffset;
    }

    setSectionVisible(sectionEl, listEl, true);
    listEl.setAttribute("aria-busy", "false");
    listEl.innerHTML = "";

    files.forEach(function (file, i) {
      listEl.appendChild(createFileCard(file, staggerOffset + i));
    });

    return staggerOffset + files.length;
  }

  function renderFileList(files) {
    mediaListEl.setAttribute("aria-busy", "false");
    otherListEl.setAttribute("aria-busy", "false");

    if (files.length === 0) {
      setSectionVisible(mediaSectionEl, mediaListEl, false);
      setSectionVisible(otherSectionEl, otherListEl, false);
      showEmptyState();
      setStatus("Your shared folder is empty.");
      refreshIcons();
      return;
    }

    showFileSections();

    const split = splitFiles(files);
    let staggerIndex = 0;

    staggerIndex = renderSection(mediaSectionEl, mediaListEl, split.mediaFiles, staggerIndex);
    renderSection(otherSectionEl, otherListEl, split.otherFiles, staggerIndex);

    setStatus(`${files.length} file${files.length === 1 ? "" : "s"} ready to share`);
    refreshIcons();

    const firstCard = fileSectionsEl.querySelector(".bento-card");
    // I only steal focus on first paint — SSE refreshes shouldn't yank the D-pad highlight.
    if (firstCard && !fileSectionsEl.contains(document.activeElement)) {
      firstCard.focus();
    }
  }

  // ---------------------------------------------------------------------------
  // Data — same fetch contract the FastAPI backend exposes at /api/files
  // ---------------------------------------------------------------------------

  async function loadFiles() {
    setStatus("Loading files…", "loading");
    showSkeleton();

    try {
      const response = await fetch(API_FILES);

      if (!response.ok) {
        throw new Error(`Server responded with ${response.status}`);
      }

      const data = await response.json();
      renderFileList(data.files || []);
    } catch (err) {
      console.error("LanDrop: could not load files", err);
      setSectionVisible(mediaSectionEl, mediaListEl, false);
      setSectionVisible(otherSectionEl, otherListEl, false);
      setVisible(skeletonListEl, false);
      setVisible(fileSectionsEl, false);
      setVisible(emptyStateEl, false);
      setStatus("Could not reach the server. Is LanDrop running?", "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  refreshBtn.addEventListener("click", loadFiles);
  closeBtn.addEventListener("click", closePlayer);
  modalBackdrop.addEventListener("click", closePlayer);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !playerModal.hidden) {
      closePlayer();
    }
  });

  // I'm using Server-Sent Events here because WebSockets felt like overkill for simple one-way file updates.
  const eventSource = new EventSource("/stream");

  eventSource.onmessage = function () {
    console.log("LanDrop: shared folder changed — refreshing file list");
    loadFiles();
  };

  eventSource.onerror = function (err) {
    console.error("LanDrop: EventSource error", err);
  };

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  refreshIcons();
  loadFiles();
})();
