import unittest
from attendance import infer_attendance

class Attendance(unittest.TestCase):
    def check(self,expected,*lines):
        segments=[dict(speaker=who,text=t,start=i*2000,end=i*2000+1000) for i,(who,t) in enumerate(lines)]
        self.assertEqual(infer_attendance(segments,'A')['status'],expected)
    def test_present(self):
        self.check('Present',('A','Your name?'),('Candidate','Nisha'))
    def test_absent(self):
        self.check('Absent',('A','The candidate did not join.'))
    def test_hindi(self):
        self.check('Absent',('A','कैंडिडेट नहीं आया'))
    def test_reschedule(self):
        self.check('Reschedule',('A','We will reschedule this interview.'))
    def test_one_speaker(self):
        self.check('Needs verification',('A','Hello?'),('A','Can you hear me?'))
    def test_conditional(self):
        self.check('Needs verification',('A','If the student is absent, wait five minutes.'))
    def test_conflict(self):
        self.check('Needs verification',('A','The candidate is absent.'),('Candidate','I am here'))
    def test_weak(self):
        self.assertEqual(infer_attendance([dict(speaker='A',text='The candidate is absent',confidence=.22)],'A')['status'],'Needs verification')
    def test_fragment(self):
        import auto_qc,qc
        r=auto_qc.analyse(qc.normalize({"sentences":[dict(speaker='Interviewer',text='Hello?',start=0,end=1300)]}))
        self.assertFalse(any(c.get("auto")=="No" for c in r["rows"]))
