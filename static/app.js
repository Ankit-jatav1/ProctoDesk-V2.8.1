const $ = (id) => document.getElementById(id),
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const time = (m) =>
  report?.untimed
    ? "—"
    : [Math.floor(m / 60000), Math.floor(m / 1000) % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":") +
      "." +
      String(Math.floor(m) % 1000).padStart(3, "0");
let report,
  rows,
  idx,
  decisions,
  dirty = false,
  mediaURL,
  demo;
const options = ["Pending", "Confirmed", "Not asked", "Needs review", "N/A"];
function automatic(c, r = report) {
  if (c.kind === "duration" && ["Yes", "No"].includes(c.result))
    return c.result;
  if (c.kind !== "verbal")
    return c.kind === "score" && c.evidence.length ? "Needs review" : "Manual";
  const e = c.evidence[0];
  if (!e) return "Not detected";
  return c.result === "Yes" && r.interviewer && e.speaker === r.interviewer
    ? "Auto-confirmed"
    : "Needs review";
}
const groups = [
  [
    "Interview conduct",
    "introduction attentive repetition cross question_count sequence timing duration",
  ],
  ["Documents", "jee jee_verify proctoring playback cheating"],
  [
    "Camera and room",
    "interviewer_camera candidate_camera dual camera_request clothes background room screen gadgets desk lighting paper",
  ],
].map(([name, ids]) => [name, ids.split(" ")]);
const spoken =
  "introduction dual camera_request room screen screen5 gadgets jee paper cross question_count duration".split(
    " ",
  );
groups.unshift(["Auto report", spoken]);
const ids = [...new Set(groups.flatMap((g) => g[1]))];
const reviewTab = groups.length;
groups.push(["Needs verification", []]);
function outcomeText(id) {
  return answer(id) || (spoken.includes(id) ? "Review" : "Manual");
}
function isMissing(id) {
  return (
    row(id).missing &&
    (!decisions[id]?.status || decisions[id]?.status === "Pending")
  );
}
function needs(id) {
  return !noSession() && !answer(id);
}
function noSession() {
  return ["Absent", "Reschedule"].includes(fields.Attendance);
}
function flags() {
  if (noSession()) return [];
  const list = ids.filter(flag);
  if (/^[0-2]:/.test(fields.Communication || "")) list.push("Communication");
  if (/^(casual|rushing)$/i.test((fields.Outlook || "").trim()))
    list.push("Outlook");
  return list;
}
const titles = {
  repetition: "Interviewer avoided repeating the same questions",
  question_count:
    "NSAT testing completed or at least four academic questions asked",
  proctoring: "Proctoring completed",
  playback: "Video is not playing",
  cheating: "Candidate cheating confirmed by reviewer",
  timing: "Interview started and ended on time",
  cross: "Interviewer cross-questioned the solution",
  attentive: "Interviewer was attentive",
  jee_verify: "JEE score verified by NTA or QR",
};
const meta = [
  "Candidate name",
  "User ID",

  "Proctor",
  "Proctoring date",
  "Attendance",
];
const scoreGroups = [
  [
    "JEE scores from transcript",
    ["jee_math", "jee_physics", "jee_chemistry", "jee_overall"],
    ["Math", "Physics", "Chem", "Overall"],
  ],
  [
    "Class 12 marks",
    ["12_physics", "12_chemistry", "12_math", "12_pcm", "12_overall"],
    ["Physics", "Chem", "Math", "PCM avg", "Overall %"],
  ],
];
let tab = 0,
  expanded = "",
  fields = {},
  selected = -1,
  approved = "";
function row(id) {
  return (
    report.rows.find((x) => x.id === id) || {
      id,
      checkpoint: titles[id],
      kind: "manual",
      evidence: [],
      result: "Manual",
    }
  );
}
function auto(id) {
  const entry = row(id);
  if (entry.auto) return ["Yes", "No"].includes(entry.auto) ? entry.auto : "";
  const v = automatic(entry);
  return v === "Auto-confirmed" ? "Yes" : ["Yes", "No"].includes(v) ? v : "";
}
function answer(id) {
  if (noSession()) return "N/A";
  return (
    { Confirmed: "Yes", "Not asked": "No", "N/A": "N/A", "Needs review": "" }[
      decisions[id]?.status
    ] ?? auto(id)
  );
}
function flag(id) {
  if (noSession() || isMissing(id) || ["dual", "jee_verify"].includes(id))
    return false;
  return answer(id) === (["cheating", "playback"].includes(id) ? "Yes" : "No");
}
function changed() {
  dirty = true;
  approved = "";
  $("approval").textContent = "Approval stays in this tab.";
  $("notice").textContent = "";
}
function attendanceUnknown() {
  return !fields.Attendance || fields.Attendance === "Needs verification";
}
function attendanceHint() {
  const a = report.attendance;
  const override = report.attendanceOverride;
  const i = a?.lines?.[0];
  const b = $("attendanceHint");
  b.textContent = override
    ? "Reviewer selection"
    : (a?.reason || "Reanalyse for automatic attendance") +
      (i != null && !report.untimed
        ? " · " + time(report.segments[i].start)
        : "");
  b.disabled = override || i == null;
  b.onclick = () => {
    if (i != null) seek(i, report.segments[i].start);
  };
}
function setupFields() {
  if (!fields.Attendance)
    fields.Attendance = report.attendance?.status || "Needs verification";

  $("details").innerHTML =
    meta
      .map(
        (k) =>
          "<label>" +
          k +
          (k === "Attendance"
            ? '<select data-field="Attendance"><option>Needs verification</option><option>Present</option><option>Absent</option><option>Reschedule</option></select>'
            : '<input data-field="' +
              k +
              '" placeholder="Enter ' +
              k.toLowerCase() +
              '" type="' +
              (k === "Proctoring date"
                ? "date"
                : k === "Email"
                  ? "email"
                  : "text") +
              '">') +
          "</label>",
      )
      .join("") + '<button id="open">Open recording</button>';
  $("details").insertAdjacentHTML(
    "beforeend",
    '<button id="attendanceHint"></button>',
  );
  attendanceHint();
  $("open").onclick = () => {
    if (!$("player").src) $("media").click();
    else $("player").scrollIntoView({ block: "center" });
  };
  $("scores").innerHTML =
    scoreGroups
      .map(
        ([title, keys, labels]) =>
          "<h2>" +
          title +
          '</h2><div class="scores">' +
          keys
            .map((key, i) => {
              const c = row(key),
                val = Number.isFinite(parseFloat(c.result))
                  ? String(c.result)
                  : "";
              if (fields[key] == null) fields[key] = val;
              return (
                "<label>" +
                labels[i] +
                '<input inputmode="decimal" placeholder="–" data-field="' +
                key +
                '" title="' +
                esc(c.note) +
                '"></label>'
              );
            })
            .join("") +
          "</div>",
      )
      .join("") +
    "<small>Verify extracted values against the transcript.</small>";
  document.querySelectorAll("[data-field]").forEach((el) => {
    const k = el.dataset.field;
    el.value = fields[k] ?? "";
    el.oninput = () => {
      fields[k] = el.value;
      if (k === "Attendance") {
        report.attendanceOverride =
          fields.Attendance !== report.attendance?.status;
        attendanceHint();
      }
      if (["Communication", "Outlook", "Attendance"].includes(k)) render();
      changed();
    };
  });
}
function openReport(r, sample = false) {
  if (
    !Array.isArray(r?.segments) ||
    !r.segments.length ||
    !Array.isArray(r.rows) ||
    !r.rows.every((c) => c && Array.isArray(c.evidence)) ||
    !r.segments.every(
      (s) => typeof s?.text === "string" && Number.isFinite(s.start),
    )
  )
    throw Error(
      "Choose a saved review JSON. For a transcript, use Analyse transcript.",
    );
  report = r;
  demo = sample || r.sample === true;
  fields = { ...(r.details || {}) };
  $("record").hidden = $("rosterHelp").hidden = !config.roster || demo;
  delete fields.Email;
  delete fields.Week;
  approved = r.approvedAt || "";
  if (demo && !r.details)
    fields = {
      "Candidate name": "Sample Candidate",
      "User ID": "0000",
    };
  decisions = { ...r.review_v2 };
  report.questions = Array.isArray(r.questions)
    ? r.questions.filter((i) => Number.isInteger(i) && r.segments[i])
    : [];
  $("workspace").hidden = false;
  $("intake").hidden = true;
  document.body.classList.add("review");
  $("message").textContent = "";
  setupFields();
  refreshSpeaker();
  render();
  transcript();
  window.scrollTo(0, 0);
  if (approved)
    $("approval").textContent =
      "Approved locally · " + new Date(approved).toLocaleString();
}
function refreshSpeaker() {
  const labels = report.speakers || [];
  $("speaker").innerHTML =
    '<option value="">' +
    (labels.length ? "Select interviewer" : "No speaker labels") +
    "</option>" +
    labels
      .map(
        (x) =>
          '<option value="' +
          esc(x) +
          '">Interviewer ' +
          esc(x) +
          (x === report.suggested_interviewer ? " (suggested)" : "") +
          "</option>",
      )
      .join("");
  $("speaker").value = report.interviewer || "";
  $("speaker").disabled = !labels.length;
  $("speaker").classList.toggle("prompt", !report.interviewer);
}
$("speaker").onchange = async () => {
  const role = $("speaker").value;
  if (
    (ids.some(
      (id) =>
        decisions[id]?.status === "Confirmed" && row(id).kind === "verbal",
    ) ||
      report.questions.length) &&
    !confirm(
      "Recheck spoken decisions and clear question marks for the new speaker?",
    )
  )
    return refreshSpeaker();
  $("workspace").inert = true;
  try {
    const next = await analyse(
      { sentences: report.segments },
      role || "__none__",
      report.duration_ms,
    );
    for (const id of ids)
      if (row(id).kind === "verbal" && decisions[id]?.status === "Confirmed")
        decisions[id].status = "Needs review";
    for (const k of scoreGroups.flatMap((g) => g[1]))
      if (fields[k] === "" || fields[k] === String(row(k).result))
        delete fields[k];
    next.attendanceOverride = report.attendanceOverride;
    if (!next.attendanceOverride) fields.Attendance = next.attendance.status;
    report = next;
    changed();
    setupFields();
    render();
    transcript();
  } catch (e) {
    $("notice").textContent = e.message;
  } finally {
    $("workspace").inert = false;
    refreshSpeaker();
  }
};
function render() {
  if ($("query").value.trim()) transcript();
  groups[reviewTab][1] = spoken.filter(needs);
  const count = ids.filter(answer).length,
    n = flags().length;
  $("done").textContent =
    spoken.filter(answer).length +
    " / " +
    spoken.length +
    " transcript answers";
  if (noSession()) $("done").textContent = fields.Attendance + " · checks N/A";
  $("flags").textContent = noSession()
    ? "No session"
    : n + " red flag" + (n === 1 ? "" : "s");
  $("groups").innerHTML = groups
    .map(
      ([name, keys], i) =>
        '<button data-tab="' +
        i +
        '" aria-pressed="' +
        (i === tab) +
        '">' +
        name +
        " (" +
        (keys.length + (i === reviewTab && attendanceUnknown() ? 1 : 0)) +
        ")</button>",
    )
    .join("");
  $("hint").innerHTML =
    (!report.interviewer && report.speakers?.length
      ? '<button id="choose" class="minor">Select interviewer</button> to run automatic checks. '
      : !report.interviewer
        ? "No speaker labels. Check spoken requests manually. "
        : "") +
    [
      (report.interviewer
        ? "Interviewer " +
          esc(report.interviewer) +
          " · " +
          esc(report.role_source || "selected") +
          ". "
        : "") +
        "No match means no evidence found. It does not count as a red flag. Click a check for evidence.",
      "Select a question to see evidence. You can change any answer.",
      "A request alone does not verify a document.",
      "Spoken requests are checked automatically. Verify visual items in the recording.",
    ][tab];
  if ($("choose"))
    $("choose").onclick = () => {
      $("speaker").scrollIntoView({ block: "center" });
      $("speaker").focus();
    };
  if (tab === reviewTab)
    $("hint").textContent =
      groups[tab][1].length || attendanceUnknown()
        ? "Only uncertain transcript checks appear here."
        : "No uncertain transcript checks remain.";
  if (noSession())
    $("hint").textContent =
      "Checks are N/A while attendance is " + fields.Attendance + ".";
  $("checks").innerHTML = groups[tab][1]
    .map((id) => {
      const c = row(id),
        d = decisions[id] || {},
        a = answer(id),
        bad = flag(id),
        manual = d.status && d.status !== "Pending",
        e = c.evidence[0];
      let note = manual
        ? a === "N/A"
          ? "Not applicable"
          : a
            ? "Changed by reviewer"
            : "Needs review"
        : c.kind === "duration"
          ? c.note
          : a
            ? "Auto-confirmed · " + time(e?.time_ms ?? 0)
            : e
              ? "Review match at " + time(e.time_ms)
              : c.kind === "verbal"
                ? "Not detected · review transcript"
                : "Needs manual check";
      if (!manual && c.auto) {
        const at = e && !report.untimed ? " · " + time(e.time_ms) : "";
        note = c.missing
          ? "No match in transcript" + at
          : c.kind === "duration" || id === "question_count"
            ? c.note
            : c.auto === "Review"
              ? c.note?.startsWith("Insufficient")
                ? c.note
                : "Review · unclear evidence" + at
              : "Yes · transcript" + at;
        if (e && id !== "question_count")
          note +=
            " · “" +
            (e.excerpt || e.text).slice(0, 95) +
            ((e.excerpt || e.text).length > 95 ? "…" : "") +
            "”";
      }
      if (id === "screen" && a === "Yes" && !manual && !report.untimed && e)
        note += e.time_ms <= 300000 ? " · within 5 min" : " · after 5 min";
      if (id === "question_count" && !c.auto)
        note += " · " + report.questions.length + " marked";
      if (noSession()) note = "Not applicable";
      return (
        '<div class="check ' +
        (bad ? "bad" : isMissing(id) ? "missing" : a ? "ok" : "") +
        '"><div><button class="question" data-expand="' +
        id +
        '" aria-expanded="' +
        (expanded === id) +
        '">' +
        esc(titles[id] || c.checkpoint) +
        '</button><span class="note">' +
        (bad ? "Red flag. " : "") +
        esc(note) +
        "</span></div>" +
        ["Yes", "No"]
          .map(
            (v) =>
              '<button class="' +
              v.toLowerCase() +
              '" data-id="' +
              id +
              '" aria-label="' +
              esc(titles[id] || c.checkpoint) +
              " · " +
              v +
              '" aria-pressed="' +
              (a === v) +
              '">' +
              v +
              "</button>",
          )
          .join("") +
        "</div>" +
        (expanded === id ? extra(c, d) : "")
      );
    })
    .join("");
  if (noSession())
    $("checks")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = true));
  if (tab === reviewTab && attendanceUnknown()) {
    $("checks").insertAdjacentHTML(
      "afterbegin",
      '<button id="reviewAttendance">Attendance · Needs verification</button>',
    );
    $("reviewAttendance").onclick = () =>
      document.querySelector('[data-field="Attendance"]').focus();
  }
  $("jump").disabled = !spoken.some(needs) && !attendanceUnknown();
}
function extra(c, d) {
  return (
    '<div class="extra"><small>' +
    esc(c.note || "Review manually.") +
    "</small><br>" +
    c.evidence
      .map(
        (e, i) =>
          '<button data-e="' +
          i +
          '">' +
          time(e.time_ms) +
          " · " +
          esc(e.excerpt || e.text) +
          "</button>",
      )
      .join("") +
    '<div id="citation">' +
    esc(
      report.segments[d.line]?.text || "Select a transcript line to cite it.",
    ) +
    '</div><button data-action="cite">Cite selected line</button><button data-action="reset">Reset answer</button><button data-action="na">N/A</button>' +
    (c.id === "question_count"
      ? '<button data-action="mark">Mark / unmark selected question</button><small>' +
        report.questions.map((i) => time(report.segments[i].start)).join(", ") +
        "</small>"
      : "") +
    '<textarea id="note" placeholder="Reviewer note" aria-label="Reviewer note">' +
    esc(d.note) +
    "</textarea></div>"
  );
}
$("groups").onclick = (e) => {
  if (e.target.dataset.tab != null) {
    tab = +e.target.dataset.tab;
    expanded = "";
    render();
  }
};
$("checks").oninput = (e) => {
  if (e.target.id === "note") {
    (decisions[expanded] ??= {}).note = e.target.value;
    changed();
  }
};
$("checks").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const { expand, id, action } = b.dataset;
  if (expand) {
    expanded = expanded === expand ? "" : expand;
    render();
    return;
  }
  if (b.dataset.e != null) {
    const ev = row(expanded).evidence[+b.dataset.e];
    return seek(
      report.segments.findIndex(
        (s) =>
          s.start === (ev.segment_start_ms ?? ev.time_ms) && s.text === ev.text,
      ),
      ev.time_ms,
    );
  }
  const d = (decisions[id || expanded] ??= {});
  if (id) d.status = b.textContent === "Yes" ? "Confirmed" : "Not asked";
  else if (action === "reset") {
    d.status = "Pending";
    d.line = null;
  } else if (action === "na") d.status = "N/A";
  else {
    if (selected < 0) return alert("Select a transcript line first.");
    if (action === "cite") d.line = selected;
    if (action === "mark") {
      const q = report.questions;
      report.questions = q.includes(selected)
        ? q.filter((i) => i !== selected)
        : [...q, selected].sort((a, b) => a - b);
    }
  }
  changed();
  render();
};
$("jump").onclick = () => {
  if (attendanceUnknown()) {
    document.querySelector('[data-field="Attendance"]').focus();
    return;
  }
  let id = spoken.find((k) => needs(k) && k !== expanded) || spoken.find(needs);
  if (!id) return;
  tab = groups.findIndex((g) => g[1].includes(id));
  expanded = id;
  render();
  document.querySelector(".extra").scrollIntoView({ block: "center" });
};
// Playback follows the media clock. The citation selection stays independent.
const player = $("player"),
  lines = $("lines");
let activeLine = null,
  activeWord = null,
  syncFrame = 0,
  lineNodes = [],
  wordNodes = [];
function timedText(s) {
  let offset = 0,
    html = "";
  for (const [j, w] of (s.words || []).entries()) {
    const token = String(w.text || "").trim();
    if (!token) continue;
    const start = s.text.indexOf(token, offset);
    if (start < 0) continue;
    html +=
      esc(s.text.slice(offset, start)) +
      '<span data-word="' +
      j +
      '">' +
      esc(token) +
      "</span>";
    offset = start + token.length;
  }
  return html + esc(s.text.slice(offset));
}
function reveal(node) {
  const box = lines.getBoundingClientRect(),
    rect = node.getBoundingClientRect();
  if (rect.top < box.top + 4 || rect.bottom > box.bottom - 4)
    lines.scrollTop += rect.top - box.top - (box.height - rect.height) / 2;
}
function latest(items, ms) {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].start <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
function sync(force = false) {
  let i = -1,
    word = null;
  if (
    report &&
    !report.untimed &&
    player.src &&
    player.readyState &&
    !player.ended &&
    !player.error
  ) {
    const ms = player.currentTime * 1000,
      segments = report.segments;
    i = latest(segments, ms);
    const s = segments[i];
    if (s) {
      const end =
        s.end > s.start
          ? s.end
          : (segments[i + 1]?.start ?? player.duration * 1000);
      if (ms >= end) i = -1;
      else if (s.words?.length) {
        const j = latest(s.words, ms);
        if (j >= 0 && ms < s.words[j].end) word = wordNodes[i]?.[j] || null;
      }
    }
  }
  const node = lineNodes[i] || null,
    changed = node !== activeLine,
    wordChanged = word !== activeWord;
  if (changed) {
    activeLine?.removeAttribute("aria-current");
    node?.setAttribute("aria-current", "true");
    activeLine = node;
  }
  if (wordChanged) {
    activeWord?.classList.remove("spoken");
    word?.classList.add("spoken");
    activeWord = word;
  }
  if (
    node &&
    (changed || wordChanged || force) &&
    $("follow").checked &&
    !$("query").value
  ) {
    if (force || changed || node.offsetHeight > lines.clientHeight)
      reveal(word || node);
  }
}
function tick() {
  sync();
  if (!player.paused && !player.ended) syncFrame = requestAnimationFrame(tick);
}
player.addEventListener("play", () => {
  cancelAnimationFrame(syncFrame);
  tick();
});
for (const name of [
  "loadedmetadata",
  "loadeddata",
  "seeking",
  "seeked",
  "timeupdate",
  "pause",
  "ended",
  "emptied",
  "error",
  "ratechange",
]) {
  player.addEventListener(name, () => {
    $("playTools").hidden = !player.src;
    $("speed").value = String(player.playbackRate);
    $("follow").disabled = !!report?.untimed;
    $("syncHelp").textContent = player.error
      ? "Cannot play this recording in this browser."
      : report?.untimed
        ? "Sync needs a timestamped transcript."
        : $("query").value
          ? "Clear search to resume following."
          : "Click a line to jump to it.";
    if (player.paused || player.ended) cancelAnimationFrame(syncFrame);
    sync();
  });
}
$("speed").onchange = () => (player.playbackRate = Number($("speed").value));
$("follow").onchange = () => sync(true);

// Search operates on the loaded transcript only, independent of playback.
const topics = [
  [
    "room",
    "360° / room request",
    /360|३६०|three[ -]sixty|room|थ्री सिक्स्टी|तीन सौ साठ|कमरा|कमरे/i,
  ],
  ["screen", "Entire screen requested", /screen|desktop|स्क्रीन/i],
  [
    "dual",
    "Second device requested",
    /join|phone|mobile|second device|tablet|जॉइन|ज्वाइन|फोन|मोबाइल/i,
  ],
  [
    "jee",
    "JEE score or percentile requested",
    /jee|j\.e\.e|score|percentile|\bnta\b|जेईई|स्कोर|परसेंटाइल/i,
  ],
  ["paper", "Calculation paper requested", /paper|sheet|rough|पेपर|काग[जज़]/i],
  ["camera_request", "Camera requested", /camera|कैमरा/i],
  [
    "gadgets",
    "Gadgets checked verbally",
    /gadget|headphone|earphone|bluetooth|गैजेट|ईयरफोन/i,
  ],
  ["introduction", "Interviewer introduction", /introduc|interviewer/i],
  ["cross", "Solution follow-up", /approach|explain|how did|कैसे/i],
  ["question_count", "Four question cues", /question|सवाल|प्रश्न/i],
];
const aliases = {
  360: /360|३६०|three[ -]sixty|थ्री सिक्स्टी|तीन सौ साठ/giu,
  screen: /screen|स्क्रीन/giu,
  join: /join|जॉइन|ज्वाइन/giu,
  jee: /\bJ[. ]?E[. ]?E\b|जेईई|जे ई ई/giu,
  score: /score|स्कोर/giu,
  paper: /paper|(?:rough|calculation|scratch) (?:sheet|page)|पेपर|कागज़?/giu,
  camera: /camera|कैमरा/giu,
};
function lineVerdict(s, i, key, word) {
  const review = (reason) => ["Needs verification", reason];
  if (!key) return review("No mapped checkpoint");
  if (!report.interviewer || !s.speaker) return review("Speaker unclear");
  if (
    [s.confidence, word?.confidence].some(
      (x) => typeof x === "number" && x < 0.65,
    )
  )
    return review("Low transcription confidence");
  if (s.speaker !== report.interviewer)
    return ["No", "Not an interviewer request"];
  const t = s.text;
  if (
    /\b(?:no need|do not|don['’]t|never|mat karo|nahi kar)\b|मत कर|मत दिखा|नहीं करना/i.test(
      t,
    )
  )
    return ["No", "Negated instruction"];
  if (key === "question_count")
    return review("One mention cannot establish a count");
  const c = row(key);
  const confirmed =
    c.trusted_lines?.includes(i) ||
    (c.auto === "Yes" &&
      c.evidence[0]?.text === s.text &&
      (c.evidence[0].segment_start_ms ?? c.evidence[0].time_ms) === s.start);
  if (confirmed) return ["Yes", "Matched request"];
  if (
    key === "paper" &&
    /marks?[ -]?sheet|score[ -]?card|10th|12th|marks?|certificate|मार्कशीट|अंकपत्र|स्कोर कार्ड/i.test(
      t,
    )
  )
    return ["No", "Academic document, not calculation paper"];
  if (key === "screen" && /share|शेयर/i.test(t))
    return review("Check sharing scope or wording");
  if (key === "jee" && !/\bjee\b|nta\b|जेईई|percentile|परसेंटाइल/i.test(t))
    return review("Score type unclear");
  return review("Mention alone is insufficient");
}
function findHits(q) {
  const topic = topics.find((x) => x[2].test(q));
  const pattern = Object.hasOwn(aliases, q)
    ? aliases[q]
    : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const hits = [];
  report.segments.forEach((s, i) => {
    const matches = Array.from(s.text.matchAll(pattern));
    if (!matches.length) return;
    let offset = 0;
    const tokens = [];
    for (const w of s.words || []) {
      const token = String(w.text || "").trim();
      if (!token) continue;
      const at = s.text.toLowerCase().indexOf(token.toLowerCase(), offset);
      if (at < 0) continue;
      offset = at + token.length;
      tokens.push({ at, end: offset, w });
    }
    for (const m of matches) {
      const word = tokens.find((x) => x.at <= m.index && x.end > m.index)?.w;
      const ms = word?.start ?? s.start;
      const [v, reason] = lineVerdict(s, i, topic?.[0], word);
      const start = Math.max(0, m.index - 80),
        end = m.index + m[0].length;
      const speaker =
        s.speaker && s.speaker === report.interviewer
          ? "Interviewer"
          : s.speaker
            ? "Speaker " + s.speaker
            : "Unknown";
      hits.push(
        '<button class="hit" data-i="' +
          i +
          '" data-ms="' +
          ms +
          '"><span class="hitMeta"><time>' +
          esc(time(ms)) +
          "</time> " +
          esc(speaker) +
          (report.untimed ? " · untimed" : word ? " · word" : " · line") +
          "</span><span>" +
          (start ? "…" : "") +
          esc(s.text.slice(start, m.index)) +
          "<mark>" +
          esc(m[0]) +
          "</mark>" +
          esc(s.text.slice(end, end + 100)) +
          (s.text.length > end + 100 ? "…" : "") +
          '</span><span class="result ' +
          (v === "Yes" ? "pass" : v === "No" ? "fail" : "verify") +
          '">' +
          v +
          " · " +
          reason +
          "</span></button>",
      );
    }
  });
  $("hitSummary").hidden = false;
  $("hitSummary").innerHTML =
    "<strong>" +
    hits.length +
    " " +
    (hits.length === 1 ? "mention" : "mentions") +
    "</strong>" +
    (report.untimed
      ? " · No timestamps"
      : player.src
        ? " · Click to jump"
        : " · Attach recording to jump") +
    (topic
      ? summary(topic[0], topic[1]) +
        (topic[0] === "screen" ? summary("screen5", "Within 5 minutes") : "")
      : "<div>Needs verification · No mapped checkpoint</div>") +
    "<small>Each label below refers to that line only.</small>";
  lines.innerHTML = hits.join("") || "No matching words in this transcript.";
  lines.scrollTop = 0;
  lineNodes = [];
  wordNodes = [];
  sync();
  if (player.src && !report.untimed)
    $("syncHelp").textContent = "Clear search to resume following.";
}
function summary(id, title) {
  const decision = decisions[id]?.status;
  const manual = decision && decision !== "Pending";
  const value = answer(id) || "Needs verification";
  const note = manual
    ? "Reviewer"
    : isMissing(id)
      ? "No matching request found"
      : id === "question_count"
        ? "Estimate"
        : "Transcript";
  return (
    '<button class="summaryLink" data-check="' +
    id +
    '">' +
    title +
    " · <b>" +
    esc(value) +
    "</b> <small>" +
    note +
    "</small></button>"
  );
}
$("hitSummary").onclick = (e) => {
  const b = e.target.closest("[data-check]");
  if (!b) return;
  tab = 0;
  expanded = b.dataset.check;
  render();
  document.querySelector(".extra")?.scrollIntoView({ block: "nearest" });
};
$("keywords").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  $("query").value = b.dataset.q ?? b.textContent;
  transcript();
};
$("query").onkeydown = (e) => {
  if (e.key === "Enter") lines.querySelector(".hit")?.click();
};

function transcript() {
  const q = $("query").value.trim().toLowerCase();
  if (q) return findHits(q);
  $("hitSummary").hidden = true;
  $("lines").innerHTML =
    report.segments
      .map((s, i) =>
        s.text.toLowerCase().includes(q)
          ? '<button data-i="' +
            i +
            '" class="' +
            (selected === i ? "active" : "") +
            '"><time>' +
            time(s.start).split(".")[0] +
            "</time><span><b>" +
            esc(
              s.speaker && s.speaker === report.interviewer
                ? "Interviewer"
                : s.speaker
                  ? "Speaker " + s.speaker
                  : "Unknown",
            ) +
            ":</b> " +
            timedText(s) +
            "</span></button>"
          : "",
      )
      .join("") || "No matches.";
  lineNodes = [];
  wordNodes = [];
  for (const node of lines.querySelectorAll("[data-i]")) {
    const i = Number(node.dataset.i);
    lineNodes[i] = node;
    wordNodes[i] = [];
    for (const word of node.querySelectorAll("[data-word]"))
      wordNodes[i][word.dataset.word] = word;
  }
  if (player.src && !player.error && !report.untimed)
    $("syncHelp").textContent = q
      ? "Clear search to resume following."
      : "Click a line to jump to it.";
  sync(true);
}
function seek(i, t) {
  if (i < 0) return;
  lineNodes[selected]?.classList.remove("active");
  selected = i;
  if ($("query").value) {
    $("query").value = "";
    transcript();
  }
  lineNodes[i]?.classList.add("active");
  if (lineNodes[i]) reveal(lineNodes[i]);
  if (!report.untimed && $("player").src) $("player").currentTime = t / 1000;
}
$("lines").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.classList.contains("hit")) {
    selected = Number(b.dataset.i);
    lines.querySelector(".active")?.classList.remove("active");
    b.classList.add("active");
    if (!report.untimed && player.src)
      player.currentTime = Number(b.dataset.ms) / 1000;
    return;
  }
  seek(+b.dataset.i, report.segments[+b.dataset.i].start);
};
$("query").oninput = transcript;
$("media").onchange = () => {
  const f = $("media").files[0];
  if (f) {
    URL.revokeObjectURL(mediaURL);
    $("player").src = mediaURL = URL.createObjectURL(f);
    $("player").hidden = false;
    $("full").hidden = false;
  }
};
$("full").onclick = () => $("player").requestFullscreen();
$("fresh").onclick = () => {
  if (
    !confirm(
      "Clear this review and return to the start? Copy your results to Excel first.",
    )
  )
    return;
  dirty = false;
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  $("player").pause();
  $("player").removeAttribute("src");
  $("player").load();
  document
    .querySelectorAll("textarea,input:not([type=checkbox])")
    .forEach((el) => (el.value = ""));
  cancelAnimationFrame(syncFrame);
  report = null;
  fields = {};
  decisions = {};
  tab = 0;
  expanded = "";
  selected = -1;
  approved = "";
  demo = false;
  mediaURL = null;
  activeLine = activeWord = null;
  lineNodes = [];
  wordNodes = [];
  for (const id of [
    "lines",
    "checks",
    "scores",
    "details",
    "hint",
    "notice",
    "groups",
    "hitSummary",
    "people",
    "done",
    "flags",
    "syncHelp",
  ])
    $(id).replaceChildren();
  for (const id of ["player", "full", "playTools", "hitSummary", "workspace"])
    $(id).hidden = true;
  $("approval").textContent = "Approval stays in this tab.";
  $("speaker").replaceChildren();
  $("roster").open = false;
  $("consent").checked = false;
  document.querySelectorAll("[data-field]").forEach((el) => (el.value = ""));
  $("intake").hidden = false;
  $("resume").hidden = false;
  document.body.classList.remove("review");
  updateMode();
  window.scrollTo(0, 0);
};
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  try {
    openReport(JSON.parse(await file.text()));
  } catch (e) {
    $("message").textContent = e.message;
  }
  $("file").value = "";
};
function snapshot() {
  return {
    ...report,
    sample: demo,
    details: fields,
    approvedAt: approved,
    review_v2: decisions,
    final_results: Object.fromEntries(ids.map((id) => [id, outcomeText(id)])),
    red_flags: noSession() ? null : flags(),
  };
}
$("save").onclick = () => {
  download("json", JSON.stringify(snapshot(), null, 2));
  dirty = false;
  $("notice").textContent =
    "Review saved. Use Resume review to reopen this JSON.";
};
$("approve").onclick = () => {
  if (attendanceUnknown()) return alert("Verify attendance first.");
  const pending = noSession() ? 0 : ids.filter(needs).length;
  if (pending)
    return alert(
      "Review " +
        pending +
        " unresolved checks first. Choose N/A for items that do not apply.",
    );
  if (!confirm("Mark this review approved in this tab?")) return;
  approved = new Date().toISOString();
  $("approval").textContent = "Approved locally";
  dirty = true;
};
$("transcript").onclick = () =>
  download("json", JSON.stringify({ sentences: report.segments }));
$("export").onclick = () => {
  const data = [
    ["Checkpoint", "Result", "Source", "Red flag", "Time", "Evidence", "Notes"],
    ...ids.map((id) => {
      const c = row(id),
        d = decisions[id] || {},
        manual = d.status && d.status !== "Pending",
        ev = report.segments[d.line] || (!manual ? c.evidence[0] : null);
      return [
        titles[id] || c.checkpoint,
        outcomeText(id),
        noSession()
          ? "No session"
          : manual
            ? "Reviewer"
            : isMissing(id)
              ? "No transcript match"
              : auto(id)
                ? "System"
                : outcomeText(id),
        flag(id) ? "Yes" : "No",
        ev ? time(ev.time_ms ?? ev.start) : "",
        ev?.excerpt || ev?.text,
        d.note || c.note,
      ];
    }),
    [
      "Attendance source",
      report.attendanceOverride
        ? "Reviewer"
        : report.attendance?.reason || "Saved review",
    ],
    ["Red flags", noSession() ? "" : flags().length],
    [
      "Questions marked",
      report.questions.map((i) => time(report.segments[i].start)).join(", "),
    ],
    ["Approved", approved || "Draft"],
    ...Object.entries(fields).map(([k, v]) => [row(k).checkpoint || k, v]),
  ];
  download(
    "csv",
    "\ufeff" +
      data
        .map((r) =>
          r
            .map((x) => {
              const v = String(x ?? "");
              return (
                '"' +
                (/^\s*[=+@-]/.test(v) ? "'" : "") +
                v.replaceAll('"', '""') +
                '"'
              );
            })
            .join(","),
        )
        .join("\r\n"),
  );
};
function download(ext, data) {
  let a = document.createElement("a");
  a.download = (demo ? "sample-" : "") + "review." + ext;
  a.href = URL.createObjectURL(new Blob([data]));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
};

let busy = false,
  mode = "json",
  started;
async function poll(path) {
  for (let n = 0; ; n++) {
    try {
      return await req(path);
    } catch (e) {
      if (n >= 3 || !(e instanceof TypeError)) throw e;
      status("Connection interrupted. Retrying status…");
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** n));
    }
  }
}
function load(r, sample = false, media = null) {
  openReport(r, sample);
  $("record").hidden = $("rosterHelp").hidden = !config.roster || sample;
  $("paste").value = "";
  $("url").value = "";
  $("inputFile").value = "";
  $("consent").checked = false;
  if (media) {
    $("full").hidden = false;
    $("player").src = mediaURL = URL.createObjectURL(media);
    $("player").hidden = false;
  }
}
const fmt = (ms) =>
  Number.isFinite(ms)
    ? String(Math.floor(ms / 60000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
      "." +
      String(Math.floor(ms) % 1000).padStart(3, "0")
    : "—";
function status(t, err = false) {
  $("jobMessage").textContent = t;
  $("jobMessage").className = err ? "error" : "";
}
function setBusy(v) {
  busy = v;
  $("start").setAttribute("aria-busy", v);
  $("file").disabled = v;
  if (v) started = Date.now();
  document
    .querySelectorAll("#intake input,#intake select")
    .forEach((el) => (el.disabled = v));
  $("start").disabled = v;
  $("demo").disabled = v;
  document.querySelectorAll(".tabs button").forEach((b) => (b.disabled = v));
}
async function req(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  headers.set("X-ProctoDesk", "1");
  if (accessCode) headers.set("Authorization", "Bearer " + accessCode);
  const r = await fetch(path, {
    ...opts,
    headers,
    cache: "no-store",
    redirect: "error",
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error || "Request failed.");
  return d;
}
function updateMode() {
  $("method").textContent = {
    json: "Paste a transcript or choose JSON or TXT. Checks run on the ProctoDesk host.",
    local:
      "Whisper runs on the host without API fees. Speaker labels are unavailable. Direct links must allow browser access.",
    cloud:
      "AssemblyAI transcribes recordings online with speaker labels. Usage charges may apply.",
  }[mode];
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  $("browse").textContent = "Browse files";
  status("");

  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.classList.toggle("selected", b.dataset.mode === mode));
  $("cloudOptions").hidden = mode !== "cloud";
  $("mediaSource").hidden = mode === "json";
  $("localOptions").hidden = mode !== "local";
  const url = mode !== "json" && $("source").value === "url";
  $("urlWrap").hidden = !url;
  $("fileWrap").hidden = url;
  $("pasteBox").hidden = mode !== "json";
  $("inputFile").accept =
    mode === "json" ? ".json,.txt" : "audio/*,video/*,.mp4,.mkv,.webm,.m4a";
  $("fileTitle").textContent =
    mode === "json" ? "Choose a transcript" : "Choose a recording";
  $("filename").textContent =
    mode === "json"
      ? "JSON or TXT · speaker labels improve accuracy"
      : "MP4, MP3, WAV, M4A, WebM and more";
  $("start").textContent =
    mode === "json" ? "Analyse transcript" : "Transcribe and analyse";
}
document.querySelectorAll("[data-mode]").forEach(
  (b) =>
    (b.onclick = () => {
      if (mode === b.dataset.mode) return;
      mode = b.dataset.mode;
      $("inputFile").value = "";
      updateMode();
    }),
);
$("source").onchange = updateMode;
$("inputFile").onchange = () => {
  const file = $("inputFile").files[0];
  if (file) $("paste").value = "";
  if (!file) return updateMode();
  $("filename").textContent = file.name;
  $("browse").textContent = "Change file";
  status("");
};
function parseInput(raw) {
  if (/^[{]/.test(raw)) return JSON.parse(raw);
  const sentences = raw
    .split(/\r?\n/)
    .filter((v) => v.trim())
    .map((line) => {
      let text = line.trim(),
        speaker = null,
        start = null;
      for (let n = 0; n < 2; n++) {
        const t = text.match(
          /^\[?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\]?\s*[-–:]?\s*/,
        );
        if (t && start === null) {
          start =
            ((+t[1] || 0) * 3600 + +t[2] * 60 + +t[3]) * 1000 +
            Number((t[4] || "").padEnd(3, "0"));
          text = text.slice(t[0].length);
          continue;
        }
        const label = text.match(
          /^(?:speaker\s+)?(interviewer|candidate|examiner|proctor|student|[a-z0-9]{1,2})\s*[:–-]\s*/i,
        );
        if (label) {
          speaker = label[1].toUpperCase();
          text = text.slice(label[0].length);
        }
      }
      return { text, speaker, start, end: start, untimed: start === null };
    });
  if (sentences.some((s) => s.untimed))
    sentences.forEach((s) => {
      s.start = s.end = 0;
      s.untimed = true;
    });
  return { sentences };
}
async function analyse(data, interviewer = null, duration = null) {
  return req("/api/analyse", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-ProctoDesk": "1" },
    body: JSON.stringify({
      transcript: data,
      interviewer,
      duration_ms: duration,
    }),
  });
}
$("start").onclick = async () => {
  if (busy) return;
  setBusy(true);
  try {
    let file = $("inputFile").files[0];
    status("Preparing…");
    if (mode === "json") {
      const raw = $("paste").value.trim() || (file ? await file.text() : "");
      if (!raw.trim()) throw Error("Paste a transcript or choose a file.");
      const payload = parseInput(raw.trim());
      load(await analyse(payload, null, payload.duration_ms || null));
      status("Transcript analysed.");
      return;
    }
    const url = mode === "cloud" && $("source").value === "url";
    if ($("source").value === "url") {
      let link;
      try {
        link = new URL($("url").value.trim());
      } catch {
        throw Error("Enter a direct HTTPS recording link.");
      }
      if (link.protocol !== "https:" || link.username || link.password)
        throw Error("Use a direct HTTPS media URL.");
      if (mode === "local") {
        status("Reading approved media link…");
        file = await linkMedia(link);
      }
    }
    if (!url && !file) throw Error("Choose an audio or video file.");
    if (mode === "cloud" && !$("consent").checked)
      throw Error("Company approval is required for cloud processing.");
    let headers = {
      "X-ProctoDesk": "1",
      "X-Filename": encodeURIComponent(file?.name || "audio"),
    };
    if (mode === "cloud") {
      headers["X-Cloud-Consent"] = "yes";
      if ($("key").value) headers["X-AssemblyAI-Key"] = $("key").value;
    }
    $("key").value = "";
    const body = url ? JSON.stringify({ url: $("url").value }) : file;
    let r = await req(
      "/api/transcribe?mode=" +
        mode +
        "&source=" +
        (url ? "url" : "file") +
        "&model=" +
        encodeURIComponent($("model").value),
      { method: "POST", headers, body },
    );
    currentJob = "/api/jobs/" + r.job;
    while (true) {
      await new Promise((r) => setTimeout(r, 1400));
      const job = await poll("/api/jobs/" + r.job);
      status(
        job.message +
          " · " +
          Math.floor((Date.now() - started) / 1000) +
          "s elapsed",
      );
      if (job.status === "done") {
        load(job.report, false, url ? null : file);
        break;
      }
      if (job.status === "error") throw Error(job.message);
    }
  } catch (e) {
    status(e.message, true);
  } finally {
    if (currentJob) {
      const path = currentJob;
      currentJob = "";
      req(path, { method: "DELETE" }).catch(() => {});
    }
    setBusy(false);
  }
};
$("demo").onclick = async () => {
  setBusy(true);
  try {
    load(await req("/api/demo"), true);
    status("Synthetic sample loaded. Confirm interviewer B.");
  } catch (e) {
    status(e.message, true);
  } finally {
    setBusy(false);
  }
};
let accessCode = "",
  currentJob = "",
  config = {};
async function linkMedia(link) {
  // Browser enforces CORS. Never forward portal cookies or reviewer credentials.
  let response;
  try {
    response = await fetch(link, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw Error(
      "The link is unavailable or does not permit browser access. Use an approved file or transcript.",
    );
  }
  if (
    !response.ok ||
    !response.body ||
    !/^(audio\/|video\/|application\/octet-stream)/i.test(
      response.headers.get("content-type") || "",
    )
  )
    throw Error("Expected a direct recording, not a login or portal page.");
  const reader = response.body.getReader(),
    parts = [];
  let n = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > 1024 ** 3) {
      await reader.cancel();
      throw Error("Recording exceeds 1 GiB.");
    }
    parts.push(value);
  }
  return new Blob(parts, { type: response.headers.get("content-type") });
}
async function enter() {
  const info = await req("/api/me");
  $("who").textContent =
    (config.team ? info.reviewer + " · Office server" : "Single-user mode") +
    " · Temporary reviews";
  $("access").hidden = true;
  $("intake").hidden = false;
  $("resume").hidden = false;
  $("logout").hidden = !config.team;
  $("keyLabel").hidden = config.team;
  document.querySelector('[data-mode="cloud"]').hidden = !config.cloud;
  $("roster").hidden = !config.roster;
  $("message").textContent = "";
  updateMode();
}
$("logout").onclick = () => {
  accessCode = "";
  location.reload();
};
$("login").onsubmit = async (e) => {
  e.preventDefault();
  accessCode = $("code").value.trim();
  $("code").value = "";
  try {
    await enter();
  } catch (err) {
    accessCode = "";
    $("message").textContent = err.message;
  }
};
$("copy").onclick = async () => {
  const cells = ids.map((id) => outcomeText(id));
  try {
    await navigator.clipboard.writeText(cells.join("\t"));
    $("notice").textContent =
      "Copied " +
      cells.length +
      " answers in CSV checklist order. Paste into a blank Excel row and verify column order.";
  } catch {
    $("notice").textContent =
      "Clipboard unavailable. Use Download CSV or copy individual answers.";
  }
};
async function roster(add) {
  const data = { student: fields["Candidate name"], proctor: fields.Proctor };
  if (add && (!data.student?.trim() || !data.proctor?.trim()))
    return alert("Enter both student and proctor names.");
  if (
    add &&
    !confirm(
      "Mark complete and share these two names with reviewers for up to 12 hours?",
    )
  )
    return;
  try {
    const res = await req(
      "/api/completed",
      add ? { method: "POST", body: JSON.stringify(data) } : {},
    );
    $("people").innerHTML =
      res.entries
        .map(([s, p]) => "<li>" + esc(s) + " — " + esc(p) + "</li>")
        .join("") || "No completed reviews yet.";
    if (add) $("notice").textContent = "Names added. No report saved.";
  } catch (e) {
    alert(e.message);
  }
}
$("roster").ontoggle = () => {
  if ($("roster").open) roster(false);
};
$("refresh").onclick = () => roster(false);
$("record").onclick = () => roster(true);
window.addEventListener("pagehide", () => {
  if (currentJob)
    req(currentJob, { method: "DELETE", keepalive: true }).catch(() => {});
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
req("/api/config")
  .then(async (c) => {
    config = c;
    if (c.team) $("access").hidden = false;
    else await enter();
  })
  .catch((e) => ($("message").textContent = e.message));
