"""Local Silero VAD analysis, with conservative frame-aligned cuts."""
import math
import os
import shutil
import subprocess
from pathlib import Path


def option(data, key, default, low, high):
    value = float(data.get(key, default))
    if not math.isfinite(value) or not low <= value <= high:
        raise ValueError('Invalid ' + key)
    return value


def plan_cuts(speech, start, end, fps, minimum, buffer):
    if not speech:
        return []
    spans = []
    for item in sorted(speech, key=lambda x: x['start']):
        a, b = max(start, item['start'] - buffer), min(end, item['end'] + buffer)
        if b <= a:
            continue
        if spans and a <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], b)
        else:
            spans.append([a, b])
    if not spans:
        return []
    cuts, cursor = [], start
    for a, b in spans + [[end, end]]:
        first = math.ceil(cursor * fps - 1e-7)
        last = math.floor(a * fps + 1e-7)
        if last > first and (last - first) / fps >= minimum - 1e-7:
            cuts.append({'startFrame': first, 'endFrame': last,
                         'start': first / fps, 'end': last / fps})
        cursor = max(cursor, b)
    return cuts


def analyze(data):
    import numpy as np
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    file = Path(str(data.get('file', '')))
    if not file.is_file():
        raise ValueError('Exported timeline audio is missing. Analyze again.')
    fps = option(data, 'fps', 30, 1, 240)
    sensitivity = option(data, 'sensitivity', .30, .05, .95)
    minimum = option(data, 'minimum', .5, .1, 5)
    buffer = option(data, 'buffer', .1, 0, .5)
    speech_frames = option(data, 'speechFrames', 3, 1, 20)
    start = option(data, 'start', 0, 0, 86400)
    end = option(data, 'end', 0, 0, 86400)
    if end <= start:
        raise ValueError('The selected track has no usable duration.')
    ffmpeg = os.environ.get('AENURAL_FFMPEG') or shutil.which('ffmpeg')
    if not ffmpeg and Path('C:/ffmpeg/bin/ffmpeg.exe').is_file():
        ffmpeg = 'C:/ffmpeg/bin/ffmpeg.exe'
    if not ffmpeg:
        raise ValueError('Audio components are missing. Run the new setup again.')
    decoded = subprocess.run([ffmpeg, '-v', 'error', '-i', str(file), '-ss', str(start),
                              '-t', str(end - start), '-f', 'f32le', '-ac', '1',
                              '-ar', '16000', 'pipe:1'], capture_output=True, timeout=1800,
                             creationflags=0x08000000 if os.name == 'nt' else 0)
    if decoded.returncode:
        raise ValueError('Could not decode exported audio: ' + decoded.stderr.decode(errors='replace')[-300:])
    audio = np.frombuffer(decoded.stdout, dtype=np.float32).copy()
    if not audio.size or not np.isfinite(audio).all():
        raise ValueError('The exported audio is empty or invalid.')
    if audio.size / 16000 < end - start - max(.1, 2 / fps):
        raise ValueError('Audio export was shorter than the selected track. Analyze again.')
    speech = get_speech_timestamps(audio, VadOptions(threshold=sensitivity,
        min_speech_duration_ms=round(speech_frames * 1000 / fps),
        min_silence_duration_ms=round(minimum * 1000), speech_pad_ms=0))
    speech = [{'start': start + s['start'] / 16000, 'end': start + s['end'] / 16000} for s in speech]
    cuts = plan_cuts(speech, start, end, fps, minimum, buffer)
    return {'ok': True, 'cuts': cuts, 'speechCount': len(speech),
            'removedSeconds': sum(c['end'] - c['start'] for c in cuts),
            'message': ('No speech detected. Nothing will be removed; check that the dialogue track is audible.'
                        if not speech else 'Analysis complete.')}
