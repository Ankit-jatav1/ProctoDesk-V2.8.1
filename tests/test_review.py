import unittest
from qc import analyse, normalize

def screen(text):
    segments = normalize({"sentences":[{"speaker":"B","text":text,"start":2000,"end":5000}]})
    return next(c for c in analyse(segments,"B")["rows"] if c["id"]=="screen")

class Review(unittest.TestCase):
    def test_negative(self):
        for text in ["Puri screen share mat karo", "पूरी स्क्रीन शेयर मत कीजिए",
                     "Please don’t share your full screen", "I will share my entire screen"]:
            with self.subTest(text=text):
                self.assertEqual(screen(text)["result"], "Pending")

    def test_hinglish_request(self):
        self.assertEqual(screen("Puri screen share karo")["result"], "Yes")

class AutomaticReview(unittest.TestCase):
    def test_weak_or_ambiguous(self):
        for phrase,confidence in [("Please share your entire screen",0.32),
                                  ("Did you share your entire screen?",0.99),
                                  ("Share one tab instead of your entire screen",0.95)]:
            data=normalize({"sentences":[dict(speaker="B",start=0,end=2000,text=phrase,confidence=confidence)]})
            row=next(c for c in analyse(data,"B")["rows"] if c["id"]=="screen")
            self.assertEqual(row["result"],"Pending")
            self.assertTrue(row["evidence"])
