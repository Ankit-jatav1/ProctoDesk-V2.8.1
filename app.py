"""ProctoDesk 2.8.1. Single-process office service with ephemeral job state."""
import asyncio
import hmac
import json
import math
import os
import secrets
import sys
import tempfile
import threading
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from urllib.parse import urlsplit

import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.concurrency import run_in_threadpool

import transcribe
from auto_qc import analyse
from qc import normalize

ROOT = Path(__file__).resolve().parent
LIMIT = 1024**3
TEAM = False
CODES = {}
CLOUD = False
ROSTER = os.getenv("PROCTODESK_ROSTER") == "1"
lock = threading.RLock()
jobs = {}
names = {}
local_pool = ThreadPoolExecutor(1, thread_name_prefix="whisper")
cloud_pool = ThreadPoolExecutor(2, thread_name_prefix="cloud")


def error(message, status=400):
    return JSONResponse({"error":message}, status_code=status)


def clean():
    now = time.monotonic()
    with lock:
        for store in (jobs, names):
            for key in list(store):
                if store[key].get("expires", math.inf) <= now:
                    del store[key]


async def reap():
    while True:
        await asyncio.sleep(15)
        clean()


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(reap())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        with lock:
            for job in jobs.values():
                job["cancelled"] = True
            jobs.clear()
            names.clear()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def guard(request: Request, call_next):
    host = request.headers.get("host","")
    origin = request.headers.get("origin")
    if not TEAM and host.split(":")[0].lower() not in ("localhost","127.0.0.1","testserver"):
        return error("Invalid host.",403)
    if origin and origin != request.url.scheme + "://" + host:
        return error("Use this dashboard directly.",403)
    if request.url.path.startswith("/api/"):
        request.state.user = "local"
        if request.headers.get("x-proctodesk") != "1":
            return error("Use the dashboard.",403)
        if TEAM and request.url.path!="/api/config":
            supplied=request.headers.get("authorization","").encode()
            user=next((u for u,c in CODES.items() if hmac.compare_digest(supplied,("Bearer "+c).encode())),None)
            if not user:
                return error("Enter your current reviewer code.",401)
            request.state.user=user
    response=await call_next(request)
    response.headers.update({"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
        "X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY",
        "Content-Security-Policy":"default-src 'self'; media-src 'self' blob:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"})
    return response


@app.get("/")
def home():
    return FileResponse(ROOT/"static/index.html")


@app.get("/api/config")
def config():
    return {"team":TEAM,"roster":ROSTER,"cloud":not TEAM or CLOUD}


@app.get("/api/me")
def me(request:Request):
    return {"reviewer":request.state.user}


@app.get("/api/demo")
def demo():
    return analyse(normalize(json.loads((ROOT/"demo.json").read_text(encoding="utf-8"))))


async def read(request, limit, dest=None):
    size=0
    buf=bytearray()
    async for chunk in request.stream():
        size+=len(chunk)
        if size>limit:
            raise ValueError
        if dest is None:
            buf.extend(chunk)
        elif chunk:
            await run_in_threadpool(dest.write,chunk)
    if not size:
        raise ValueError
    if dest is None:
        return json.loads(buf)


@app.post("/api/analyse")
async def transcript(request:Request):
    try:
        data=await read(request,25*1024**2)
        duration=data.get("duration_ms")
        if duration is not None and (type(duration) not in (int,float) or not 0<duration<math.inf):
            raise ValueError
        def check():
            return JSONResponse(analyse(normalize(data["transcript"]),data.get("interviewer"),duration))
        return await run_in_threadpool(check)
    except Exception:
        return error("Check transcript formatting, timestamps and the 25 MB limit.")


def worker(job, source, mode, model, key, direct):
    def notify(message):
        with lock:
            if job.get("cancelled"):
                raise InterruptedError
            job.update(status="running",message=message)
    try:
        notify("Processing recording…")
        if mode=="local":
            payload,duration=transcribe.local(source,model,notify)
            if not payload.get("sentences"):
                notify("Checking transcript…")
                raise ValueError("No speech")
        else:
            payload,duration=transcribe.cloud(source,direct,key,notify)
        notify("Checking transcript…")
        result=analyse(normalize(payload),duration_ms=duration)
        with lock:
            job.update(status="done",message="Ready",report=result)
    except Exception as exc:
        if mode != "local":
            message="Cloud transcription failed. Check provider access, credits and media availability."
        elif "metadata_errors" in str(exc):
            message="PyAV version conflict. On the host install av==16.1.0 and faster-whisper==1.2.1, then restart."
        elif isinstance(exc, MemoryError) or "out of memory" in str(exc).lower():
            message="Insufficient memory. Retry with the Base model."
        elif job["message"].startswith("Checking transcript"):
            message="Transcript analysis failed. Check that the recording contains audible speech."
        elif job["message"].startswith("Loading"):
            message="Whisper model failed to load. Run check_whisper.py on the host. First use needs a model download."
        else:
            message="Audio decoding or transcription failed. Check audio and run check_whisper.py on the host."
        with lock:
            job.update(status="error",message=message+" ("+type(exc).__name__+")")
    finally:
        if not direct:
            source.close()
        with lock:
            job["expires"]=time.monotonic()+120


@app.post("/api/transcribe")
async def submit(request:Request,mode:str="local",source:str="file",model:str="small"):
    direct=source=="url"
    if mode not in ("local","cloud") or source not in ("file","url") or (direct and mode!="cloud"):
        return error("Unsupported input.")
    if mode=="local" and model not in ("base","small","medium","large-v3-turbo"):
        return error("Unsupported model.")
    key=None
    if mode=="cloud":
        if request.headers.get("x-cloud-consent")!="yes" or (TEAM and not CLOUD):
            return error("Cloud processing is disabled or approval is missing.",403)
        key=os.getenv("ASSEMBLYAI_API_KEY") if TEAM else request.headers.get("x-assemblyai-key") or os.getenv("ASSEMBLYAI_API_KEY")
        if not key:
            return error("No AssemblyAI key configured.")
    clean()
    owner=request.state.user
    token=secrets.token_urlsafe(24)
    with lock:
        active=[j for j in jobs.values() if j["status"] not in ("done","error")]
        if len(active)>=6 or any(j["owner"]==owner for j in active):
            return error("A job is already active for this reviewer or the six slots are occupied.",429)
        job=jobs[token]=dict(owner=owner,status="uploading",message="Receiving media…")
    file=None
    submitted=False
    try:
        async with asyncio.timeout(900):
            if direct:
                media=(await read(request,16384))["url"].strip()
                link=urlsplit(media)
                if link.scheme!="https" or not link.hostname or link.username or link.password:
                    raise ValueError
            else:
                file=tempfile.TemporaryFile(mode="w+b")
                await read(request,LIMIT,file)
                file.seek(0)
                media=file
        pool=local_pool if mode=="local" else cloud_pool
        with lock:
            job.update(status="queued",message="Queued for "+mode+" transcription…")
            pool.submit(worker,job,media,mode,model,key,direct)
            submitted=True
        return JSONResponse({"job":token},status_code=202)
    except Exception:
        return error("Check the HTTPS link or upload a valid recording up to 1 GiB.")
    finally:
        if not submitted:
            if file is not None:file.close()
            with lock:jobs.pop(token,None)


@app.get("/api/jobs/{token}")
def poll(token:str,request:Request):
    clean()
    with lock:
        j=jobs.get(token)
        if not j or j["owner"]!=request.state.user or j.get("cancelled"):
            return error("Job expired or unavailable.",404)
        return {k:j[k] for k in ("status","message","report") if k in j}


@app.delete("/api/jobs/{token}")
def release(token:str,request:Request):
    with lock:
        j=jobs.get(token)
        if j and j["owner"]==request.state.user:
            j["cancelled"]=True
            if j["status"] in ("done","error"):
                jobs.pop(token,None)
    return {"ok":True}


@app.api_route("/api/completed",methods=["GET","POST"])
async def completed(request:Request):
    if not ROSTER:return error("Completion list disabled.",403)
    clean()
    if request.method=="POST":
        try:
            data=await read(request,2048)
            student,proctor=(data[k].strip() for k in ("student","proctor"))
            if not all(0<len(n)<=100 and n.isprintable() for n in (student,proctor)):raise ValueError
        except Exception:
            return error("Enter both names (up to 100 characters).")
        with lock:
            names[(student,proctor)]={"expires":time.monotonic()+12*3600}
    with lock:return {"entries":list(names)}


@app.get("/{filename}")
def assets(filename:str):
    if filename in ("style.css","app.js"):
        return FileResponse(ROOT/"static"/filename)
    return error("Not found.",404)


if __name__=="__main__":
    TEAM="--team" in sys.argv
    host="127.0.0.1"
    port=int(os.getenv("PROCTODESK_PORT","8765"))
    tls={}
    if TEAM:
        host=os.getenv("PROCTODESK_BIND","")
        cert=os.getenv("PROCTODESK_CERT")
        private=os.getenv("PROCTODESK_KEY")
        if not host or not cert or not private or host in ("0.0.0.0","::"):
            sys.exit("Team mode needs a specific LAN bind address and TLS certificate/key. See README.md.")
        tls=dict(ssl_certfile=cert,ssl_keyfile=private)
        CLOUD=os.getenv("PROCTODESK_ALLOW_CLOUD")=="1" and bool(os.getenv("ASSEMBLYAI_API_KEY"))
        CODES={f"Reviewer {i}":secrets.token_urlsafe(24) for i in range(1,7)}
        print("Private access codes for this run. Distribute one per reviewer privately.")
        for user,code in CODES.items():print(user,code)
    elif "--no-browser" not in sys.argv:
        threading.Timer(1,lambda:webbrowser.open(f"http://127.0.0.1:{port}")).start()
    print("ProctoDesk 2.8.1",host,port,flush=True)
    uvicorn.run(app,host=host,port=port,access_log=False,proxy_headers=False,**tls)
