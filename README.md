# ProctoDesk 2.8.1 | Six-reviewer pilot

Start with the synthetic demo. This package does not publish a site or change the office network. Use an approved company host. Keep the existing version in another folder.

## Try on one Windows laptop

Use Python 3.11–3.13 (64-bit). Extract the ZIP and open the folder containing app.py in VS Code. In PowerShell run the following for the free transcript-only pilot. It does not install an audio engine.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-server.txt
.\.venv\Scripts\python.exe app.py
```

Open http://127.0.0.1:8765 on that computer. Try sample interview. Stop using Ctrl+C. If another version uses that port, set $env:PROCTODESK_PORT="8770" first. For local Whisper or cloud file compression, install the full dependencies on the host before starting. Running setup_local.bat also installs these.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Whisper downloads weights on first use. Start with Base on a slower CPU. Keep one model selected across reviewers to avoid repeated loads. Local Whisper is free of per-minute service fees and has no speaker diarization here. Use speaker-labelled transcripts to get the most automatic checks. Browser playback of compatible attached recordings is available even in transcript-only mode. Local Whisper uses the host computer, not each employee's computer.

## Office host setup for IT

Use the same installation on one managed Windows computer with a stable LAN address, adequate disk for temporary media and a trusted TLS certificate for its internal DNS name. Keep the private key outside this folder under restricted OS permissions. Allow the port only from the approved office subnet and corporate VPN. Check Wi-Fi client isolation, internal DNS, VPN routes and host sleep settings. No public port forwarding. This pilot uses temporary reviewer codes, not company SSO. It has no external security audit.

Example PowerShell settings follow. Replace the example IP and paths with IT-provided values. The cert must be a PEM certificate chain and the key a matching PEM private key. All reviewer browsers must trust the issuing CA. Do not bypass browser certificate warnings.

```powershell
$env:PROCTODESK_BIND="192.168.1.50"
$env:PROCTODESK_CERT="C:\CompanyTLS\proctodesk-chain.pem"
$env:PROCTODESK_KEY="C:\CompanyTLS\proctodesk.key"
$env:PROCTODESK_PORT="8765"
.\.venv\Scripts\python.exe app.py --team
```

Distribute the matching internal HTTPS link (for example https://proctodesk.office.example:8765) and one different code per person through an approved private channel. Keep the host console private. Restarting rotates all six codes. Stop and restart to revoke access. Codes work as bearer credentials and can be reused until restart. Sign out clears this tab's credential. Use a fresh tab on shared machines. No installations on reviewer laptops. Run only one process with the provided command. Do not start multiple workers or change solo mode to listen on the network.

## Review and transfer

1. Paste one turn per line, e.g. "00:02 Interviewer: Please share your entire screen." Import TXT or JSON with sentences, utterances or words and times in milliseconds. For recordings use a file or a direct HTTPS audio/video URL that you have permission to process.
2. Browser link import in Local Whisper mode requires a direct media response, no redirects, no login cookies, and CORS permission for the dashboard. This removes the manual Save As step. The browser still transfers the full recording and sends it to the host. Large recordings can strain slower laptops. No portal scraping, automatic link discovery or support for blob links, login pages and streaming playlists. If unavailable, ask IT for approved transcript exports, a direct signed media link or official integration.
3. Verify the inferred speaker and attendance. Correct either if necessary. Weak or conflicting evidence goes to Needs verification. A No from a missing match means no request found in the available text. It does not establish misconduct. Visual checks still require the reviewer. Question count is an estimate. No office master-sheet mapping or accuracy percentage has been established.
4. Use keyword shortcuts or search. Click a timestamp to seek. Clear search for synchronized highlighting. Untimed text cannot sync. Media from a cloud URL or reopened JSON must be attached separately for playback.
5. Copy answers for Excel copies 26 tab-separated answers in CSV checklist order, without names or scores. Paste first into a blank staging row. Compare the order with your office sheet before transferring answers. The CSV header and first 26 check rows give the order. Copying does not require full approval. Exports are optional local downloads. Clear review removes the working report but keeps the tab signed in. Use Sign out on shared laptops. Clear clipboard history separately if required.

## Retention and cost controls

* No report database. Direct transcript analysis returns data in the request. Uploads use temporary files on the host during upload, queueing and processing, closed when work finishes. Six uploads of up to 1 GiB each may be queued. Allow extra space for audio and model files. Temporary storage is not a guarantee of zero disk writes or secure erasure. An abrupt crash can leave OS artefacts.
* A recording result stays in server memory until the browser releases it after receipt. Unclaimed completed jobs expire after two minutes with a 15-second cleanup interval. Current browser data remains until cleared or closed. Explicit downloads, the clipboard and files supplied by the user remain outside this cleanup. Closing a tab may not immediately stop an ongoing transcription or cloud charge.
* One job per reviewer at a time, up to six active. One CPU Whisper worker and two optional cloud workers. Text checking runs independently. Restarting loses in-progress work. A job token only works with the same team code.
* The optional shared list is OFF by default. Before launch, set $env:PROCTODESK_ROSTER="1" if your organization approves. After a review, use Add names to shift list. Only the entered candidate and proctor names are shared with all signed-in reviewers. Entries expire after 12 hours or restart, whichever comes first. Identical pairs merge. Names are personal data. Keep this off if no retention is allowed.
* Cloud processing is OFF by default in team mode. For approved use only, set PROCTODESK_ALLOW_CLOUD=1 and supply ASSEMBLYAI_API_KEY via a managed environment on the host before launch. Never put secrets in source control. Cloud uploads send audio or the supplied direct URL to AssemblyAI. Its charges, access and retention policies are separate. This app does not delete provider copies. For a no-cloud pilot leave cloud disabled.
* Existing office hardware, network, IT-issued certificate and VPN can avoid extra hosting purchases. Electricity, network, IT and model download costs are not included.

## Verification

Run .\.venv\Scripts\python.exe -m unittest discover -s tests from this folder. The team tests simulate transcription to exercise the queue without using provider credits. Before real interviews, pilot on approved examples with one user and then six. Check audio, timing, reviewer separation, waiting time, Excel column order, accuracy and deletion. No automated visual analysis is included.

## Whisper repair
On the host, stop the server and run these commands from the extracted project directory in PowerShell.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe check_whisper.py
.\.venv\Scripts\python.exe app.py
```

Use setup_local.bat first if this is a fresh folder with no virtual environment. Select Base in the local recording tab for the initial test. The diagnostic checks the actual faster-whisper audio decoder with generated audio and then loads the Base model. It may download the model on first use. Use --audio-only to skip that download.
