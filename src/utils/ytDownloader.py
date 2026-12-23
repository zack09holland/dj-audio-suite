import os
import re
import shutil

from rich.progress import (
    BarColumn,
    Progress,
    TaskProgressColumn,
    TextColumn,
    TimeRemainingColumn,
)
from yt_dlp.postprocessor import MetadataParserPP
import yt_dlp
from src.config import get_logger

# Utils
from src.utils.metadata import clean_keywords

logger = get_logger(__name__)

# Detect the first available JS runtime for yt-dlp YouTube extraction
def _detect_js_runtime():
    for runtime in ("node", "nodejs", "deno"):
        if shutil.which(runtime):
            return runtime
    return None

_JS_RUNTIME = _detect_js_runtime()


# --------------------------------- YtDlpLogger ---------------------------------
# Filters yt-dlp's internal verbose messages and routes useful steps through
# our logger so the terminal output is clean and readable.
class YtDlpLogger:
    # Internal messages to suppress entirely
    _SUPPRESS_PREFIXES = (
        "[MetadataParser]",
        "[hlsnative]",
        "[info] Downloading video thumbnail",
        "[info] Writing video thumbnail",
        "[debug] ",
    )
    # Regex for per-source "Downloading X info JSON" chatter
    _SUPPRESS_RE = re.compile(
        r"^\[.*?\] .*?: Downloading (info JSON|(hls|http)_\w+ format info JSON)$"
        r"|^\[.*?\] Extracting URL:"
        r"|^\[.*?\] .*?: Downloading \d+ format"
        r"|^\[info\] \d+: Downloading"
    )
    def __init__(self, app_logger):
        self._log = app_logger

    def debug(self, msg):
        if any(msg.startswith(p) for p in self._SUPPRESS_PREFIXES):
            return
        if self._SUPPRESS_RE.match(msg):
            return
        # Suppress all [download] lines — destination is logged before the bar starts
        if msg.startswith("[download]"):
            return

    def info(self, msg):
        self._log.info(msg)

    def warning(self, msg):
        self._log.warning(msg)

    def error(self, _):
        pass  # errors are caught and reported by the caller's except block


# --------------------------------- search_youtube_url ---------------------------------
# Function to search and get YouTube URL
def _normalize(s: str) -> str:
    """Lowercase and strip punctuation for fuzzy comparison."""
    return re.sub(r"[^\w\s]", "", s.lower()).strip()


_STOP_WORDS = {"the", "a", "an", "and", "or", "of", "in", "on", "at", "to", "for", "vs"}

_REMIX_KEYWORDS = {"remix", "edit", "bootleg", "mashup", "rework", "flip", "vip"}


def _is_match(artist: str, title: str, duration_s: int, entry: dict) -> bool:
    """
    Verify a search result matches the queried track using two signals:

    1. Token match: significant words from the track title must appear in the
       result metadata, AND the primary artist must appear somewhere in the
       combined result text.

    2. Duration: result must be within ±30 seconds of the Spotify duration,
       unless we have high confidence it's the right track (all tokens match,
       artist in title, and it's not a third-party remix).
    """
    import difflib

    result_title = entry.get("title", "")
    result_uploader = entry.get("uploader") or entry.get("channel") or ""
    result_duration = entry.get("duration") or 0

    # --- Token-based title check ---
    title_tokens = [
        w for w in _normalize(title).split()
        if len(w) > 2 and w not in _STOP_WORDS
    ]
    result_text = _normalize(f"{result_uploader} {result_title}")

    if title_tokens:
        matched = sum(1 for t in title_tokens if t in result_text)
        title_ratio = matched / len(title_tokens)
        title_ok = title_ratio >= 0.5
        perfect_title_match = title_ratio == 1.0
    else:
        title_ok = True
        perfect_title_match = True

    # --- Artist check ---
    primary_artist = _normalize(artist.split(",")[0])
    norm_uploader = _normalize(result_uploader)

    # Strong match: artist name is actually in the uploader field
    artist_in_uploader = (
        primary_artist in norm_uploader
        or difflib.SequenceMatcher(None, primary_artist, norm_uploader).ratio() > 0.5
    )
    # Weak match: artist name appears anywhere in the combined text (title + uploader)
    artist_in_text = primary_artist in result_text
    artist_ok = artist_in_uploader or artist_in_text

    # --- Third-party remix detection ---
    # If we're searching for an original track but the result is a remix by
    # someone else (not the original artist), treat it as low confidence so
    # the duration check can filter it out.
    original_is_remix = bool(set(_normalize(title).split()) & _REMIX_KEYWORDS)
    result_title_words = set(_normalize(result_title).split())
    is_third_party_remix = (
        not original_is_remix                              # searching for original
        and bool(result_title_words & _REMIX_KEYWORDS)    # result is a remix/edit
        and not artist_in_uploader                        # uploader is not the artist
    )

    # --- Duration check ---
    # Skip when high confidence: all title tokens match, artist appears in the
    # result text (title or uploader), and the result isn't a third-party remix.
    # Label-uploaded tracks (e.g. Toolroom Records) pass because artist_in_text
    # is true (artist name appears in the track title) even if not in uploader.
    high_confidence = perfect_title_match and artist_in_text and not is_third_party_remix
    if not high_confidence and duration_s and result_duration:
        if abs(result_duration - duration_s) > 30:
            return False

    return title_ok and artist_ok


def _fmt_duration(seconds) -> str:
    s = int(seconds or 0)
    return f"{s // 60}:{s % 60:02d}"


def _ai_pick_best_result(artist: str, title: str, duration_s: int, entries: list[dict]) -> int | None:
    """
    Ask Gemini to pick the best matching result from a list of candidates.
    Returns the 0-based index of the best match, or None if none match.
    Falls back silently if GEMINI_API_KEY is not set or the call fails.
    """
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        return None

    try:
        from google import genai
        client = genai.Client(api_key=api_key)

        candidates = []
        for i, e in enumerate(entries, 1):
            r_title    = e.get("title", "Unknown")
            r_uploader = e.get("uploader") or e.get("channel") or "Unknown"
            r_dur      = _fmt_duration(e.get("duration") or 0)
            candidates.append(
                f'{i}. Title: "{r_title}", Uploader: "{r_uploader}", Duration: {r_dur}'
            )

        prompt = (
            f'I need to download the track "{artist} - {title}" '
            f'(Spotify duration: {_fmt_duration(duration_s)}).\n\n'
            f'Search results:\n' + "\n".join(candidates) + "\n\n"
            f"Which result number (1–{len(entries)}) best matches this track?\n"
            f"Rules:\n"
            f"- Extended/radio edit duration differences are acceptable\n"
            f"- Prefer official artist or label uploads over fan reposts\n"
            f"- Reject remixes or covers by other artists unless the track name explicitly matches\n"
            f'Reply with only the number (1–{len(entries)}) or "none" if no result is a good match.'
        )

        response = client.models.generate_content(model="gemini-2.0-flash", contents=prompt)
        answer = response.text.strip().lower()
        if answer == "none":
            return None
        idx = int(answer) - 1
        if 0 <= idx < len(entries):
            return idx
    except Exception as e:
        logger.debug(f"AI match error: {e}")

    return None


def _search_url(query: str, artist: str = "", title: str = "", duration_s: int = 0) -> str | None:
    """Search via yt-dlp and return the best matching result.
    Uses Gemini AI if GEMINI_API_KEY is set, otherwise falls back to heuristic matching.
    """
    try:
        opts = {
            "quiet": True,
            "skip_download": True,
            "extract_flat": True,
            **({"js_runtimes": {_JS_RUNTIME: {}}} if _JS_RUNTIME else {}),
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(query, download=False)
            if not info or not info.get("entries"):
                return None

            entries = info["entries"]

            # Try AI matching first
            if artist and title:
                idx = _ai_pick_best_result(artist, title, duration_s, entries)
                if idx is not None:
                    url = entries[idx].get("webpage_url") or entries[idx].get("url", "")
                    if url.startswith("http"):
                        return url

            # Fall back to heuristic matching
            for entry in entries:
                if artist and title and not _is_match(artist, title, duration_s, entry):
                    continue
                url = entry.get("webpage_url") or entry.get("url", "")
                if url.startswith("http"):
                    return url
    except Exception as e:
        logger.error(f"Search error ({query}): {e}")
    return None


def search_youtube_url(artist: str, title: str, duration_s: int = 0) -> str | None:
    return _search_url(f"ytsearch3:{artist} - {title}", artist, title, duration_s)


def search_soundcloud_url(artist: str, title: str, duration_s: int = 0) -> str | None:
    return _search_url(f"scsearch3:{artist} - {title}", artist, title, duration_s)


# --------------------------------- downloadFile ---------------------------------
def download_file(outtmpl, url, metadata=None, cookies=None):
    post_args = [
        "-c:v",
        "mjpeg",
        "-vf",
        "crop='if(gt(ih,iw),iw,ih)':'if(gt(iw,ih),ih,iw)'",
    ]

    # Add metadata override arguments
    if metadata:
        if metadata.get("title"):
            cleaned_title = clean_keywords(metadata["title"])
            post_args += ["-metadata", f"title={cleaned_title}"]
        if metadata.get("artist"):
            cleaned_artist = clean_keywords(metadata["artist"])
            post_args += ["-metadata", f"artist={cleaned_artist}"]

    # Maps yt-dlp postprocessor class names to (start%, end%, label)
    _PP_SLOTS = {
        "FixupM4a":           (80.0,  85.0, "Fixing container"),
        "FFmpegExtractAudio": (85.0,  90.0, "Extracting audio"),
        "FFmpegMetadata":     (90.0,  95.0, "Writing metadata"),
        "EmbedThumbnail":     (95.0, 100.0, "Embedding thumbnail"),
    }
    _bitrate = [None]

    progress = Progress(
        TextColumn("  "),
        BarColumn(bar_width=40, complete_style="green", finished_style="green"),
        TaskProgressColumn(),
        TextColumn("[cyan]{task.fields[speed]}[/cyan]"),
        TimeRemainingColumn(),
        TextColumn("[dim]{task.description}[/dim]"),
        transient=False,
        refresh_per_second=10,
    )
    task_id = progress.add_task("Downloading", total=100.0, speed="")

    def _on_progress(d):
        status = d.get("status")
        if status == "downloading":
            frag_idx = d.get("fragment_index")
            frag_cnt = d.get("fragment_count")
            if frag_idx is not None and frag_cnt:
                dl_pct = frag_idx / frag_cnt * 100
            else:
                try:
                    dl_pct = float(d.get("_percent_str", "0%").strip().rstrip("%"))
                except (ValueError, AttributeError):
                    return
            speed = d.get("_speed_str", "").strip()
            eta = d.get("_eta_str", "").strip()
            suffix = f"{speed}  eta {eta}" if speed else ""
            progress.update(task_id, completed=dl_pct * 0.80, speed=suffix, description="Downloading")
        elif status == "finished":
            info = d.get("info_dict", {})
            _bitrate[0] = info.get("abr") or info.get("tbr")
            progress.update(task_id, completed=80.0, speed="", description="Post-processing...")

    def _on_postprocessor(d):
        pp = d.get("postprocessor", "")
        pp_status = d.get("status")
        slot = _PP_SLOTS.get(pp)
        if slot is None:
            return
        start_pct, end_pct, label = slot
        if pp_status == "started":
            progress.update(task_id, completed=start_pct, description=label + "...")
        elif pp_status == "finished":
            progress.update(task_id, completed=end_pct)
            if end_pct >= 100.0:
                progress.update(task_id, description="Done!")

    ydl_opts = {
        "format": "bestaudio/best",
        "extractaudio": True,
        "outtmpl": outtmpl,
        **({"js_runtimes": {_JS_RUNTIME: {}}} if _JS_RUNTIME else {}),
        "remote_components": ["ejs:github"],
        **({"cookiefile": cookies} if cookies else {}),
        "writethumbnail": True,
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "m4a"},
            {"key": "FFmpegMetadata", "add_metadata": True},
            {"key": "EmbedThumbnail"},
            {
                "key": "MetadataParser",
                "when": "pre_process",
                "actions": [
                    (
                        MetadataParserPP.Actions.INTERPRET,
                        "%(description,webpage_url).4s",
                        "(?P<meta_comment>)",
                    ),
                    (
                        MetadataParserPP.Actions.INTERPRET,
                        "%(upload_date,release_year).4s",
                        "(?P<meta_date>.+)",
                    ),
                ],
            },
        ],
        "postprocessor_args": post_args,
        "quiet": True,
        "noprogress": True,
        "logger": YtDlpLogger(logger),
        "progress_hooks": [_on_progress],
        "postprocessor_hooks": [_on_postprocessor],
    }

    with progress:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])

    bitrate_str = f" @ {_bitrate[0]:.0f}kbps" if _bitrate[0] else ""
    name = os.path.basename(outtmpl).replace(".%(ext)s", "")
    logger.info(f"Successfully downloaded: {name}{bitrate_str}")
