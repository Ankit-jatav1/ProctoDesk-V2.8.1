"""Check the local engine without opening an interview recording."""
import sys
import tempfile
import wave
from importlib.metadata import version

def check_audio():
    from faster_whisper.audio import decode_audio
    with tempfile.TemporaryFile() as f:
        with wave.open(f,"wb") as audio:
            audio.setparams((1,2,16000,0,"NONE","NONE"))
            audio.writeframes(bytes(32000))
        f.seek(0)
        if len(decode_audio(f))!=16000:
            raise RuntimeError("Unexpected decoded sample count")

if __name__=="__main__":
    stage="package installation"
    try:
        print("Python",sys.version.split()[0])
        for pkg in ["av","faster-whisper","ctranslate2","onnxruntime"]:
            print(pkg,version(pkg))
        stage="audio decoding"
        check_audio()
        print("Audio decoding passed.")
        if "--audio-only" not in sys.argv:
            import transcribe
            stage="Base model download or loading"
            print("Loading Base. First use needs internet access.",flush=True)
            transcribe.load_whisper_model("base")
            print("Base model ready.")
    except Exception as exc:
        print("Failed at",stage,type(exc).__name__)
        if "metadata_errors" in str(exc):
            print("Incompatible PyAV. Install requirements-local.txt.")
        else:
            print("Local details (remove private paths or URLs before sharing):",str(exc)[:400])
        sys.exit(1)
