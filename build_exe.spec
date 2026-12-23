# PyInstaller spec for the DJAudioSuite desktop app.
# Build with:  pyinstaller build_exe.spec --distpath dist_app --workpath build_app
from PyInstaller.utils.hooks import collect_all

block_cipher = None

# Modules only ever reached via dynamic `__import__(f"...{name}")` (config-driven
# CLI subcommands, auto-imported util modules) — PyInstaller's static analysis
# can't see these, so they're listed explicitly.
SUBPARSER_MODULES = [
    "src.subparsers.downloadMusicList",
    "src.subparsers.spotifyPlaylist",
    "src.subparsers.audioMigration",
    "src.subparsers.localMusicSearch",
    "src.subparsers.convertToALAC",
    "src.subparsers.getYouTubeUrls",
    "src.subparsers.search_1001tracklists",
    "src.subparsers.harmonicSearch",
    "src.subparsers.cleanMetadata",
    "src.subparsers.getSongInfo",
    "src.subparsers.downloadTest",
    "src.subparsers.audioMigrationTest",
]
UTIL_MODULES = [
    "src.utils.xlsx",
    "src.utils.ytDownloader",
    "src.utils.metadata",
    "src.utils.windows_to_wsl_path",
    "src.utils.audioAnalysis",
]

datas = [
    ("config.toml", "."),
    ("src/config/genre_mapping.json", "src/config"),
    ("web/dist", "web/dist"),
]
hiddenimports = SUBPARSER_MODULES + UTIL_MODULES
binaries = []

# Libraries with dynamic/plugin-style imports that PyInstaller's static
# analysis misses on its own.
for pkg in ("numpy", "scipy", "pandas", "librosa", "soundfile", "yt_dlp", "spotipy", "google.genai"):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    ["desktop_main.py"],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    cipher=block_cipher,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="DJAudioSuite",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    icon="assets/icon.ico",
)
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    name="DJAudioSuite",
)
