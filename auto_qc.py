"""Local transcript-only screening. A negative search is not a verified failure."""
import re
from collections import defaultdict
import qc
from attendance import infer_attendance

def infer(segs):
    labels={s["speaker"] for s in segs if s["speaker"]}
    named=[k for k in labels if k.lower() in ("interviewer","examiner","proctor")]
    if len(named)==1:
        return named[0],"speaker label"
    role=qc.find_role(segs)
    if role and role.lower() not in ("candidate","student"):
        return role,"self-introduction"
    cues=defaultdict(set)
    for index,s in enumerate(segs):
        who=s["speaker"]
        if not who or who.lower() in ("candidate","student"):continue
        t=s["text"]
        if re.search(qc.NEG,t,re.I):continue
        for k,(p,q) in qc.RULES.items():
            if k=="paper" and not qc.paper_request(segs,index)[0]:continue
            if all(re.search(r,t,re.I) for r in (p,q,qc.ASK)):cues[who].add(k)
    ranked=sorted(((len(v),k) for k,v in cues.items()),reverse=True)
    if ranked and ranked[0][0]>=3 and (len(ranked)==1 or ranked[0][0]>=ranked[1][0]+2):
        return ranked[0][1],"request pattern"
    return None,"unresolved"

def analyse(segs,interviewer=None,duration_ms=None):
    role,method=infer(segs) if interviewer is None else (interviewer,"selected")
    if role=="__none__":role=None
    r=qc.analyse(segs,role,duration_ms)
    role=r["interviewer"]
    r["attendance"]=infer_attendance(segs,role)
    r["role_source"]=method
    r["untimed"]=any(s.get("untimed") for s in segs)
    rows={c["id"]:c for c in r["rows"]}
    for c in rows.values():
        if c["kind"]=="verbal":
            if c["result"]=="Yes":c["auto"]="Yes"
            elif c["evidence"] or not role:c["auto"]="Review"
            else:
                c["auto"]="No"
                c["missing"]=True
                c["note"]="No match in the supplied transcript. Not a confirmed omission."
        elif c["kind"]=="duration":
            if duration_ms:c["auto"]=c["result"]
            elif not r["untimed"] and r["last_speech_ms"]>2700000:
                c.update(auto="Yes",note="Speech continues beyond 45 minutes at "+qc.stamp(r["last_speech_ms"]))
            else:c.update(auto="Review",note="Recording duration unavailable.")
    # Distinguish any screen share from an explicit entire-screen instruction.
    requests=[]
    transitions=[]
    for i,s in enumerate(segs):
        if not role or s["speaker"]!=role:continue
        t=s["text"]
        if re.search(qc.NEG,t,re.I) or re.search(r"already|did you|you have shared|have you shared|you shared|i shared|i will|instead of|not allowed|no need",t,re.I):continue
        conf=s.get("confidence")
        weak=conf is not None and (type(conf) not in (int,float) or not .65<=conf<=1)
        if re.search(r"what.{0,18}percentile|tell.{0,24}percentile|percentile.{0,12}(?:kitn|क्या|कितन)|परसेंटाइल.{0,12}कितन",t,re.I):
            prior=any(x["speaker"]==role and re.search(r"\b(?:jee|nta)\b|जेईई",x["text"],re.I) and (not r["untimed"] and s["start"]-x["start"]<=120000 or r["untimed"] and i-j<=6) for j,x in enumerate(segs[:i+1]))
            if rows["jee"]["auto"]!="Yes":
                rows["jee"].update(auto="Yes" if prior and not weak else "Review",missing=False,evidence=[qc.evidence(s)],note="Percentile request with recent JEE or NTA context." if prior and not weak else "Confirm which exam this percentile refers to.")
        if weak:continue
        if re.search(r"\bshare\b.{0,30}\bscreen\b|screen.{0,15}share (?:kar|kij)|स्क्रीन.{0,18}शेयर.{0,10}कर",t,re.I):
            requests.append(qc.evidence(s))
        if re.search(r"\b(first|second|third|fourth|fifth|sixth|next|another|final|last)\s+(?:maths? |academic )?question\b|(?:अगला|पहला|दूसरा|तीसरा|चौथा)\s*(?:सवाल|प्रश्न|क्वेश्चन)",t,re.I) and not re.search(r"repeat|skip|will be|going to|how many|previous|again",t,re.I):
            if not transitions or (i-transitions[-1]>=2 if r["untimed"] else s["start"]-segs[transitions[-1]]["start"]>=30000):
                transitions.append(i)
    r["questions"]=transitions
    q=rows["question_count"]
    q.update(auto="Yes" if len(transitions)>=4 else "Review",evidence=[qc.evidence(segs[i]) for i in transitions],note=f"{len(transitions)} distinct question cues. Estimated from speech, not slide contents.")
    first=next((e for e in requests if e["time_ms"]<=300000),None)
    within="Review" if r["untimed"] or not role else "Yes" if first else "No" if r["last_speech_ms"]>=300000 else "Review"
    early_weak=any(e["time_ms"]<=300000 for e in rows["screen"]["evidence"])
    if within=="No" and early_weak:within="Review"
    r["rows"].append(dict(id="screen5",checkpoint="Screen share requested within first 5 minutes",kind="verbal",result=within,auto=within,missing=within=="No",evidence=requests[:1],note="Any screen share, measured from the recording start."))
    # A fragment cannot establish the absence of a request across an interview.
    enough = len(segs)>=8 and (r["last_speech_ms"]>=300000 if not r["untimed"] else len(segs)>=30)
    for c in r["rows"]:
        if c.get("missing") and (not enough or r["attendance"]["status"]=="Needs verification"):
            c.update(auto="Review",missing=False,note="Insufficient transcript coverage to establish a missing request.")
    return r
