
"""Optimized transcription backends for ProctoDesk 2.8."""

import os
import json
import time
import tempfile
import urllib.request
import urllib.parse
import urllib.error

from pathlib import Path
from functools import lru_cache


# =========================================================
# LOCAL WHISPER MODEL CACHE
# =========================================================

@lru_cache(maxsize=1)
def load_whisper_model(model):
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise RuntimeError(
            "Local engine not installed. "
            "Run pip install -r requirements-local.txt."
        )

    return WhisperModel(
        model,
        device="cpu",
        compute_type="int8",
        cpu_threads=min(4, os.cpu_count() or 2)
    )


# =========================================================
# LOCAL TRANSCRIPTION
# =========================================================

def local(path, model, notify):

    supported_models = {
        "base",
        "small",
        "medium",
        "large-v3-turbo",
        "large-v3"
    }

    if model not in supported_models:
        raise ValueError("Unsupported model.")

    total_start = time.monotonic()

    notify("Loading multilingual Whisper model...")

    engine = load_whisper_model(model)

    notify(
        "Transcribing Hindi-English audio locally. "
        "Speaker labels are unavailable in local Whisper."
    )

    segs, info = engine.transcribe(
        path,
        task="transcribe",
        language=None,
        multilingual=True,
        word_timestamps=True,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False
    )

    out = []

    for s in segs:

        out.append({
            "text": s.text,
            "start": round(s.start * 1000),
            "end": round(s.end * 1000),
            "words": [
                {
                    "text": w.word,
                    "start": round(w.start * 1000),
                    "end": round(w.end * 1000),
                    "confidence": w.probability
                }
                for w in (s.words or [])
            ]
        })

        if len(out) % 10 == 0:
            notify(
                f"Transcribed through {s.end / 60:.1f} minutes. "
                f"Elapsed: {time.monotonic() - total_start:.1f}s"
            )

    notify(
        f"Local transcription completed in "
        f"{time.monotonic() - total_start:.1f}s."
    )

    duration = (
        round(info.duration * 1000)
        if info.duration else None
    )

    return {"sentences": out}, duration


# =========================================================
# AUDIO EXTRACTION AND COMPRESSION
# =========================================================

def extract_audio(source, destination):

    try:
        import av
    except ImportError:
        raise RuntimeError(
            "PyAV is missing. Run: python -m pip install av"
        )

    with av.open(source) as input_file:

        if not input_file.streams.audio:
            raise RuntimeError(
                "The selected recording contains no audio stream."
            )

        with av.open(
            destination,
            mode="w",
            format="mp3"
        ) as output:

            stream = output.add_stream(
                "libmp3lame",
                rate=16000
            )

            stream.layout = "mono"
            stream.bit_rate = 64000

            resampler = av.AudioResampler(
                format="s16p",
                layout="mono",
                rate=16000
            )

            for frame in input_file.decode(audio=0):

                for audio in resampler.resample(frame):

                    audio.pts = None

                    for packet in stream.encode(audio):
                        output.mux(packet)

            # Flush remaining resampled audio
            for audio in resampler.resample(None):

                audio.pts = None

                for packet in stream.encode(audio):
                    output.mux(packet)

            # Flush encoder
            for packet in stream.encode(None):
                output.mux(packet)

    if not destination.tell():
        raise RuntimeError("Audio extraction failed.")


# =========================================================
# ASSEMBLYAI CLOUD TRANSCRIPTION
# =========================================================

def cloud(source, is_url, key, notify):

    key = (key or os.getenv("ASSEMBLYAI_API_KEY", "")).strip()

    if not key:
        raise ValueError(
            "Set ASSEMBLYAI_API_KEY locally "
            "or provide it in the form."
        )

    base = "https://api.assemblyai.com/v2"

    total_start = time.monotonic()

    extraction_time = 0
    upload_time = 0

    # -----------------------------------------------------
    # API REQUEST HELPER
    # -----------------------------------------------------

    def call(path, body=None, raw=None):

        headers = {
            "Authorization": key
        }

        if body is not None:

            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")

        elif raw is not None:

            headers["Content-Type"] = "application/octet-stream"

            headers["Content-Length"] = str(
                os.fstat(raw.fileno()).st_size
            )

            data = raw

        else:
            data = None

        req = urllib.request.Request(
            base + path,
            data=data,
            headers=headers,
            method="POST" if data is not None else "GET"
        )

        try:

            with urllib.request.urlopen(
                req,
                timeout=180
            ) as response:

                return json.load(response)

        except urllib.error.HTTPError as e:

            raise RuntimeError(
                f"AssemblyAI HTTP {e.code}. "
                "Check API key, credits, media access "
                "and model availability."
            ) from None

        except urllib.error.URLError as e:

            raise RuntimeError(
                f"AssemblyAI connection failed: {e.reason}"
            ) from None

    # -----------------------------------------------------
    # DIRECT MEDIA URL
    # -----------------------------------------------------

    if is_url:

        u = urllib.parse.urlparse(source)

        if (
            u.scheme != "https"
            or not u.hostname
            or u.username
            or u.password
        ):
            raise ValueError(
                "Provide a direct HTTPS recording URL."
            )

        url = source

        notify("Using direct media URL. Local upload skipped.")

    # -----------------------------------------------------
    # LOCAL VIDEO / AUDIO FILE
    # -----------------------------------------------------

    else:

        notify("Extracting audio on the server…")
        with tempfile.TemporaryFile("w+b") as audio:
            start=time.monotonic()
            extract_audio(source,audio)
            extraction_time=time.monotonic()-start
            audio.seek(0)
            notify("Uploading compressed audio to AssemblyAI…")
            start=time.monotonic()
            url=call("/upload",raw=audio)["upload_url"]
            upload_time=time.monotonic()-start

    # -----------------------------------------------------
    # SUBMIT TRANSCRIPTION
    # -----------------------------------------------------

    notify(
        "Submitting Hindi-English transcription "
        "with speaker identification..."
    )

    transcription_start = time.monotonic()

    result = call(
        "/transcript",
        {
            "audio_url": url,
            "speech_models": ["assemblyai-stt-3-7"],
            "language_codes": ["en", "hi"],
            "speaker_labels": True
        }
    )

    job = result["id"]

    notify(f"Transcription submitted.")

    # -----------------------------------------------------
    # MONITOR TRANSCRIPTION STATUS
    # -----------------------------------------------------

    deadline = time.monotonic() + 3600

    while time.monotonic() < deadline:

        result = call(
            "/transcript/" +
            urllib.parse.quote(job, safe="")
        )

        status = result.get("status")

        elapsed = time.monotonic() - transcription_start

        if status == "error":

            raise RuntimeError(
                "AssemblyAI transcription failed. "
                f"Job ID: {job}. "
                "Check the provider dashboard."
            )

        if status == "completed":
            break

        notify(
            f"AssemblyAI status: {status} | "
            f"Processing time: {elapsed:.1f}s"
        )

        time.sleep(3)

    else:

        raise RuntimeError(
            f"Transcription timed out. Job ID: {job}. "
            "Check provider dashboard before retrying."
        )

    transcription_time = (
        time.monotonic() - transcription_start
    )

    # -----------------------------------------------------
    # RETRIEVE TIMESTAMPED TRANSCRIPT
    # -----------------------------------------------------

    notify("Retrieving timestamped transcript...")

    payload = {
        "words": result.get("words", [])
    }

    if not payload["words"]:
        raise RuntimeError(
            "Provider returned no timestamped words."
        )

    seconds = result.get("audio_duration")

    duration = (
        round(seconds * 1000)
        if isinstance(seconds, (int, float))
        else None
    )

    total_time = time.monotonic() - total_start

    # -----------------------------------------------------
    # PERFORMANCE REPORT
    # -----------------------------------------------------

    notify(
        f"Completed in {total_time:.1f}s | "
        f"Extraction: {extraction_time:.1f}s | "
        f"Upload: {upload_time:.1f}s | "
        f"Transcription: {transcription_time:.1f}s"
    )

    return payload, duration
