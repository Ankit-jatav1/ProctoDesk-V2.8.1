import unittest
import auto_qc
import qc

def check(*lines):
    data=[dict(text=t,speaker="Interviewer",start=i*5000,end=i*5000+4000) for i,t in enumerate(lines)]
    report=auto_qc.analyse(qc.normalize({"sentences":data}))
    return next(c for c in report["rows"] if c["id"]=="paper")

class CalculationPaper(unittest.TestCase):
    def test_documents(self):
        for t in ["Show your 10th mark sheet","Show 12th marksheet on camera","Please show your JEE score card on paper","Show your 12th mark sheet before solving","अपनी बारहवीं की मार्कशीट दिखाओ","Show the question paper","Show your JEE paper"]:
            with self.subTest(t=t):self.assertEqual(check(t)["evidence"],[])
    def test_transcript_regression(self):
        self.assertEqual(check("Have you appeared for JEE Mains?","Show me the worksheet.","Show your 10th mark sheet.")["evidence"],[])
    def test_solving(self):
        for t in ["Show the paper on which you are going to solve the problem","Please show the page where you solved the question","Show your rough sheet","रफ पेपर दिखाओ","Jis paper pe solve kiya wo dikhao","जिस कागज पर हल किया वो दिखाओ"]:
            with self.subTest(t=t):self.assertEqual(check(t)["auto"],"Yes")
    def test_mixed(self):
        r=check("Show your 12th mark sheet","Now show your rough sheet.")
        self.assertEqual([e["time_ms"] for e in r["evidence"]],[5000])
        self.assertEqual(check("Show your JEE scorecard and then show your rough paper.")["auto"],"Yes")
    def test_ambiguous(self):
        self.assertEqual(check("Show your paper.")["auto"],"Review")
    def test_negated(self):
        self.assertEqual(check("Don't show your rough sheet.")["evidence"],[])
