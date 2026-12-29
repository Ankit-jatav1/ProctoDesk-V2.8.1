import unittest
import auto_qc
import qc

class Auto(unittest.TestCase):
    def run_check(self,phrases,speaker="Interviewer"):
        data=[{"start":i*60000,"end":i*60000+1000,"text":t,"speaker":speaker} for i,t in enumerate(phrases)]
        r=auto_qc.analyse(qc.normalize({"sentences":data}))
        return {c["id"]:c.get("auto") for c in r["rows"]}
    def test_time(self):
        checks=self.run_check(["Share your screen."])
        self.assertEqual(checks["screen5"],"Yes")
        self.assertEqual(checks["screen"],"Review")
        self.assertEqual(checks["room"],"Review")
    def test_unclear_role(self):
        self.assertEqual(self.run_check(["Show your rough paper"],None)["paper"],"Review")
    def test_cues(self):
        self.assertEqual(self.run_check(["Solve the next question"]*4)["question_count"],"Yes")
    def test_no_visual(self):
        self.assertIsNone(self.run_check(["Turn on your camera"])["candidate_camera"])
    def test_infer(self):
        self.assertEqual(self.run_check(["Please show your rough paper","Please share entire screen","Please join from your phone"],"A")["dual"],"Yes")
