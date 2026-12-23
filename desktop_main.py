#!/usr/bin/env python
"""Entry point for the packaged DJAudioSuite desktop app (see build_exe.spec).

Double-clicking the built exe starts the local web server in a background
thread and opens it in a native window (via pywebview / WebView2), rather
than a browser tab. The server (api.py) spawns the *same* exe as a
subprocess to run CLI subcommands (downloadMusicList, audioMigration, ...) —
when this script is invoked with args, it dispatches to run.py's CLI instead
of starting the server, mirroring how `python api.py` shells out to
`python run.py <args>` in dev.
"""
import socket
import sys
import threading
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

PORT = 5000


def _wait_for_server(host, port, timeout=15):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def run_server():
    import webview

    import api  # Flask app — imported lazily so CLI mode doesn't pay for it

    server_thread = threading.Thread(
        target=lambda: api.app.run(host="127.0.0.1", port=PORT, debug=False, use_reloader=False, threaded=True),
        daemon=True,
    )
    server_thread.start()
    _wait_for_server("127.0.0.1", PORT)

    webview.create_window("DJ Audio Suite", f"http://127.0.0.1:{PORT}", width=1280, height=800, min_size=(800, 600))
    webview.start()


if __name__ == "__main__":
    # --cli is an explicit marker (not just "any argv"), since an empty args
    # list from the web UI must still dispatch to the CLI's "no subcommand"
    # path rather than being mistaken for a bare double-click launch.
    if len(sys.argv) > 1 and sys.argv[1] == "--cli":
        from run import main as run_cli
        run_cli(sys.argv[2:])
    else:
        run_server()
