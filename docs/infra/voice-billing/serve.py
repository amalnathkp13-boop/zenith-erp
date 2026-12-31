#!/usr/bin/env python3
"""Serve the official SraVaani ONNX model inside Zenith's network namespace."""

import argparse
import io
import json
import struct
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MODEL = "SraVaani-1.5-int8"
SAMPLE_RATE = 16_000
MAX_SECONDS = 20
MAX_WAVE_BYTES = 44 + SAMPLE_RATE * MAX_SECONDS * 2


def read_recording(data):
    with wave.open(io.BytesIO(data), "rb") as audio:
        if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, SAMPLE_RATE):
            raise ValueError("Expected mono, 16-bit PCM at 16 kHz")
        frames = audio.getnframes()
        samples = audio.readframes(frames)
        if not SAMPLE_RATE // 4 <= frames <= SAMPLE_RATE * MAX_SECONDS or len(samples) != frames * 2:
            raise ValueError(f"Expected a complete recording from 0.25 to {MAX_SECONDS} seconds")
    # Repack the validated samples so the model always sees standard PCM and no extra chunks.
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        output.writeframes(samples)
    buffer.seek(0)
    return buffer


def split_at_pauses(samples, np):
    """Keep each phrase intact while letting long pauses separate reviewed items."""
    frame = SAMPLE_RATE // 50
    frame_count = len(samples) // frame
    if frame_count < 50:
        return [samples]
    windows = samples[:frame_count * frame].reshape(-1, frame)
    rms = np.sqrt(np.mean(windows * windows, axis=1))
    threshold = max(0.004, min(0.035, float(np.percentile(rms, 90)) * 0.10))
    voiced = np.flatnonzero(rms >= threshold)
    boundaries = np.flatnonzero(np.diff(voiced) >= 28) + 1
    groups = np.split(voiced, boundaries)
    # Isolated transients are not enough reason to cut into a neighboring phrase.
    if not len(boundaries) or any(len(group) < 7 for group in groups):
        return [samples]
    return [samples[max(0, (group[0] - 12) * frame):(group[-1] + 13) * frame] for group in groups]


def load_model(model_dir, threads):
    import numpy as np
    import sherpa_onnx

    files = {
        key: model_dir / name
        for key, name in {
            "encoder": "encoder.int8.onnx",
            "decoder": "decoder.int8.onnx",
            "joiner": "joiner.int8.onnx",
            "tokens": "tokens.txt",
        }.items()
    }
    for path in files.values():
        if not path.is_file():
            raise FileNotFoundError(f"Missing SraVaani 1.5 INT8 file: {path.name}")

    recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
        **{key: str(path) for key, path in files.items()},
        model_type="nemo_transducer",
        sample_rate=SAMPLE_RATE,
        feature_dim=128,
        num_threads=threads,
        provider="cpu",
        # A small beam retains short words in mixed-language billing phrases.
        decoding_method="modified_beam_search",
        max_active_paths=4,
        blank_penalty=2.0,
    )

    def transcribe(wav):
        with wave.open(wav, "rb") as recording:
            pcm = recording.readframes(recording.getnframes())
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        phrases = []
        for chunk in split_at_pauses(samples, np):
            stream = recognizer.create_stream()
            stream.accept_waveform(SAMPLE_RATE, chunk)
            recognizer.decode_stream(stream)
            if stream.result.text.strip():
                phrases.append(stream.result.text.strip())
        return "\n".join(phrases)[:900]

    return transcribe


class VoiceHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(5)
        super().setup()

    def log_message(self, _format, *_args):
        # Do not record transcripts, audio, or per-request inputs.
        pass

    def send_json(self, status, body):
        response = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        try:
            self.wfile.write(response)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"model": MODEL, "ready": True})
        else:
            self.send_json(404, {"error": "Unknown route"})

    def do_POST(self):
        if self.path != "/transcribe":
            return self.send_json(404, {"error": "Unknown route"})
        if self.headers.get_content_type() != "audio/wav":
            return self.send_json(415, {"error": "Expected WAV audio"})
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.send_json(411, {"error": "Expected content length"})
        if not 44 <= size <= MAX_WAVE_BYTES:
            return self.send_json(413, {"error": "Recording size outside the allowed range"})
        # Every shop shares this worker. A few recordings wait their turn for up to 10 seconds, and the rest are
        # refused at once, so waiting recordings cannot use up Zenith's web threads.
        if not self.server.places.acquire(blocking=False):
            return self.send_json(503, {"error": "Voice worker busy"})
        try:
            if not self.server.inference_lock.acquire(timeout=10):
                return self.send_json(503, {"error": "Voice worker busy"})
            try:
                self.transcribe_body(size)
            finally:
                self.server.inference_lock.release()
        finally:
            self.server.places.release()

    def transcribe_body(self, size):
        try:
            data = self.rfile.read(size)
            if len(data) != size:
                raise ValueError("Incomplete body")
            recording = read_recording(data)
        except (EOFError, OSError, ValueError, wave.Error, struct.error):
            return self.send_json(400, {"error": "Invalid recording"})
        try:
            transcript = self.server.transcribe(recording)
        except Exception:
            return self.send_json(503, {"error": "Transcription failed"})
        self.send_json(200, {"text": transcript})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--port", type=int, default=18081)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    ThreadingHTTPServer.request_queue_size = 64  # The default of 5 drops connections when many shops speak at once.
    with ThreadingHTTPServer(("127.0.0.1", args.port), VoiceHandler) as server:
        server.inference_lock = threading.Lock()
        server.places = threading.BoundedSemaphore(12)  # One being transcribed and up to 11 waiting.
        server.transcribe = load_model(args.model_dir.resolve(), args.threads)
        # Initialize preprocessing and the encoder before the first cashier recording.
        warmup = io.BytesIO()
        with wave.open(warmup, "wb") as audio:
            audio.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
            audio.writeframes(bytes(SAMPLE_RATE * 2))
        warmup.seek(0)
        server.transcribe(warmup)
        print(f"{MODEL} ready on 127.0.0.1:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
