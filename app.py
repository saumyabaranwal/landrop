"""
LanDrop — Lightweight local network file sharing and media streaming.

Serves a configurable folder over HTTP so devices on the same LAN can browse,
stream media in the browser, or download files.
"""

from __future__ import annotations

import asyncio
import mimetypes
import os
import socket
from pathlib import Path
from typing import AsyncIterator, Iterator

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from watchdog.events import FileSystemEventHandler
from watchdog.observers import Observer

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
SHARED_FOLDER = BASE_DIR / "shared_folder"
FRONTEND_DIR = BASE_DIR / "frontend"

# Extensions the browser can play natively via HTML5 <video>/<audio>.
STREAMABLE_EXTENSIONS = {
    ".mp4", ".webm", ".ogg", ".ogv",
    ".mp3", ".wav", ".flac", ".m4a", ".aac", ".opus",
}

# Chunk size when streaming range responses (64 KB).
CHUNK_SIZE = 64 * 1024

app = FastAPI(
    title="LanDrop",
    description="Local network file sharing and media streaming",
    version="0.1.0",
)

# Set by watchdog when shared_folder contents change; SSE clients wait on this.
folder_changed = asyncio.Event()

_observer = Observer()


class SharedFolderHandler(FileSystemEventHandler):
    """Notify connected browsers when files are added, removed, or renamed."""

    def on_any_event(self, event) -> None:
        # Ignore events inside subdirectories (non-recursive watch, belt-and-suspenders).
        if event.src_path and Path(event.src_path).parent.resolve() != SHARED_FOLDER.resolve():
            return
        folder_changed.set()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def get_local_ip() -> str:
    """Best-effort LAN IP for display in startup logs."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def resolve_safe_path(relative_path: str) -> Path:
    """
    Resolve a URL path segment under SHARED_FOLDER and reject traversal attempts.
    """
    # Normalise slashes and strip leading ones.
    cleaned = relative_path.replace("\\", "/").lstrip("/")
    target = (SHARED_FOLDER / cleaned).resolve()

    try:
        target.relative_to(SHARED_FOLDER.resolve())
    except ValueError as exc:
        raise HTTPException(status_code=403, detail="Access denied") from exc

    return target


def iter_file_range(path: Path, start: int, end: int) -> Iterator[bytes]:
    """Yield bytes [start, end] inclusive from a file."""
    with path.open("rb") as f:
        f.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = f.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def parse_range_header(range_header: str, file_size: int) -> tuple[int, int]:
    """
    Parse a Range header like 'bytes=0-' or 'bytes=100-999'.
    Returns (start, end) inclusive.
    """
    if not range_header.startswith("bytes="):
        raise HTTPException(status_code=416, detail="Invalid Range header")

    range_spec = range_header[6:].strip()
    if "," in range_spec:
        # Multi-range not supported; use the first range only.
        range_spec = range_spec.split(",", 1)[0].strip()

    if "-" not in range_spec:
        raise HTTPException(status_code=416, detail="Invalid Range header")

    start_str, end_str = range_spec.split("-", 1)

    if start_str == "":
        # Suffix range: bytes=-500 (last 500 bytes)
        suffix = int(end_str)
        start = max(0, file_size - suffix)
        end = file_size - 1
    elif end_str == "":
        # Open-ended: bytes=500-
        start = int(start_str)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str)

    if start > end or start >= file_size:
        raise HTTPException(status_code=416, detail="Range not satisfiable")

    end = min(end, file_size - 1)
    return start, end


def guess_media_type(path: Path) -> str:
    """Return MIME type for a file, with sensible fallbacks."""
    mime, _ = mimetypes.guess_type(str(path))
    return mime or "application/octet-stream"


def build_file_entry(path: Path) -> dict:
    """Build a JSON-serialisable descriptor for one file."""
    stat = path.stat()
    ext = path.suffix.lower()
    return {
        "name": path.name,
        "size": stat.st_size,
        "extension": ext,
        "streamable": ext in STREAMABLE_EXTENSIONS,
        "path": path.name,
    }


# ---------------------------------------------------------------------------
# API routes
# ---------------------------------------------------------------------------

@app.get("/api/files")
async def list_files() -> JSONResponse:
    """
    Scan SHARED_FOLDER and return metadata for every file (non-recursive).
    """
    if not SHARED_FOLDER.exists():
        SHARED_FOLDER.mkdir(parents=True, exist_ok=True)

    files = []
    for entry in sorted(SHARED_FOLDER.iterdir(), key=lambda p: p.name.lower()):
        if entry.is_file() and not entry.name.startswith("."):
            files.append(build_file_entry(entry))

    return JSONResponse(content={"files": files, "folder": str(SHARED_FOLDER)})


@app.api_route("/api/files/{file_path:path}", methods=["GET", "HEAD"])
async def serve_file(file_path: str, request: Request):
    """
    Serve a file from SHARED_FOLDER.

    - Streamable media: supports HTTP Range for seeking/buffering.
    - Everything else: full download via Content-Disposition attachment.
    """
    path = resolve_safe_path(file_path)

    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    file_size = path.stat().st_size
    media_type = guess_media_type(path)
    ext = path.suffix.lower()
    is_streamable = ext in STREAMABLE_EXTENSIONS

    range_header = request.headers.get("range")

    # --- Range request (media streaming) -----------------------------------
    if range_header and is_streamable:
        start, end = parse_range_header(range_header, file_size)
        content_length = end - start + 1

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
            "Content-Type": media_type,
        }

        return StreamingResponse(
            iter_file_range(path, start, end),
            status_code=206,
            headers=headers,
            media_type=media_type,
        )

    # --- Full file response ------------------------------------------------
    headers: dict[str, str] = {"Accept-Ranges": "bytes"} if is_streamable else {}

    if not is_streamable:
        headers["Content-Disposition"] = f'attachment; filename="{path.name}"'

    return FileResponse(
        path,
        media_type=media_type,
        headers=headers,
        filename=path.name if not is_streamable else None,
    )


@app.get("/api/health")
async def health() -> dict:
    """Simple health check for scripts and monitoring."""
    return {"status": "ok", "shared_folder": str(SHARED_FOLDER)}


async def folder_event_stream() -> AsyncIterator[str]:
    """
    SSE generator: push an update event whenever the folder watcher fires.
    Debounces rapid filesystem events with a short sleep after each notify.
    """
    while True:
        await folder_changed.wait()
        folder_changed.clear()
        yield "data: update\n\n"
        await asyncio.sleep(0.5)


@app.get("/stream")
async def stream_folder_updates() -> StreamingResponse:
    """Server-Sent Events endpoint for real-time file list refresh."""
    return StreamingResponse(
        folder_event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ---------------------------------------------------------------------------
# Folder watcher lifecycle
# ---------------------------------------------------------------------------

@app.on_event("startup")
async def start_folder_watcher() -> None:
    """Start watching shared_folder for changes (top level only)."""
    SHARED_FOLDER.mkdir(parents=True, exist_ok=True)
    _observer.schedule(SharedFolderHandler(), str(SHARED_FOLDER), recursive=False)
    _observer.start()


@app.on_event("shutdown")
async def stop_folder_watcher() -> None:
    """Stop the filesystem observer cleanly."""
    _observer.stop()
    _observer.join()


# ---------------------------------------------------------------------------
# Static frontend (must be mounted after API routes)
# ---------------------------------------------------------------------------

app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("LANDROP_HOST", "0.0.0.0")
    port = int(os.environ.get("LANDROP_PORT", "8765"))
    local_ip = get_local_ip()

    print("\n  LanDrop is running!")
    print(f"  Local:   http://127.0.0.1:{port}")
    print(f"  Network: http://{local_ip}:{port}")
    print(f"  Sharing: {SHARED_FOLDER}\n")

    uvicorn.run("app:app", host=host, port=port, reload=False)
