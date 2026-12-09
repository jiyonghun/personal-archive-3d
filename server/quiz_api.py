from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from .library_api import Target


class QuizRequest(BaseModel):
    key: UUID
    scope: list[Target] = Field(min_length=1,max_length=100)
    types: list[Literal["choice","short","essay"]] = Field(min_length=1,max_length=3)
    total: Literal[10,20,30]
    consent: bool


class Submission(BaseModel):
    answers: dict[str,Annotated[str,Field(max_length=4000)]] = Field(max_length=30)
    consent: bool = False


class GenerationRetry(BaseModel):
    generation: int = Field(ge=1)
    consent: bool


def endpoints(quizzes,worker):
    router=APIRouter(prefix="/api/quizzes")

    @router.get("")
    def history(before:int | None=Query(None,ge=1,le=9223372036854775807)):
        rows=quizzes.history(before,101)
        return {"items":rows[:100],"next":rows[99]["cursor"] if len(rows)>100 else None}

    @router.post("",status_code=202)
    def create(data:QuizRequest):
        key=str(data.key)
        quizzes.create(key,[{"id":str(s.id),"revision":s.revision} for s in data.scope],data.types,data.total,data.consent)
        worker.wake.set()
        return {"id":key}

    @router.get("/{key}")
    def get(key:UUID,round: int | None=Query(None,ge=1)):
        return quizzes.get(str(key),round)

    @router.post("/{key}/regenerate",status_code=202)
    def regenerate(key:UUID,data:GenerationRetry):
        quizzes.regenerate(str(key),data.generation,data.consent)
        worker.wake.set()
        return {"id":str(key)}

    @router.post("/{key}/attempts/{number}/submit")
    def submit(key:UUID,number:int,data:Submission):
        quizzes.submit(str(key),number,data.answers,data.consent)
        worker.wake.set()
        return quizzes.get(str(key),number)

    @router.post("/{key}/attempts/{number}/retry")
    def retry(key:UUID,number:int):
        return {"round":quizzes.retry(str(key),number)}

    @router.post("/{key}/attempts/{number}/regrade",status_code=202)
    def regrade(key:UUID,number:int):
        quizzes.regrade(str(key),number)
        worker.wake.set()
        return {"round":number}

    return router
