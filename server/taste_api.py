from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field

Side=Literal["left","right"]
Coordinate=Annotated[float,Field(ge=0,le=1,allow_inf_nan=False)]


class Photo(BaseModel):
    doc: UUID
    revision: int = Field(ge=1)
    masks: list[tuple[Coordinate,Coordinate,Coordinate,Coordinate]] = Field(default_factory=list,max_length=16)


class Experiment(BaseModel):
    key: UUID
    project: str = Field(min_length=1,max_length=100)
    items: list[Photo] = Field(min_length=3,max_length=100)


class Ballot(BaseModel):
    side: Side


class Basis(BaseModel):
    slots: list[int] = Field(min_length=3,max_length=3)


def endpoints(service):
    router=APIRouter(prefix="/api/taste")

    @router.get("/images")
    def images():
        return {"items":service.images()}

    @router.get("")
    def history():
        return {"items":service.history()}

    @router.post("")
    def create(data:Experiment):
        key=str(data.key)
        service.create(key,data.project,[photo.model_dump(mode="json") for photo in data.items])
        return service.get(key)

    @router.get("/{key}")
    def get(key:UUID):
        return service.get(str(key))

    @router.get("/{key}/rounds/{number}/{side}.jpg")
    def picture(key:UUID,number:int,side:Side):
        return Response(service.picture(str(key),number,side),media_type="image/jpeg")

    @router.put("/{key}/rounds/{number}")
    def vote(key:UUID,number:int,data:Ballot):
        service.vote(str(key),number,data.side)
        return service.get(str(key))

    @router.put("/{key}/basis")
    def save(key:UUID,data:Basis):
        service.save(str(key),data.slots)
        return service.get(str(key))

    return router
