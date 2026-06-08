# LanDrop

Lightweight, open-source local network file sharing and media streaming.

Drop files into `shared_folder/`, run the start script, and open the URL on any device on your LAN.

## Quick start

**macOS / Linux**

```bash
chmod +x start.sh
./start.sh
```

**Windows**

Double-click `start.bat` or run it from Command Prompt.

Then open the URL printed in the terminal (e.g. `http://192.168.1.42:8765`) on your phone, TV, or another computer.

## How it works

| Feature | Details |
|---------|---------|
| File listing | `GET /api/files` — scans `shared_folder/` and returns JSON metadata |
| Streaming | `.mp4`, `.webm`, `.mp3`, etc. open in an HTML5 player with seek support |
| Downloads | Unsupported types (`.zip`, `.mkv`, `.exe`, …) trigger a browser download |
| Range requests | Media endpoints support HTTP `Range` headers for buffering and seeking |

## Configuration

Environment variables (optional):

| Variable | Default | Description |
|----------|---------|-------------|
| `LANDROP_HOST` | `0.0.0.0` | Bind address |
| `LANDROP_PORT` | `8765` | Port number |

## Project structure

```
├── frontend/          Static web UI (HTML, CSS, JS)
├── shared_folder/     Put files here to share them
├── app.py             FastAPI server
├── requirements.txt
├── start.sh           macOS / Linux launcher
└── start.bat          Windows launcher
```

## License

Open source — contributions welcome.
