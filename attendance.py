"""Infer attendance only from explicit statements or participant interaction."""
import re
from collections import Counter

ABSENT = re.compile(
    r"\b(?:the |this )?(?:candidate|student|applicant) (?:is absent|was absent|did not (?:join|attend|show up)|didn't (?:join|attend|show up)|never joined|has not joined|hasn't joined|is a no[- ]show)\b|"
    r"\bmark(?:ing|ed)? (?:the |this )?(?:candidate|student|them|him|her) (?:as )?absent\b|"
    r"(?:candidate|student|कैंडिडेट|छात्र).{0,12}(?:join nahi (?:kiya|hua)|नहीं (?:आया|आई|जुड़ा)|अनुपस्थित|जॉइन नहीं किया)", re.I)
RESCHEDULE = re.compile(
    r"(?:we (?:will|need to|have to)|we'll|let's|i will|i'll) reschedule (?:this|the|your|our|it)\b|"
    r"(?:interview|session|slot) (?:is|has been|will be) rescheduled|"
    r"(?:interview|इंटरव्यू).{0,16}(?:reschedule kar(?:enge|na hoga)|रीशेड्यूल कर(?:ेंगे|ना होगा))",re.I)
PRESENT = re.compile(r"\b(?:the |this )?(?:candidate|student) (?:is present|has joined (?:this|the) (?:interview|session))\b",re.I)
CONDITIONAL = re.compile(r"\b(?:if|unless|yesterday|previous|last time|might|maybe|hypothetically|example|another candidate|other candidate|not absent|not rescheduled)\b|अगर|पिछली",re.I)

def infer_attendance(segments, interviewer):
    def result(status, reason, indices=()):
        return dict(status=status,reason=reason,lines=list(dict.fromkeys(indices)))
    labels={s["speaker"] for s in segments if s["speaker"]}
    counts=Counter(s["speaker"] for s in segments if s["speaker"] and s["speaker"]!=interviewer)
    primary=None
    if counts:
        label,count=counts.most_common(1)[0]
        if len(labels)==2 or (count>=5 and count>=.9*sum(counts.values())):primary=label
    absent, postponed, present, replies = [], [], [], []
    previous=None
    for i,s in enumerate(segments):
        text=s["text"].strip().replace("’","'")
        confidence=s.get("confidence")
        if confidence is not None and (type(confidence) not in (int,float) or not .65<=confidence<=1):
            continue
        if not text:continue
        who=s["speaker"]
        if who and who==interviewer and not CONDITIONAL.search(text) and "?" not in text:
            for pattern,target in [(ABSENT,absent),(RESCHEDULE,postponed),(PRESENT,present)]:
                if pattern.search(text):target.append(i)
        if who and who!=interviewer and previous is not None and interviewer:
            p=segments[previous]
            if p["speaker"]==interviewer and (s.get("untimed") or 0<=s["start"]-p["end"]<=90000 or p["start"]<=s["start"]<=p["end"]):
                if who.lower() in {"student","candidate","applicant"} or (who==primary and who.lower() not in {"proctor","interviewer","observer","examiner"}):
                    if len(re.findall(r'\w',text))>=2:replies.append(i)
        if who:previous=i
    if postponed and not (present or len(replies)>=3):
        return result("Reschedule","Explicit new-slot instruction",postponed)
    if (absent and (present or replies)) or postponed:
        return result("Needs verification","Conflicting attendance evidence",absent+present+postponed+replies[:1])
    if present:return result("Present","Interviewer confirmed attendance",present)
    if absent:return result("Absent","Interviewer reported a no-show",absent)
    if any(segments[i]["speaker"].lower() in {"candidate","student","applicant"} for i in replies) or len(replies)>=2 or any(re.search(r"\b(?:my name is|i got|i scored|my percentile|i studied|my marks)\b|मेरा नाम|मेरे अंक",segments[i]["text"],re.I) for i in replies):
        return result("Present","Candidate replied to interviewer",replies[:2])
    return result("Needs verification","No clear attendance evidence")
