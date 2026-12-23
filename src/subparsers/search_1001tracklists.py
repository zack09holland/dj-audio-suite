from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
from rich.console import Console
from rich.panel import Panel

from src.config import get_logger

logger = get_logger(__name__)
console = Console()

# ------------------------------------------------------------------------------
# This file is part of the 1001tracklists Downloader project
#
# NOTE: It is a WORK IN PROGRESS and is not yet complete.
#
# The Idea:
# - Search 1001tracklists for a given query and return a list of matching tracks
# ------------------------------------------------------------------------------

BASE_URL = "https://www.1001tracklists.com"
SEARCH_INPUT_XPATH = "/html/body/div[1]/nav[1]/div/input"
RESULTS_XPATH = "/html/body/div[2]/div[2]"


# --------------------------------------- search_1001tracklists ---------------------------------------
def search_1001tracklists(args):
    query = args.get("query")

    if not query:
        logger.error("No query provided for search_1001tracklists.")
        return []

    logger.info(f"Searching 1001tracklists for query: {query}")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()

            page.goto(BASE_URL, wait_until="domcontentloaded")

            search_input = page.locator(f"xpath={SEARCH_INPUT_XPATH}")
            search_input.fill(query)
            search_input.press("Enter")

            page.wait_for_load_state("domcontentloaded")

            results_container = page.locator(f"xpath={RESULTS_XPATH}")
            raw_html = results_container.inner_html()

            results = _parse_results(raw_html)
            _display_results(results, query)

            tui = not args.get("no_tui", False)
            selected = _prompt_selection(results)
            scraped = None
            if selected:
                logger.info(f"Selected: {selected['title']}")
                scraped = _scrape_tracklist(page, selected["url"])

            browser.close()

    except Exception as e:
        logger.error(f"Failed to fetch search results: {e}")
        return []

    # Display after browser is closed to avoid asyncio conflicts with Textual
    if scraped:
        _display_tracklist(scraped["tracks"], scraped["url"], tui=tui)

    return results


# --------------------------------------- _parse_results ---------------------------------------
def _parse_results(html: str) -> list:
    soup = BeautifulSoup(html, "html.parser")
    results = []

    for item in soup.select("div.bItm"):
        title_el = item.select_one(".bTitle a")
        if not title_el:
            continue

        href = title_el.get("href", "")
        url = BASE_URL + href if href and not href.startswith("http") else href

        def get_text(selector):
            el = item.select_one(selector)
            return el.get_text(strip=True) if el else ""

        tracks_el = item.select_one('div[title="IDed tracks / total tracks"]')
        tracks = tracks_el.get_text(strip=True) if tracks_el else ""

        views_el = item.select_one(".badge.views")
        views = views_el.get("data-count", "") if views_el else ""

        # Extract thumbnail — try several lazy-load patterns 1001tracklists uses
        image_url = ""
        for img_sel in ["img.lazy", ".bImage img", "img[data-lazy]", "img[data-src]", "img"]:
            img_el = item.select_one(img_sel)
            if not img_el:
                continue
            src = (
                img_el.get("data-lazy") or img_el.get("data-src") or img_el.get("src") or ""
            ).strip()
            if src and not src.startswith("data:") and "empty.png" not in src and "/static/" not in src:
                image_url = src if src.startswith("http") else (BASE_URL + src if src.startswith("/") else "")
                break

        results.append({
            "title": title_el.get_text(strip=True),
            "url": url,
            "date": get_text('div[title="tracklist date"]'),
            "duration": get_text('div[title="play time"]'),
            "tracks": tracks,
            "views": views,
            "genres": get_text('div[title="musicstyle(s)"]'),
            "creator": get_text(".tlUser a"),
            "added": get_text('div[title="tracklist creation date"]'),
            "image": image_url,
        })

    return results


# --------------------------------------- _display_results ---------------------------------------
def _display_results(results: list, query: str):
    console.print(
        f"\n[bold cyan]1001Tracklists — results for '[yellow]{query}[/yellow]' ({len(results)} found)[/bold cyan]\n"
    )

    for i, r in enumerate(results, 1):
        meta_parts = []
        if r["date"]:
            meta_parts.append(f"[cyan]  {r['date']}[/cyan]")
        if r["duration"]:
            meta_parts.append(f"[green]  {r['duration']}[/green]")
        if r["tracks"]:
            meta_parts.append(f"[yellow]  {r['tracks']} tracks[/yellow]")
        if r["views"]:
            meta_parts.append(f"[white]  {r['views']} views[/white]")

        footer_parts = []
        if r["creator"]:
            footer_parts.append(f"by [dim]{r['creator']}[/dim]")
        if r["added"]:
            footer_parts.append(f"added [dim]{r['added']}[/dim]")

        meta_line = "  ".join(meta_parts)
        if footer_parts:
            meta_line += "  •  " + "  •  ".join(footer_parts)

        lines = []
        if meta_line:
            lines.append(meta_line)
        if r["genres"]:
            lines.append(f"[magenta]  {r['genres']}[/magenta]")
        lines.append(f"[bright_cyan]{r['url']}[/bright_cyan]")

        console.print(
            Panel(
                "\n".join(lines),
                title=f"[bold white]{i}. {r['title']}[/bold white]",
                border_style="bright_blue",
                padding=(0, 1),
            )
        )


# --------------------------------------- _prompt_selection ---------------------------------------
def _prompt_selection(results: list):
    """Let the user pick a result by number."""
    if not results:
        return None

    while True:
        console.print(f"\n[bold]Enter a number [cyan]1–{len(results)}[/cyan] to open, or [cyan]q[/cyan] to quit:[/bold]")
        raw = input("> ").strip().lower()

        if raw in ("q", "quit", "exit", ""):
            return None

        if raw.isdigit():
            idx = int(raw) - 1
            if 0 <= idx < len(results):
                return results[idx]

        console.print(f"[red]Invalid — enter a number between 1 and {len(results)}[/red]")


# --------------------------------------- _scrape_tracklist ---------------------------------------
def _scrape_tracklist(page, url: str):
    """Scrape a tracklist page and return the tracks. Display happens after browser closes."""
    logger.info(f"Scraping tracklist: {url}")

    try:
        page.goto(url, wait_until="domcontentloaded", timeout=30000)

        submit_btn = page.locator("xpath=/html/body/form/div[1]/h1/input")
        if submit_btn.count() > 0:
            logger.info("Cloudflare challenge detected — clicking submit...")
            submit_btn.click()
            page.wait_for_load_state("domcontentloaded", timeout=15000)

            # After Cloudflare bypass, we may land on the homepage — re-navigate to the target
            if page.url.rstrip("/") != url.rstrip("/"):
                logger.info(f"Redirected to {page.url} — re-navigating to target: {url}")
                page.goto(url, wait_until="domcontentloaded", timeout=30000)

        logger.info(f"Scraping page: {page.url}")
        logger.info("Waiting for tracklist content to load...")
        page.wait_for_selector("#tlTab", timeout=30000)
        raw_html = page.content()

    except Exception as e:
        logger.error(f"Failed to scrape tracklist: {e}")
        return None

    soup = BeautifulSoup(raw_html, "html.parser")

    # Set-level image from og:image meta tag (most reliable)
    og_image_el = soup.select_one('meta[property="og:image"]')
    set_image = og_image_el.get("content", "") if og_image_el else ""

    tracks = []

    for item in soup.select("#tlTab .tlpItem"):
        name_el = item.select_one('meta[itemprop="name"]')
        artist_el = item.select_one('meta[itemprop="byArtist"]')
        duration_el = item.select_one('meta[itemprop="duration"]')
        genre_el = item.select_one('meta[itemprop="genre"]')
        url_el = item.select_one('meta[itemprop="url"]')
        num_el = item.select_one(".fontXL")

        if not name_el:
            continue

        duration_raw = duration_el["content"] if duration_el else ""
        duration = _parse_duration(duration_raw)

        # Per-track artwork (Beatport / SoundCloud thumbnails)
        track_image = ""
        img_el = item.select_one("img.artwork")
        if img_el:
            src = (img_el.get("src") or img_el.get("data-src") or "").strip()
            if src and "empty.png" not in src and not src.startswith("data:"):
                track_image = src if src.startswith("http") else (BASE_URL + src if src.startswith("/") else "")

        tracks.append({
            "num": num_el.get_text(strip=True) if num_el else "?",
            "name": name_el["content"],
            "artist": artist_el["content"] if artist_el else "",
            "duration": duration,
            "genre": genre_el["content"] if genre_el else "",
            "url": BASE_URL + url_el["content"] if url_el else "",
            "image": track_image,
        })

    return {"tracks": tracks, "url": url, "image": set_image}


def _parse_duration(iso: str) -> str:
    """Convert ISO 8601 duration (PT4M14S) to readable mm:ss."""
    import re
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso)
    if not m:
        return ""
    h, mins, s = m.group(1), m.group(2), m.group(3)
    parts = []
    if h:
        parts.append(h.zfill(2))
    parts.append((mins or "0").zfill(2))
    parts.append((s or "0").zfill(2))
    return ":".join(parts)


def _display_tracklist(tracks: list, url: str, tui: bool = False):
    """Display scraped tracks — rich table or Textual TUI based on flag."""
    if tui:
        _display_tracklist_tui(tracks, url)
    else:
        _display_tracklist_rich(tracks, url)


def _display_tracklist_rich(tracks: list, url: str):
    """Rich table display with numbered clipboard copy prompt."""
    import pyperclip
    from rich.table import Table

    title_el = url.split("/")[-1].replace(".html", "").replace("-", " ").title()
    console.print(f"\n[bold cyan]{title_el}[/bold cyan]  [dim]{url}[/dim]\n")

    table = Table(show_header=True, header_style="bold magenta", box=None, padding=(0, 1))
    table.add_column("#", style="dim", width=3)
    table.add_column("Artist & Title", style="bold white", min_width=40)
    table.add_column("Duration", style="green", width=8)
    table.add_column("Genre", style="magenta")

    for t in tracks:
        name = ("  " + t["name"]) if "w/" in t["name"] else t["name"]
        table.add_row(t["num"], name, t["duration"], t["genre"])

    console.print(table)
    console.print(f"\n[dim]{len(tracks)} tracks[/dim]")

    while True:
        console.print(f"\n[bold]Enter track number to copy title to clipboard, or [cyan]q[/cyan] to quit:[/bold]")
        raw = input("> ").strip().lower()

        if raw in ("q", "quit", "exit", ""):
            break

        if raw.isdigit():
            idx = int(raw) - 1
            if 0 <= idx < len(tracks):
                title = tracks[idx]["name"]
                pyperclip.copy(title)
                console.print(f"[green]Copied:[/green] {title}")
                continue

        console.print(f"[red]Invalid — enter a number between 1 and {len(tracks)}[/red]")


def _display_tracklist_tui(tracks: list, url: str):
    """Textual TUI — click a row to copy the track title to clipboard."""
    import pyperclip
    from textual.app import App, ComposeResult
    from textual.widgets import DataTable, Header, Footer, Label
    from textual.binding import Binding

    title = url.split("/")[-1].replace(".html", "").replace("-", " ").title()

    class TracklistApp(App):
        TITLE = title
        BINDINGS = [Binding("q", "quit", "Quit")]

        CSS = """
        DataTable { height: 1fr; }
        Label { padding: 0 1; color: green; }
        """

        def __init__(self, tracks):
            super().__init__()
            self._tracks = tracks
            self._status = ""

        def compose(self) -> ComposeResult:
            yield Header()
            yield DataTable()
            yield Label(id="status")
            yield Footer()

        def on_mount(self) -> None:
            table = self.query_one(DataTable)
            table.cursor_type = "row"
            table.add_column("#", width=4)
            table.add_column("Artist & Title", width=60)
            table.add_column("Duration", width=10)
            table.add_column("Genre", width=30)
            for t in self._tracks:
                name = ("  " + t["name"]) if "w/" in t["name"] else t["name"]
                table.add_row(t["num"], name, t["duration"], t["genre"])

        def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
            idx = event.cursor_row
            if 0 <= idx < len(self._tracks):
                title = self._tracks[idx]["name"]
                pyperclip.copy(title)
                self.query_one("#status", Label).update(f"Copied: {title}")

    TracklistApp(tracks).run()


# --------------------------------------- API helpers (no TUI) -----------------------------------
def api_search(query: str) -> list:
    """Pure search for the web API — no interactive prompts, no display."""
    if not query:
        return []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        page.goto(BASE_URL, wait_until="domcontentloaded")
        search_input = page.locator(f"xpath={SEARCH_INPUT_XPATH}")
        search_input.fill(query)
        search_input.press("Enter")
        page.wait_for_load_state("domcontentloaded")
        results_container = page.locator(f"xpath={RESULTS_XPATH}")
        raw_html = results_container.inner_html()
        results = _parse_results(raw_html)
        browser.close()
    return results


def api_scrape_tracklist(url: str) -> dict | None:
    """Scrape a single tracklist URL and return track data — no TUI."""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        data = _scrape_tracklist(page, url)
        browser.close()
    return data


# --------------------------------------- create_subparser ---------------------------------------
def create_subparser(subparsers):
    command_parser = subparsers.add_parser(
        "tracklistApi",
        help="Enables easy access to the 1001tracklists database",
        aliases=["track", "tracklist", "tracklistapi", "tlapi", "tl"],
    )

    command_parser.add_argument(
        "--query",
        "-q",
        required=True,
        help="Search query to look up on 1001tracklists (e.g., artist or track name)",
    )

    command_parser.add_argument(
        "--no-tui",
        action="store_true",
        default=False,
        dest="no_tui",
        help="Use plain rich table instead of the interactive Textual TUI",
    )

    command_parser.set_defaults(func=search_1001tracklists)
