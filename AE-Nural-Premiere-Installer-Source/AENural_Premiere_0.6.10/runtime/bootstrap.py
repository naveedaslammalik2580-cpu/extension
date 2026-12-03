"""Unattended first-run setup. Status is read by the CEP panel."""
import json, os, subprocess, sys, time, urllib.request, shutil
from pathlib import Path
root = Path(__file__).resolve().parent
status_file = root / 'setup-status.json'
local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def status(phase, detail=''):
    temp = status_file.with_suffix('.tmp')
    temp.write_text(json.dumps({'phase':phase,'detail':detail,'updated':time.time()}), encoding='utf-8')
    temp.replace(status_file)
def run(args):
    with (root / 'setup.log').open('a',encoding='utf-8') as log:
        subprocess.run(args, check=True, stdout=log, stderr=log, creationflags=0x08000000)
try:
    try:
        with local_http.open('http://127.0.0.1:17843/health',timeout=2) as reply:
            if json.load(reply).get('version')=='0.6.10':
                status('ready');sys.exit(0)
    except Exception: pass
    status('checking','Checking caption components')
    python = sys.executable
    check=subprocess.run([python,'-c','import faster_whisper'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=0x08000000)
    if check.returncode:
        status('downloading','Downloading caption components')
        python=str(root/'.venv'/'Scripts'/'python.exe')
        if not Path(python).exists():run([sys.executable,'-m','venv',str(root/'.venv')])
        run([python,'-m','pip','install','--disable-pip-version-check','-r',str(root/'requirements.txt')])
    env=os.environ.copy()
    existing=Path(env.get('APPDATA',''))/'Adobe'/'CEP'/'extensions'/'com.aenural.captions.premiere'/'runtime'/'models'
    if existing.exists():env['AENURAL_MODEL_ROOT']=str(existing)
    ffmpeg=shutil.which('ffmpeg')
    if not ffmpeg and Path('C:/ffmpeg/bin/ffmpeg.exe').is_file():ffmpeg='C:/ffmpeg/bin/ffmpeg.exe'
    if not ffmpeg:
        status('downloading','Downloading audio components')
        run([python,'-m','pip','install','imageio-ffmpeg==0.6.0'])
        ffmpeg=subprocess.check_output([python,'-c','import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'],creationflags=0x08000000,text=True).strip()
    env['AENURAL_FFMPEG']=ffmpeg
    (root/'ffmpeg-path.json').write_text(json.dumps({'path':ffmpeg}),encoding='utf-8')
    status('starting','Starting caption service')
    log=(root/'engine.log').open('a',encoding='utf-8')
    subprocess.Popen([python,str(root/'server.py')],cwd=str(root),env=env,stdout=log,stderr=log,creationflags=0x08000000)
    for attempt in range(60):
        try:
            with local_http.open('http://127.0.0.1:17843/health',timeout=2) as reply:
                version=json.load(reply).get('version')
        except Exception:
            time.sleep(1)
            continue
        if version != '0.6.10':
            raise RuntimeError('Old service is running. Close Premiere and run the new setup.')
        status('ready');break
    else:raise RuntimeError('Caption service did not start. See engine.log.')
except Exception as exc:
    status('error',str(exc));sys.exit(1)
