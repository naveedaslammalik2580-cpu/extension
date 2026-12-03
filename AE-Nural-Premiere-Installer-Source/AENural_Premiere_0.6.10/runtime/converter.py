"""Local MKV to Premiere-compatible MP4 conversion."""
import os, shutil, subprocess, tempfile
from pathlib import Path

def convert(data):
    source=Path(str(data.get('file',''))).resolve()
    target=Path(str(data.get('output',''))).resolve()
    if not source.is_file() or source.suffix.lower()!='.mkv':
        raise ValueError('Select an existing MKV file.')
    if target.suffix.lower()!='.mp4' or not target.parent.is_dir():
        raise ValueError('Choose an MP4 output in an existing folder.')
    if source==target or target.exists():
        raise ValueError('Output already exists. Choose a new filename; existing files are never overwritten.')
    ffmpeg=os.environ.get('AENURAL_FFMPEG') or shutil.which('ffmpeg')
    if not ffmpeg and Path('C:/ffmpeg/bin/ffmpeg.exe').exists():ffmpeg='C:/ffmpeg/bin/ffmpeg.exe'
    if not ffmpeg:raise ValueError('FFmpeg is unavailable. Run the latest setup.')
    fd,temp=tempfile.mkstemp(prefix='.aenural-convert-',suffix='.mp4',dir=str(target.parent));os.close(fd)
    try:
        with tempfile.TemporaryFile() as log:
            result=subprocess.run([ffmpeg,'-hide_banner','-nostdin','-y','-i',str(source),
                '-map','0:v:0','-map','0:a?','-c:v','libx264','-preset','fast','-crf','20',
                '-pix_fmt','yuv420p','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2',
                '-c:a','aac','-b:a','192k','-movflags','+faststart',temp],
                stdout=subprocess.DEVNULL,stderr=log,timeout=14400,
                creationflags=0x08000000 if os.name=='nt' else 0)
            if result.returncode:
                log.seek(0,2);size=log.tell();log.seek(max(0,size-1800))
                raise ValueError('Conversion failed: '+log.read().decode('utf-8',errors='replace'))
        # Exclusive destination creation prevents races from overwriting a user's file.
        created=False
        try:
            with open(target,'xb') as out:
                created=True
                with open(temp,'rb') as inp:shutil.copyfileobj(inp,out)
        except Exception:
            if created:target.unlink(missing_ok=True)
            raise
        return {'ok':True,'output':str(target),'bytes':target.stat().st_size}
    finally:
        Path(temp).unlink(missing_ok=True)
