# 문득

문득은 기억나는 단어로 파일, 메모, 카카오톡 대화에서 원문을 다시 찾는 개인용 자료함입니다. 자료를 3D 공간과 목록에서 탐색할 수 있습니다.

## 주요 기능

- 여러 형식의 자료를 검색하고 PDF 쪽, 채팅 메시지, 표의 셀 등 일치한 원문 위치를 엽니다.
- **바뀐 안내**는 같은 일정의 확정된 변경을 찾아 이전 시간·장소·마감일과 새 값을 비교합니다.
- **자료 마스터**는 선택한 자료로 객관식·단답식·서술형 문제를 만들고 문항별 근거로 이동합니다.
- **내 취향 실험**은 이미지 쌍을 비교한 선택을 모아 작업의 선호 기준을 정리합니다.

## 내 PC에서 실행

Docker Desktop 또는 Docker Engine과 Compose가 필요합니다. 저장소 루트에서 다음 명령을 실행합니다.

```sh
docker compose up -d --build --wait
```

브라우저에서 [문득 열기](http://127.0.0.1:8080/)를 누르고 화면을 아래로 내려 자료함으로 들어갑니다. **자료 넣기**에서 파일을 선택하거나 **메모 작성**으로 시작할 수 있습니다. 기본 포트가 사용 중이면 `ARCHIVE_PORT=8081 docker compose up -d --build --wait`로 실행한 후 `http://127.0.0.1:8081/`을 엽니다.

서비스를 멈출 때는 `docker compose down`을 실행합니다. 자료는 Compose의 `archive_data` 볼륨에 저장됩니다. `docker compose down -v`는 자료와 연결 정보를 저장한 볼륨도 삭제합니다.

## 기술 구성과 데이터 처리

| 구성 | 기술과 역할 |
| --- | --- |
| 브라우저 | HTML, CSS, JavaScript. Three.js로 3D 자료 지도를 표시합니다. |
| 로컬 서버 | Python, FastAPI. 파일 처리, 원문 검색, 변경 안내 비교를 수행합니다. |
| 로컬 저장소 | SQLite. 원본, 메모, 편집본, 검색 색인과 처리 기록을 보관합니다. |
| 실행 환경 | Docker Compose. 웹 서버와 슬라이드 렌더러를 실행합니다. |

기본 실행 주소는 같은 PC에서만 연결되는 루프백 주소입니다. 파일 저장과 검색은 ChatGPT 계정 연결 없이 사용할 수 있습니다. AI 요약·이미지 판독·퀴즈 출제는 연결한 ChatGPT 구독을 사용하며, 앱에서 전송을 허용한 자료를 해당 처리에 보냅니다.

## 테스트

서버 테스트는 테스트 자료만 마운트하고 네트워크를 차단한 컨테이너에서 실행합니다. GitHub Actions도 같은 방식으로 실행합니다.

```sh
docker compose build web
docker run --rm --network none -v "$PWD/tests:/app/tests:ro" \
  mundeuk-public:web python -m unittest discover -s tests
```

브라우저 회귀 테스트는 실행 중인 로컬 문득과 Node.js 22를 사용합니다.

```sh
npm ci
npx playwright install chromium
npm test
```

포트를 바꿨다면 `ARCHIVE_TEST_URL`에 해당 주소를 지정합니다.

## 라이선스 및 출처

문득 프로젝트 코드의 재사용 라이선스는 별도로 부여하지 않았습니다. 포함된 서드파티 파일에는 각 파일의 라이선스가 적용됩니다.

- [Three.js 및 OrbitControls 고지](web/vendor/THREE-LICENSE.txt)
- [카카오톡 공개 예제의 MIT 라이선스](tests/fixtures/kakaotalk/LICENSE.sample.txt)와 [원본 예제](https://github.com/verycosy/kakaotalk-chat-parser/blob/9dfe8321808fcfd56f025d7c82a5a79a516cea5f/examples/sample.txt)
