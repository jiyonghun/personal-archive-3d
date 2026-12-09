"""Offline Docker app for QA. Only mount this module in a fresh test container."""
import json
from pathlib import Path

from server.app import ORIGIN, create_app
from server.archive import Archive
from server.plan import Plan
from test_plan import Provider


class FixturePlan(Plan):
    fail_first_mix = True

    def analyze(self, instructions, data, before_send):
        before_send()
        if "responses" in data:
            result={"grades":[{"id":q["id"],"met":[True]*len(q["criteria"])} for q in data["responses"]]}
        elif "plan" in data:
            questions=[]
            for index,kind in enumerate(data["plan"]):
                source=data["sources"][index%len(data["sources"])]
                line=next(iter(source["lines"]))
                text=source["lines"][line]
                item={"type":kind,"prompt":f"{index+1}번 발췌문에 기록된 내용은 무엇인가요?",
                      "source":source["source"],"line":line,"explanation":"저장된 원문의 표시된 줄에서 확인할 수 있습니다."}
                if kind=="choice":
                    item.update(choices=[text,"자료에 없는 항목 A","자료에 없는 항목 B","자료에 없는 항목 C"],answerIndex=1)
                else:
                    item["answer"]=text
                    if kind=="essay":
                        item["criteria"]=["원문 사실","근거 설명"]
                questions.append(item)
            if len(data["counts"])==3 and self.fail_first_mix:
                questions[6]["line"]=9999
                self.fail_first_mix=False
            result={"questions":questions}
        else:
            line=data["sources"][0]
            result={"claims":[{"source":line["source"],"quote":line["text"],"text":line["text"]}]}
        return {"text":json.dumps(result,ensure_ascii=False),"model":"QA 고정 응답"}


def app():
    return create_app(FixturePlan(Path("/auth"),Provider(),ORIGIN),Archive(Path("/data/library.sqlite3")))
