from __future__ import annotations

import secrets
import hmac
import json
import os
import shutil
import subprocess
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

CONVERTER_TOKEN = secrets.token_urlsafe(32)

HOST = "127.0.0.1"
PORT = 17843
ROOT = Path(__file__).resolve().parent
MODEL_ROOT = Path(os.environ.get("AENURAL_MODEL_ROOT", str(ROOT / "models")))
LANGUAGES = {item["code"]: item for item in json.loads((ROOT / "languages.json").read_text(encoding="utf-8"))}
NO_SPACE_LANGUAGES = {"zh", "ja", "th", "lo", "my"}
ALLOWED_MODELS = {"tiny", "base", "small"}
QUALITY_SETTINGS = {
    "fast": {"beam_size": 1, "best_of": 1},
    "balanced": {"beam_size": 3, "best_of": 3},
    "accurate": {"beam_size": 5, "best_of": 5},
}

_model_lock = threading.Lock()
_models: dict[str, Any] = {}


def json_bytes(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")


def model_present(name: str) -> bool:
    repository = "models--Systran--faster-whisper-" + name
    return any(all((p / f).is_file() for f in ("model.bin", "config.json", "tokenizer.json")) for p in (MODEL_ROOT / repository / "snapshots").glob("*"))


def load_model(name: str):
    if name not in ALLOWED_MODELS:
        raise ValueError("Unsupported model. Choose tiny, base, or small.")
    with _model_lock:
        if name not in _models:
            from faster_whisper import WhisperModel

            MODEL_ROOT.mkdir(parents=True, exist_ok=True)
            _models[name] = WhisperModel(
                name,
                device="cpu",
                compute_type="int8",
                download_root=str(MODEL_ROOT),
            )
        return _models[name]


def clean_text(value: str, punctuation: bool = True) -> str:
    text = re.sub(r"\s+", " ", value or "").strip()
    if punctuation:
        text = re.sub(r"\s+([,.!?;:\u061f])", r"\1", text)
        text = re.sub(r"([,.!?;:\u061f])(?=[^\s])", r"\1 ", text)
    return text


def number_option(
    payload: dict[str, Any],
    key: str,
    default: float,
    minimum: float,
    maximum: float,
) -> float:
    try:
        value = float(payload.get(key, default))
    except (TypeError, ValueError):
        value = default
    return max(minimum, min(maximum, value))


def split_words(
    words: list[dict[str, Any]],
    *,
    max_words: int,
    max_chars: int,
    gap_threshold: float,
    punctuation: bool,
    language: str = "",
) -> list[dict[str, Any]]:
    separator = "" if language in NO_SPACE_LANGUAGES else " "
    captions: list[dict[str, Any]] = []
    current: list[dict[str, Any]] = []

    def flush() -> None:
        if not current:
            return
        text = clean_text(separator.join(word["text"] for word in current), punctuation)
        if text:
            captions.append(
                {
                    "id": "cap_%04d" % (len(captions) + 1),
                    "start": round(float(current[0]["start"]), 3),
                    "end": round(
                        max(
                            float(current[-1]["end"]),
                            float(current[0]["start"]) + 0.2,
                        ),
                        3,
                    ),
                    "text": text,
                    "words": list(current),
                }
            )
        current.clear()

    for word in words:
        text = clean_text(str(word.get("text", "")), punctuation)
        if not text:
            continue
        start = float(word.get("start") or 0)
        end = max(start, float(word.get("end") or start))
        item = {
            "text": text,
            "start": round(start, 3),
            "end": round(end, 3),
        }
        gap = item["start"] - current[-1]["end"] if current else 0
        proposed = clean_text(
            separator.join([existing["text"] for existing in current] + [text]),
            punctuation,
        )
        duration = item["end"] - current[0]["start"] if current else 0
        if current and (
            gap > gap_threshold
            or len(current) >= max_words
            or len(proposed) > max_chars
            or duration > 4.2
        ):
            flush()
        current.append(item)
        if re.search(r"[.!?\u061f]$", text) and len(current) >= 2:
            flush()
    flush()
    return captions


def transcribe(payload: dict[str, Any]) -> dict[str, Any]:
    file_path = Path(str(payload.get("file", ""))).expanduser()
    model_name = str(payload.get("model", "base"))
    language = str(payload.get("language", "")).strip() or None
    if language is not None and language not in LANGUAGES:
        raise ValueError("This language is not supported by the installed offline speech engine.")
    quality = str(payload.get("quality", "balanced"))
    initial_prompt = clean_text(str(payload.get("initial_prompt", "")), False) or None
    punctuation = bool(payload.get("punctuation", True))
    max_words = int(number_option(payload, "max_words", 5, 1, 12))
    max_chars = int(number_option(payload, "max_chars", 34, 8, 80))
    gap_threshold = number_option(payload, "gap", 0.45, 0.2, 1.0)
    quality_settings = QUALITY_SETTINGS.get(quality, QUALITY_SETTINGS["balanced"])

    if not file_path.is_file():
        raise ValueError("Selected media file was not found.")

    model = load_model(model_name)
    # Decode consistently through FFmpeg; PyAV 19 removed metadata_errors
    # used by faster-whisper 1.2.1's file-path decoder.
    import numpy as np
    ffmpeg = os.environ.get("AENURAL_FFMPEG") or shutil.which("ffmpeg")
    if not ffmpeg and Path("C:/ffmpeg/bin/ffmpeg.exe").is_file():
        ffmpeg = "C:/ffmpeg/bin/ffmpeg.exe"
    if not ffmpeg:
        raise ValueError("Audio components are missing. Install FFmpeg and reopen the panel.")
    decoded = subprocess.run([ffmpeg, "-v", "error", "-i", str(file_path), "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"], capture_output=True, timeout=1800, creationflags=0x08000000 if os.name == "nt" else 0)
    if decoded.returncode:
        raise ValueError("Could not read timeline audio: " + decoded.stderr.decode("utf-8", errors="replace")[-500:])
    audio = np.frombuffer(decoded.stdout, dtype=np.float32).copy()
    if not audio.size:
        raise ValueError("The selected audio track is empty.")
    segments, info = model.transcribe(
        audio,
        language=language,
        beam_size=quality_settings["beam_size"],
        best_of=quality_settings["best_of"],
        temperature=0,
        vad_filter=True,
        vad_parameters={
            "min_silence_duration_ms": int(gap_threshold * 1000),
            "speech_pad_ms": 180,
        },
        word_timestamps=True,
        condition_on_previous_text=quality != "fast",
        initial_prompt=initial_prompt,
    )
    all_words: list[dict[str, Any]] = []
    fallback: list[dict[str, Any]] = []
    for segment in segments:
        fallback.append(
            {
                "id": "cap_%04d" % (len(fallback) + 1),
                "start": round(float(segment.start), 3),
                "end": round(float(segment.end), 3),
                "text": clean_text(segment.text, punctuation),
                "words": [],
            }
        )
        for word in segment.words or []:
            all_words.append(
                {
                    "text": word.word,
                    "start": word.start,
                    "end": word.end,
                }
            )

    captions = (
        split_words(
            all_words,
            max_words=max_words,
            max_chars=max_chars,
            gap_threshold=gap_threshold,
            punctuation=punctuation,
            language=getattr(info, "language", language or ""),
        )
        if all_words
        else [item for item in fallback if item["text"]]
    )
    for caption in captions:
        caption["language"] = getattr(info, "language", language or "")
    return {
        "ok": True,
        "model": model_name,
        "quality": quality,
        "language": getattr(info, "language", language or "unknown"),
        "language_probability": round(
            float(getattr(info, "language_probability", 0)),
            3,
        ),
        "duration": round(
            float(
                getattr(
                    info,
                    "duration",
                    captions[-1]["end"] if captions else 0,
                )
            ),
            3,
        ),
        "captions": captions,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "AENuralCaptions/0.2"

    def log_message(self, _format: str, *_args: Any) -> None:
        return

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json_bytes(payload)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_json(200, {"ok": True})

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/health":
            self.send_json(
                200,
                {
                    "ok": True,
                    "version": "0.6.10", "capabilities": ["captions", "silence_remover", "format_converter"],
                    "languages": list(LANGUAGES.values()),
                    "models": {
                        name: model_present(name)
                        for name in sorted(ALLOWED_MODELS)
                    },
                },
            )
            return
        self.send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > 2_000_000:
                raise ValueError("Request is too large.")
            payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            path = urlparse(self.path).path
            if path == "/models/download":
                name = str(payload.get("model", "base"))
                load_model(name)
                self.send_json(
                    200,
                    {"ok": True, "model": name, "message": "Model is ready."},
                )
                return
            if not isinstance(payload, dict):
                raise ValueError("Invalid request body.")
            if path == "/convert/mkv-mp4":
                if not hmac.compare_digest(str(payload.get('token','')),CONVERTER_TOKEN):
                    self.send_json(403,{'ok':False,'error':'Reopen the panel to connect to the local converter.'})
                    return
                from converter import convert
                self.send_json(200,convert(payload))
                return
            if path == "/silence/analyze":
                from silence import analyze
                self.send_json(200, analyze(payload))
                return
            if path == "/transcribe":
                self.send_json(200, transcribe(payload))
                return
            self.send_json(404, {"ok": False, "error": "Not found"})
        except Exception as error:
            self.send_json(400, {"ok": False, "error": str(error)})


def main() -> None:
    MODEL_ROOT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    (ROOT / 'converter-token.json').write_text(json.dumps({'token':CONVERTER_TOKEN}),encoding='utf-8')
    server.serve_forever()


if __name__ == "__main__":
    main()
