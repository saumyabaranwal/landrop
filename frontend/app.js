/**
 * LanDrop — Frontend application logic
 *
 * Fetches the file list from the API, renders a TV-friendly UI,
 * streams supported media via HTML5, and triggers downloads for everything else.
 */

(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  const API_FILES = "/api/files";

  /** Map file extensions to display icons. */
  const EXT_ICONS = {
    ".mp4": "🎬", ".webm": "🎬", ".ogg": "🎬", ".ogv": "🎬",
    ".mp3": "🎵", ".wav": "🎵", ".flac": "🎵", ".m4a": "🎵", ".aac": "🎵", ".opus": "🎵",
    ".zip": "📦", ".rar": "📦", ".7z": "📦",
    ".pdf": "📄", ".txt": "📄", ".doc": "📄", ".docx": "📄",
    ".jpg": "🖼️", ".jpeg": "🖼️", ".png": "🖼️", ".gif": "🖼️", ".webp": "🖼️",
  };

  const VIDEO_EXTENSIONS = new Set([".mp4", ".webm", ".ogg", ".ogv"]);
  const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".opus"]);

  // ---------------------------------------------------------------------------
  // DOM references
  // ---------------------------------------------------------------------------

  const listView = document.getElementById("list-view");
  const playerView = document.getElementById("player-view");
  const fileListEl = document.getElementById("file-list");
  const emptyStateEl = document.getElementById("empty-state");
  const statusBarEl = document.getElementById("status-bar");
  const refreshBtn = document.getElementById("refresh-btn");
  const backBtn = document.getElementById("back-btn");
  const playerTitleEl = document.getElementById("player-title");
  const mediaPlayer = document.getElementById("media-player");

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  /**
   * Format byte count into a human-readable string.
   * @param {number} bytes
   * @returns {string}
   */
  function formatSize(bytes) {
    if (bytes === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    const value = bytes / Math.pow(1024, i);
    return `${value.toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
  }

  /**
   * Build the URL used to fetch or download a file.
   * @param {string} path - Relative path within shared_folder
   * @returns {string}
   */
  function fileUrl(path) {
    return `${API_FILES}/${encodeURIComponent(path).replace(/%2F/g, "/")}`;
  }

  /**
   * Pick an emoji icon for a file based on its extension.
   * @param {string} ext
   * @param {boolean} streamable
   * @returns {string}
   */
  function iconFor(ext, streamable) {
    if (EXT_ICONS[ext]) return EXT_ICONS[ext];
    if (streamable) return VIDEO_EXTENSIONS.has(ext) ? "🎬" : "🎵";
    return "📁";
  }

  /**
   * CSS modifier class for the icon background colour.
   * @param {string} ext
   * @param {boolean} streamable
   * @returns {string}
   */
  function iconClass(ext, streamable) {
    if (!streamable) return "file-item__icon--download";
    if (VIDEO_EXTENSIONS.has(ext)) return "file-item__icon--video";
    if (AUDIO_EXTENSIONS.has(ext)) return "file-item__icon--audio";
    return "file-item__icon--video";
  }

  /**
   * Update the status bar message and optional modifier class.
   * @param {string} message
   * @param {string} [modifier]
   */
  function setStatus(message, modifier) {
    statusBarEl.textContent = message;
    statusBarEl.className = "status-bar" + (modifier ? ` status-bar--${modifier}` : "");
  }

  // ---------------------------------------------------------------------------
  // View management
  // ---------------------------------------------------------------------------

  function showListView() {
    listView.classList.add("view--active");
    listView.hidden = false;
    playerView.classList.remove("view--active");
    playerView.hidden = true;

    // Stop playback when returning to the list
    mediaPlayer.pause();
    mediaPlayer.removeAttribute("src");
    mediaPlayer.load();
  }

  /**
   * Open the HTML5 media player for a streamable file.
   * @param {{ name: string, path: string, extension: string }} file
   */
  function showPlayerView(file) {
    listView.classList.remove("view--active");
    listView.hidden = true;
    playerView.classList.add("view--active");
    playerView.hidden = false;

    playerTitleEl.textContent = file.name;

    const url = fileUrl(file.path);
    mediaPlayer.src = url;

    // Audio-only files don't need a large video frame
    if (AUDIO_EXTENSIONS.has(file.extension)) {
      mediaPlayer.style.maxHeight = "120px";
    } else {
      mediaPlayer.style.maxHeight = "";
    }

    mediaPlayer.load();
    mediaPlayer.play().catch(function () {
      // Autoplay may be blocked; user can press play manually
    });

    backBtn.focus();
  }

  /**
   * Trigger a browser download for non-streamable files.
   * @param {{ name: string, path: string }} file
   */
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
  // Rendering
  // ---------------------------------------------------------------------------

  /**
   * Create a single file list item element.
   * @param {object} file - File descriptor from the API
   * @returns {HTMLLIElement}
   */
  function createFileItem(file) {
    const li = document.createElement("li");
    li.className = "file-item";
    li.setAttribute("role", "listitem");
    li.tabIndex = 0;

    const ext = file.extension || "";
    const streamable = file.streamable;

    li.innerHTML =
      `<span class="file-item__icon ${iconClass(ext, streamable)}" aria-hidden="true">${iconFor(ext, streamable)}</span>` +
      `<div class="file-item__info">` +
        `<p class="file-item__name">${escapeHtml(file.name)}</p>` +
        `<p class="file-item__meta">${formatSize(file.size)} · ${ext || "no extension"}</p>` +
      `</div>` +
      `<span class="file-item__badge file-item__badge--${streamable ? "stream" : "download"}">` +
        (streamable ? "Stream" : "Download") +
      `</span>`;

    function activate() {
      if (streamable) {
        showPlayerView(file);
      } else {
        downloadFile(file);
      }
    }

    li.addEventListener("click", activate);
    li.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });

    return li;
  }

  /**
   * Minimal HTML escaping for text inserted via innerHTML.
   * @param {string} str
   * @returns {string}
   */
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * Render the full file list into the DOM.
   * @param {object[]} files
   */
  function renderFileList(files) {
    fileListEl.innerHTML = "";

    if (files.length === 0) {
      emptyStateEl.hidden = false;
      setStatus("Shared folder is empty.");
      return;
    }

    emptyStateEl.hidden = true;
    setStatus(`${files.length} file${files.length === 1 ? "" : "s"} available`);

    files.forEach(function (file) {
      fileListEl.appendChild(createFileItem(file));
    });

    // Focus first item for TV remote / keyboard navigation
    const firstItem = fileListEl.querySelector(".file-item");
    if (firstItem) firstItem.focus();
  }

  // ---------------------------------------------------------------------------
  // Data fetching
  // ---------------------------------------------------------------------------

  async function loadFiles() {
    setStatus("Loading files…", "loading");
    fileListEl.innerHTML = "";
    emptyStateEl.hidden = true;

    try {
      const response = await fetch(API_FILES);

      if (!response.ok) {
        throw new Error(`Server responded with ${response.status}`);
      }

      const data = await response.json();
      renderFileList(data.files || []);
    } catch (err) {
      console.error("Failed to load files:", err);
      setStatus("Could not load files. Is the server running?", "error");
      emptyStateEl.hidden = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Event listeners
  // ---------------------------------------------------------------------------

  refreshBtn.addEventListener("click", loadFiles);
  backBtn.addEventListener("click", showListView);

  // Keyboard shortcut: Escape returns to list from player
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !playerView.hidden) {
      showListView();
    }
  });

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  loadFiles();
})();
