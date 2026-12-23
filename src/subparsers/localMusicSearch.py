import os
from src.config import get_logger
from rich.console import Console
from rich.table import Table

logger = get_logger(__name__)
console = Console()

WINDOWS_MUSIC_DIR = r"C:\Users\zack09holland\Music\Categories"
WSL_MUSIC_DIR = "/mnt/c/Users/zack09holland/Music/Categories"

def _default_music_dir():
    """Return the correct default music path for the current environment."""
    if os.path.exists(WSL_MUSIC_DIR):
        return WSL_MUSIC_DIR
    return WINDOWS_MUSIC_DIR


# --------------------------------------- local_music_search ---------------------------------------
#  - Continuous search for music files by artist or song name
def local_music_search(args):

    search_term = args.get("search_term")
    music_dir = args.get("music_dir") if args.get("music_dir") else _default_music_dir()
    no_interactive = args.get("no_interactive", False)

    if not os.path.exists(music_dir):
        logger.error(f"Music directory {music_dir} does not exist")
        return

    # If initial search term was provided
    if search_term:
        _perform_search(search_term, music_dir)

    # Skip interactive mode if --no-interactive flag is set
    if no_interactive:
        return

    # Enter interactive mode
    logger.info("\nEnter search terms (artist/song) or 'quit' to exit:")
    while True:
        try:
            user_input = input("> ").strip().lower()

            if user_input in ("quit", "exit", "q"):
                logger.info("Exiting search mode...")
                break

            if user_input:
                _perform_search(user_input, music_dir)

        except KeyboardInterrupt:
            logger.info("\nExiting...")
            break
        except Exception as e:
            logger.error(f"Search error: {e}")


# --------------------------------------- _perform_search ---------------------------------------
def _perform_search(search_term: str, base_dir: str):
    """Walk the directory tree and find files matching the search term."""
    try:
        tokens = search_term.lower().split()
        matches = []
        for root, _, files in os.walk(base_dir):
            for filename in files:
                normalized = filename.lower()
                if all(token in normalized for token in tokens):
                    matches.append(os.path.join(root, filename))

        if matches:
            logger.info(f"\nFound {len(matches)} results for '{search_term}':")
            table = Table(show_header=True, header_style="bold cyan", show_lines=False)
            table.add_column("#", style="dim", width=4, justify="right")
            table.add_column("Filename", style="white")
            table.add_column("Category", style="green")
            table.add_column("Type", style="yellow", width=6)

            for i, file in enumerate(matches, start=1):
                filename = os.path.basename(file)
                name, ext = os.path.splitext(filename)
                rel = os.path.relpath(os.path.dirname(file), base_dir)
                table.add_row(str(i), name, rel, ext.lstrip(".").upper())

            console.print(table)
        else:
            logger.info(f"No results found for '{search_term}'")

    except Exception as e:
        logger.error(f"Error performing search: {e}")


# --------------------------------------- create_subparser ---------------------------------------
def create_subparser(subparsers):
    command_parser = subparsers.add_parser(
        "localMusicSearch",
        help="Search local directory for song or artist",
        aliases=["local-music-search", "local-search", "search"],
    )

    # Optional arguments
    command_parser.add_argument(
        "--search-term", "-s", default=None, help="Initial search term to start with"
    )

    command_parser.add_argument(
        "--music-dir",
        "-d",
        default=None,
        help=f"Base directory to search from (default: {WINDOWS_MUSIC_DIR})",
    )

    command_parser.add_argument(
        "--no-interactive",
        "-n",
        action="store_true",
        dest="no_interactive",
        help="Exit after initial search without entering interactive mode",
    )

    command_parser.set_defaults(func=local_music_search)
