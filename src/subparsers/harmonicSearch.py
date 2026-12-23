import os
import sys
import unicodedata
from contextlib import nullcontext
from pathlib import Path

from rich.console import Console
from rich.progress import BarColumn, MofNCompleteColumn, Progress, TextColumn, TimeRemainingColumn
from rich.table import Table

from src.config import get_logger
from src.utils.audioAnalysis import (
    AUDIO_EXTENSIONS,
    analyze_file,
    build_feature_vector,
    compatible_camelot_keys,
    find_similar,
    load_cache,
    save_cache,
)

logger = get_logger(__name__)
console = Console()

DEFAULT_CACHE = "library_analysis.json"
_WINDOWS_MUSIC_DIR = r"C:\Users\zack09holland\Music\Categories"
_WSL_MUSIC_DIR = "/mnt/c/Users/zack09holland/Music/Categories"


def _default_music_dir() -> str:
    return _WSL_MUSIC_DIR if os.path.exists(_WSL_MUSIC_DIR) else _WINDOWS_MUSIC_DIR


# --------------------------------- analyze mode ---------------------------------

def _harmonic_analyze(args):
    """Scan a directory, analyze every audio file, and save results to cache."""
    music_dir = args.get("dir") or _default_music_dir()
    cache_path = args.get("cache") or DEFAULT_CACHE
    force = args.get("force") or False

    if not os.path.exists(music_dir):
        logger.error(f"Directory not found: {music_dir}")
        return

    cache = {} if force else load_cache(cache_path)

    audio_files = [
        os.path.join(root, f)
        for root, _, files in os.walk(music_dir)
        for f in files
        if Path(f).suffix.lower() in AUDIO_EXTENSIONS
    ]

    total = len(audio_files)
    logger.info(f"Found {total} audio files in {music_dir}")

    new_count = skip_count = error_count = 0
    interactive = sys.stdout.isatty()

    # Rich progress bar only works in a real terminal (uses \r, not \n).
    # When piped (e.g. web UI subprocess), fall back to plain log lines.
    progress_ctx = (
        Progress(
            TextColumn("  "),
            BarColumn(bar_width=40, complete_style="green"),
            MofNCompleteColumn(),
            TextColumn("[dim]{task.description}[/dim]"),
            TimeRemainingColumn(),
        )
        if interactive
        else nullcontext()
    )

    with progress_ctx as progress:
        task = progress.add_task("Analyzing...", total=total) if interactive else None

        for i, file_path in enumerate(audio_files):
            name = os.path.basename(file_path)

            if interactive:
                progress.update(task, description=name[:60])

            stem = unicodedata.normalize("NFKC", os.path.splitext(name)[0])
            if stem in cache and not force:
                skip_count += 1
                if interactive:
                    progress.advance(task)
                continue

            result = analyze_file(file_path, timeout=120)
            if result:
                cache[stem] = result
                new_count += 1
                if not interactive:
                    logger.info(f"[{i + 1}/{total}] {name}")
            else:
                error_count += 1
                logger.warning(f"Skipped (unreadable or timed out): {name}")

            if interactive:
                progress.advance(task)

            # Periodic progress + cache save every 100 files when non-interactive
            if not interactive and (i + 1) % 100 == 0:
                pct = (i + 1) / total * 100
                logger.info(f"Progress: {i + 1}/{total} ({pct:.0f}%) — saving cache...")
                save_cache(cache, cache_path)

    save_cache(cache, cache_path)
    logger.info(f"Done: {new_count} analyzed, {skip_count} skipped, {error_count} errors")
    logger.info(f"Cache saved to {cache_path}")


# --------------------------------- find mode ---------------------------------

def _harmonic_find(args):
    """Find harmonically compatible tracks for a given file or name fragment."""
    cache_path = args.get("cache") or DEFAULT_CACHE
    track_query = args.get("track")

    if not track_query:
        logger.error("Specify a track with --track")
        return

    cache = load_cache(cache_path)
    if not cache:
        logger.error(f"No cache found at {cache_path}. Run 'harmonicSearch analyze' first.")
        return

    # Resolve target: exact display name → partial name match → on-the-fly analysis
    target = None
    matched_key = None

    if track_query in cache:
        target = cache[track_query]
        matched_key = track_query
    else:
        query_lower = track_query.lower()
        for key, entry in cache.items():
            if query_lower in key.lower():
                target = entry
                matched_key = key
                break

    if not target and os.path.exists(track_query):
        logger.info("Track not in cache — analyzing now...")
        target = analyze_file(track_query)
        if target:
            matched_key = os.path.splitext(os.path.basename(track_query))[0]

    if not target:
        logger.error(f"Track not found in cache or filesystem: {track_query}")
        return

    logger.info(f"Track:   {matched_key}")
    logger.info(f"Key:     {target['key']} ({target['camelot']})  |  BPM: {target['bpm']}")
    logger.info(f"Compatible keys: {', '.join(compatible_camelot_keys(target['camelot']))}")

    similar = find_similar(target, cache, limit=50)

    if not similar:
        logger.info("No similar tracks found in library.")
        return

    table = Table(
        title=f"Top {len(similar)} similar tracks",
        show_lines=True,
    )
    table.add_column("#", style="dim", justify="right", width=3)
    table.add_column("Track", style="cyan")
    table.add_column("Key", style="green", justify="center")
    table.add_column("Camelot", style="yellow", justify="center")
    table.add_column("BPM", style="magenta", justify="right")
    table.add_column("Match %", justify="right")

    for i, entry in enumerate(similar, 1):
        sim_pct = f"{round(entry.get('similarity', 0) * 100)}%"
        display = f"{entry['artist']} - {entry['title']}" if entry.get("artist") else entry.get("title", os.path.basename(entry["file"]))
        table.add_row(
            str(i),
            display,
            entry["key"],
            entry["camelot"],
            str(entry["bpm"]),
            sim_pct,
        )

    console.print(table)


# --------------------------------- dispatcher + subparser ---------------------------------

def harmonic_search(args):
    mode = args.get("mode")
    if mode == "analyze":
        _harmonic_analyze(args)
    elif mode == "find":
        _harmonic_find(args)


def create_subparser(subparsers):
    command_parser = subparsers.add_parser(
        "harmonicSearch",
        help="Analyze local library by key/BPM and find harmonically compatible tracks",
        aliases=["harmonic", "hs"],
    )
    command_parser.add_argument(
        "mode",
        choices=["analyze", "find"],
        help="'analyze' to build the library index, 'find' to search for similar tracks",
    )
    command_parser.add_argument(
        "--dir", "-d", default=None,
        help=f"Music directory to scan (analyze mode, default: {_WINDOWS_MUSIC_DIR})",
    )
    command_parser.add_argument(
        "--track", "-t", default=None,
        help="File path or name fragment of the track to match against (find mode)",
    )
    command_parser.add_argument(
        "--bpm-range", "-b", type=int, default=8, dest="bpm_range",
        help="BPM tolerance for matching (default: 8)",
    )
    command_parser.add_argument(
        "--cache", "-c", default=DEFAULT_CACHE,
        help=f"Path to the analysis cache file (default: {DEFAULT_CACHE})",
    )
    command_parser.add_argument(
        "--force", "-f", action="store_true",
        help="Re-analyze all files even if already cached (analyze mode)",
    )
    command_parser.set_defaults(func=harmonic_search)
