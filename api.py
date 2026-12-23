from flask import Flask, request, Response, stream_with_context, jsonify, send_file
from flask_cors import CORS
import subprocess, sys, json, os

FROZEN = getattr(sys, 'frozen', False)
# Bundled, read-only assets (web build, etc). In a PyInstaller build these live
# in the extracted temp dir (sys._MEIPASS); in dev they're next to this file.
ROOT = sys._MEIPASS if FROZEN else os.path.dirname(os.path.abspath(__file__))
# Writable location for user-generated files (caches, etc) — the folder the
# exe itself lives in, since _MEIPASS is a temp dir that gets wiped on exit.
APP_DIR = os.path.dirname(sys.executable) if FROZEN else ROOT

app = Flask(__name__, static_folder=os.path.join(ROOT, 'web', 'dist'), static_url_path='')
CORS(app, resources={r"/api/*": {"origins": "*"}})

@app.route('/api/run', methods=['POST'])
def run_command():
    args = request.json.get('args', [])
    # In a frozen build sys.executable is this exe itself, which dispatches to
    # the CLI subcommands given a leading --cli marker (see desktop_main.py) —
    # needed so an empty args list isn't indistinguishable from a bare launch.
    # In dev sys.executable is the python interpreter, so point it at run.py.
    cmd = [sys.executable, '--cli'] + args if FROZEN else [sys.executable, '-u', os.path.join(ROOT, 'run.py')] + args
    def generate():
        try:
            env = os.environ.copy()
            env['PYTHONUTF8'] = '1'
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    text=True, encoding='utf-8', errors='replace', bufsize=1, cwd=APP_DIR, env=env)
            for line in iter(proc.stdout.readline, ''):
                yield f"data: {json.dumps({'line': line.rstrip()})}\n\n"
            proc.stdout.close()
            proc.wait()
            yield f"data: {json.dumps({'done': True, 'code': proc.returncode})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
    return Response(stream_with_context(generate()), content_type='text/event-stream',
                    headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

_AUDIO_EXT = {'.mp3', '.m4a', '.flac', '.wav', '.opus'}
_DEFAULT_MUSIC_WSL = '/mnt/c/Users/zack09holland/Music/Categories'
_DEFAULT_MUSIC_WIN = r'C:\Users\zack09holland\Music\Categories'

@app.route('/api/track-info', methods=['GET'])
def track_info():
    path = request.args.get('path', '')
    if not path or not os.path.exists(path):
        return jsonify({'error': 'File not found'}), 404
    try:
        from mutagen import File as MutagenFile
        audio = MutagenFile(path, easy=True)
        info = {}
        if audio and audio.tags:
            def tag(key):
                v = audio.tags.get(key)
                return str(v[0]) if v else None
            info['title']  = tag('title')
            info['artist'] = tag('artist')
            info['album']  = tag('album')
            info['genre']  = tag('genre')
            info['date']   = tag('date')
            info['bpm']    = tag('bpm')
        if audio and hasattr(audio, 'info'):
            i = audio.info
            info['duration']    = round(i.length, 2)      if hasattr(i, 'length')      else None
            info['bitrate']     = i.bitrate // 1000       if hasattr(i, 'bitrate')     else None
            info['sample_rate'] = i.sample_rate           if hasattr(i, 'sample_rate') else None
            info['channels']    = i.channels              if hasattr(i, 'channels')    else None
        info['file_size'] = os.path.getsize(path)
        return jsonify(info)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/search', methods=['POST'])
def search_music():
    data = request.json or {}
    term = data.get('search_term', '').strip()
    music_dir = data.get('music_dir', '').strip()
    if not music_dir:
        music_dir = _DEFAULT_MUSIC_WSL if os.path.exists(_DEFAULT_MUSIC_WSL) else _DEFAULT_MUSIC_WIN
    if not term or not os.path.exists(music_dir):
        return jsonify({'results': []})
    tokens = term.lower().split()
    results = []
    for root, _, files in os.walk(music_dir):
        for fname in files:
            if os.path.splitext(fname)[1].lower() not in _AUDIO_EXT:
                continue
            if not all(t in fname.lower() for t in tokens):
                continue
            full = os.path.join(root, fname)
            name, ext = os.path.splitext(fname)
            results.append({
                'name': name,
                'filename': fname,
                'path': full,
                'category': os.path.relpath(root, music_dir),
                'type': ext.lstrip('.').upper(),
            })
    return jsonify({'results': results})


@app.route('/api/art', methods=['GET'])
def album_art():
    path = request.args.get('path', '')
    if not path or not os.path.exists(path):
        return ('', 404)
    try:
        from mutagen import File as MutagenFile
        audio = MutagenFile(path)
        if not audio or not audio.tags:
            return ('', 404)
        tags = audio.tags
        # ID3 (MP3 / WAV)
        for key in (tags.keys() if hasattr(tags, 'keys') else []):
            if key.startswith('APIC'):
                apic = tags[key]
                return Response(apic.data, mimetype=apic.mime or 'image/jpeg')
        # MP4 / M4A
        if 'covr' in tags:
            covers = tags['covr']
            if covers:
                from mutagen.mp4 import MP4Cover
                c = covers[0]
                mime = 'image/jpeg' if c.imageformat == MP4Cover.FORMAT_JPEG else 'image/png'
                return Response(bytes(c), mimetype=mime)
        # FLAC / OGG
        if hasattr(audio, 'pictures') and audio.pictures:
            p = audio.pictures[0]
            return Response(p.data, mimetype=p.mime or 'image/jpeg')
        return ('', 404)
    except Exception:
        return ('', 404)


@app.route('/api/browse', methods=['GET'])
def browse():
    import tkinter as tk
    from tkinter import filedialog
    kind = request.args.get('kind', 'folder')
    root = tk.Tk()
    root.withdraw()
    root.wm_attributes('-topmost', True)
    if kind == 'folder':
        path = filedialog.askdirectory(title='Select Folder')
    else:
        path = filedialog.askopenfilename(title='Select File')
    root.destroy()
    return jsonify({'path': path or ''})

@app.route('/api/harmonic/search', methods=['GET'])
def harmonic_library_search():
    q = request.args.get('q', '').lower().strip()
    cache_path = request.args.get('cache', 'library_analysis.json')
    if not os.path.isabs(cache_path):
        cache_path = os.path.join(APP_DIR, cache_path)
    try:
        from src.utils.audioAnalysis import load_cache
        cache = load_cache(cache_path)
        tokens = q.split() if q else []
        results = []
        for stem, entry in cache.items():
            searchable = f"{stem} {entry.get('artist', '')} {entry.get('title', '')}".lower()
            if not tokens or all(t in searchable for t in tokens):
                results.append({
                    'stem': stem,
                    'artist': entry.get('artist', ''),
                    'title': entry.get('title', stem),
                    'bpm': entry.get('bpm'),
                    'key': entry.get('key'),
                    'camelot': entry.get('camelot'),
                    'file': entry.get('file', ''),
                })
        results.sort(key=lambda r: r['artist'].lower() + r['title'].lower())
        return jsonify({'results': results[:50], 'total': len(cache)})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/harmonic/recommend', methods=['GET'])
def harmonic_recommend():
    stem = request.args.get('track', '')
    cache_path = request.args.get('cache', 'library_analysis.json')
    limit = int(request.args.get('limit', 25))
    if not os.path.isabs(cache_path):
        cache_path = os.path.join(APP_DIR, cache_path)
    try:
        from src.utils.audioAnalysis import load_cache, find_similar
        cache = load_cache(cache_path)
        if not cache:
            return jsonify({'error': 'Cache is empty. Run Analyze Library first.'}), 404
        if stem not in cache:
            stem_lower = stem.lower()
            matched = next((k for k in cache if stem_lower in k.lower()), None)
            if not matched:
                return jsonify({'error': f'Track not found: {stem}'}), 404
            stem = matched
        target = cache[stem]
        similar = find_similar(target, cache, limit=limit)
        return jsonify({
            'target': {**target, 'stem': stem},
            'similar': similar,
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/audio', methods=['GET'])
def stream_audio():
    path = request.args.get('path', '')
    if not path or not os.path.exists(path):
        return ('', 404)
    ext = os.path.splitext(path)[1].lower()
    mime_map = {
        '.mp3': 'audio/mpeg',
        '.m4a': 'audio/mp4',
        '.flac': 'audio/flac',
        '.wav': 'audio/wav',
        '.opus': 'audio/ogg',
    }
    mime = mime_map.get(ext, 'audio/mpeg')
    return send_file(path, mimetype=mime, conditional=True)


@app.route('/api/tracklists/search', methods=['POST'])
def tracklists_search():
    data = request.json or {}
    query = data.get('query', '').strip()
    if not query:
        return jsonify({'error': 'No query provided'}), 400
    try:
        from src.subparsers.search_1001tracklists import api_search
        results = api_search(query)
        return jsonify({'results': results})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/tracklists/tracklist', methods=['GET'])
def tracklists_get_tracklist():
    url = request.args.get('url', '').strip()
    if not url:
        return jsonify({'error': 'No URL provided'}), 400
    try:
        from src.subparsers.search_1001tracklists import api_scrape_tracklist
        data = api_scrape_tracklist(url)
        if not data:
            return jsonify({'error': 'Failed to scrape tracklist'}), 500
        return jsonify(data)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve(path):
    if path and os.path.exists(os.path.join(app.static_folder, path)):
        return app.send_static_file(path)
    return app.send_static_file('index.html')

if __name__ == '__main__':
    app.run(debug=True, port=5000, threaded=True)
