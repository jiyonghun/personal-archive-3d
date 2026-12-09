"""Read actual fixture pixels in QA without connecting a subscription."""
import json
from io import BytesIO
from pathlib import Path

from PIL import Image
from tesserocr import PSM, PyTessBaseAPI

from server.app import ORIGIN, create_app
from server.archive import Archive
from server.plan import Plan
from test_plan import Provider


class OfflineImagePlan(Plan):
    def read_image(self, pixels, before_send):
        before_send()
        with Image.open(BytesIO(pixels)) as image, PyTessBaseAPI(path="/opt/notice-qa", lang="kor", psm=PSM.SINGLE_BLOCK) as reader:
            reader.SetImage(image)
            result = {"transcription": reader.GetUTF8Text().strip(), "description": ""}
        return {"text": json.dumps(result, ensure_ascii=False), "model": "QA 로컬 이미지 판독"}


def app():
    return create_app(OfflineImagePlan(Path("/auth"), Provider(), ORIGIN), Archive(Path("/data/library.sqlite3")))
