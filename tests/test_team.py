import json
import threading
import time
import unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from fastapi.testclient import TestClient
import app

class Office(unittest.TestCase):
    def setUp(self):
        for key,value in dict(TEAM=True,CODES={i:str(i) for i in range(1,7)},ROSTER=True).items():
            ctx=patch.object(app,key,value)
            ctx.start()
            self.addCleanup(ctx.stop)
        self.client=self.enterContext(TestClient(app.app,base_url="https://office.test"))
        self.demo=json.loads((app.ROOT/"demo.json").read_text(encoding="utf-8"))

    def headers(self,i):
        return {"X-ProctoDesk":"1","Authorization":"Bearer "+str(i)}

    def test_access(self):
        self.assertEqual(self.client.get("/api/demo",headers=self.headers(0)).status_code,401)
        self.assertEqual(self.client.post("/api/analysis",headers={**self.headers(1),"Origin":"https://other.test"}).status_code,403)
        self.assertEqual(self.client.post("/api/transcribe?mode=cloud",headers=self.headers(1)).status_code,403)

    def test_queue(self):
        gate=threading.Event()
        files=[]
        def fake(source,model,notify):
            files.append(source)
            gate.wait(4)
            return self.demo,90000
        def submit(i):
            result=self.client.post("/api/transcribe",headers=self.headers(i),content=b"fake")
            self.assertEqual(result.status_code,202)
            return "/api/jobs/"+result.json()["job"]
        with patch.object(app.transcribe,"local",fake),ThreadPoolExecutor(6) as pool:
            try:
                paths=list(pool.map(submit,range(1,7)))
                self.assertEqual(len(set(paths)),6)
                self.assertEqual(self.client.get(paths[0],headers=self.headers(2)).status_code,404)
                self.assertEqual(self.client.post("/api/transcribe",headers=self.headers(1),content=b"x").status_code,429)
                self.client.delete(paths[0],headers=self.headers(2))
                self.assertEqual(self.client.get(paths[0],headers=self.headers(1)).status_code,200)
            finally:
                gate.set()
            for i,path in enumerate(paths,1):
                for _ in range(100):
                    result=self.client.get(path,headers=self.headers(i)).json()
                    if result["status"]=="done":break
                    time.sleep(.02)
                self.assertIn("report",result)
                self.client.delete(path,headers=self.headers(i))
                self.assertEqual(self.client.get(path,headers=self.headers(i)).status_code,404)
        self.assertTrue(all(f.closed for f in files))
        self.assertFalse(app.jobs)

    def test_roster(self):
        url="/api/completed"
        r=self.client.post(url,headers=self.headers(1),json={"student":"Example","proctor":"Ada","transcript":"ignored"})
        self.assertEqual(r.json()["entries"],[["Example","Ada"]])
        with patch.object(app,"ROSTER",False):
            self.assertEqual(self.client.get(url,headers=self.headers(1)).status_code,403)
        with patch.object(app.time,"monotonic",return_value=time.monotonic()+43201):
            app.clean()
        self.assertFalse(app.names)
