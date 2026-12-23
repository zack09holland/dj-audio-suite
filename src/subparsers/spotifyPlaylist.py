import os
import re
from concurrent.futures import ThreadPoolExecutor
import pandas as pd  # type: ignore
import spotipy
from spotipy.oauth2 import SpotifyClientCredentials
from dotenv import load_dotenv
from openpyxl.styles import Alignment

from src.utils.ytDownloader import search_youtube_url, search_soundcloud_url
from src.config import get_logger

load_dotenv()

logger = get_logger(__name__)


# --------------------------------------- _extract_playlist_id ---------------------------------------
def _extract_playlist_id(url_or_id: str) -> str:
    """Accept a full Spotify playlist URL or a bare playlist ID."""
    match = re.search(r"playlist/([A-Za-z0-9]+)", url_or_id)
    return match.group(1) if match else url_or_id


# --------------------------------------- _fetch_playlist_tracks ---------------------------------------
def _fetch_playlist_tracks(sp: spotipy.Spotify, playlist_id: str) -> list[dict]:
    """Page through the Spotify API and return all track dicts."""
    tracks = []
    results = sp.playlist_tracks(playlist_id)

    while results:
        for item in results["items"]:
            track = item.get("track")
            if not track or track.get("is_local"):
                continue

            artists = ", ".join(a["name"] for a in track.get("artists", []))
            title = track.get("name", "")
            spotify_url = track.get("external_urls", {}).get("spotify", "")
            duration_ms = track.get("duration_ms", 0)
            duration_s = duration_ms // 1000
            duration = f"{duration_s // 60}:{duration_s % 60:02d}"

            tracks.append({
                "Artist": artists,
                "Title": title,
                "Duration": duration,
                "Duration (s)": duration_s,
                "Spotify URL": spotify_url,
                "SoundCloud URL": "",
                "YouTube URL": "",
            })

        results = sp.next(results) if results.get("next") else None

    return tracks


# --------------------------------------- _search_track_urls ---------------------------------------
def _search_track_urls(track: dict) -> dict:
    """Search YouTube and SoundCloud in parallel for a single track."""
    artist, title, duration_s = track["Artist"], track["Title"], track["Duration (s)"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        yt_future = pool.submit(search_youtube_url, artist, title, duration_s)
        sc_future = pool.submit(search_soundcloud_url, artist, title, duration_s)
        track["YouTube URL"] = yt_future.result() or "-"
        track["SoundCloud URL"] = sc_future.result() or "-"

    # Prefer SoundCloud; fall back to YouTube
    sc = track["SoundCloud URL"]
    yt = track["YouTube URL"]
    track["URL"] = (sc if sc != "-" else None) or (yt if yt != "-" else None) or ""
    return track


# --------------------------------------- export_spotify_playlist ---------------------------------------
def export_spotify_playlist(args):
    playlist = args.get("playlist") or os.environ.get("SPOTIFY_DEFAULT_PLAYLIST")
    output_file = args.get("output") or "spotify-download-list.xlsx"
    client_id = os.environ.get("SPOTIFY_CLIENT_ID")
    client_secret = os.environ.get("SPOTIFY_CLIENT_SECRET")

    if not playlist:
        logger.error("No playlist specified. Pass --playlist or set SPOTIFY_DEFAULT_PLAYLIST in .env")
        return

    if not client_id or not client_secret:
        logger.error("Spotify credentials missing. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env")
        return

    playlist_id = _extract_playlist_id(playlist)
    logger.info("Connecting to Spotify API...")

    try:
        auth_manager = SpotifyClientCredentials(
            client_id=client_id,
            client_secret=client_secret,
        )
        sp = spotipy.Spotify(auth_manager=auth_manager)

        meta = sp.playlist(playlist_id, fields="name,owner.display_name,tracks.total")
        playlist_name = meta.get("name", playlist_id)
        owner = meta.get("owner", {}).get("display_name", "Unknown")
        total = meta.get("tracks", {}).get("total", "?")
        logger.info(f"Playlist: {playlist_name}  |  Owner: {owner}  |  Tracks: {total}")

        tracks = _fetch_playlist_tracks(sp, playlist_id)
    except spotipy.SpotifyException as e:
        logger.error(f"Spotify API error: {e}")
        return

    if not tracks:
        logger.warning("No tracks found in playlist.")
        return

    # Search YouTube + SoundCloud for each track (parallel per-source, sequential per-track)
    sc_found = yt_found = not_found = 0
    for track in tracks:
        logger.info(f"Searching: {track['Artist']} - {track['Title']}")
        _search_track_urls(track)

        sc = track["SoundCloud URL"] != "-"
        yt = track["YouTube URL"] != "-"
        source_label = "SC+YT" if sc and yt else ("SC" if sc else ("YT" if yt else "—"))
        logger.info(f"  Found: [{source_label}]")

        if sc:
            sc_found += 1
        if yt:
            yt_found += 1
        if not sc and not yt:
            not_found += 1

    df = pd.DataFrame(tracks, columns=[
        "Artist", "Title", "Duration", "Duration (s)", "Spotify URL", "SoundCloud URL", "YouTube URL", "URL"
    ])

    has_url = df["URL"] != ""
    ready_df = df[has_url][["Artist", "Title", "Duration", "SoundCloud URL", "YouTube URL"]]
    missing_df = df[~has_url][["Artist", "Title", "Duration", "Spotify URL", "SoundCloud URL", "YouTube URL"]]

    # Column formatting: widths and wrap-text for URL columns
    _COL_WIDTHS = {
        "Artist": 28, "Title": 38, "Duration": 10,
        "SoundCloud URL": 60, "YouTube URL": 60, "Spotify URL": 60,
    }
    _WRAP_COLS = {"Title", "SoundCloud URL", "YouTube URL", "Spotify URL"}

    def _format_sheet(ws, columns):
        for col_idx, col_name in enumerate(columns, start=1):
            col_letter = ws.cell(1, col_idx).column_letter
            ws.column_dimensions[col_letter].width = _COL_WIDTHS.get(col_name, 18)
            if col_name in _WRAP_COLS:
                for row in ws.iter_rows(min_col=col_idx, max_col=col_idx, min_row=2):
                    row[0].alignment = Alignment(wrap_text=True)

    with pd.ExcelWriter(output_file, engine="openpyxl") as writer:
        ready_df.to_excel(writer, sheet_name="music-download-list", index=False)
        _format_sheet(writer.sheets["music-download-list"], ready_df.columns.tolist())
        if not missing_df.empty:
            missing_df.to_excel(writer, sheet_name="not-found", index=False)
            _format_sheet(writer.sheets["not-found"], missing_df.columns.tolist())

    logger.info(
        f"Search complete: {sc_found} SoundCloud, {yt_found} YouTube, {not_found} not found"
    )
    logger.info(f"Saved to {output_file}")


# --------------------------------------- create_subparser ---------------------------------------
def create_subparser(subparsers):
    command_parser = subparsers.add_parser(
        "spotifyPlaylist",
        help="Export a Spotify playlist to an xlsx file with SoundCloud + YouTube URLs",
        aliases=["spotify", "sp"],
    )
    command_parser.add_argument(
        "--playlist",
        "-p",
        default=None,
        help="Spotify playlist URL or ID (default: SPOTIFY_DEFAULT_PLAYLIST from .env)",
    )
    command_parser.add_argument(
        "--output",
        "-o",
        default=None,
        help="Output xlsx file path (default: spotify-download-list.xlsx)",
    )
    command_parser.set_defaults(func=export_spotify_playlist)
