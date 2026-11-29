# 아카이브 · 개인용 3D 자료 검색

파일을 드롭하거나 메모를 작성하고, 기억나는 단어로 원문을 다시 찾는 개인용 웹서비스다. 현재 배포본은 Three.js 기반 HTML 시제품 v1.2다.

**[설계서 읽기](docs/DESIGN.md)** · 현재 화면 동작, 내 ChatGPT 구독 연결 설계, 영속 저장, 경량 헥사고날·의존성 주입, TDD 시험과 릴리스 조건을 담았다.

## 내 PC에서 실행

Docker Desktop 또는 Docker Engine과 Compose가 실행 중인 상태에서 저장소 루트에서 실행한다.

```sh
docker compose up -d --build --wait
```

[로컬 아카이브 열기](http://127.0.0.1:8080) · 상태 확인은 `docker compose ps`, 종료는 `docker compose down`이다. Docker 이미지 태그는 `personal-archive-3d:prototype-1.2`다.

메모 편집과 Markdown 드롭·검색, 처리 현황과 재시도가 동작한다. 추가한 자료는 브라우저 세션에 보관된다. 편집한 내용은 새로고침하기 전에 내려받을 수 있다. 실제 구독 추론과 Docker 볼륨 영속 저장은 설계서 M0–M2의 구현 대상이다.

## 회귀 시험

Node.js 22에서 패키지를 설치한다. Playwright용 Chromium을 사용하거나 이미 설치된 Chrome의 실행 경로를 환경 변수 `CHROME_PATH`에 지정한다.

```sh
npm ci
npx playwright install chromium
npm test
```

테스트는 실행 중인 로컬 컨테이너에 새 브라우저 세션으로 접속한다. 가상 자료로 3D 주제 이동, 한국어 검색, 메모 작성, 정상·실패 파일 혼합 드롭, 같은 파일/교체 파일 재시도, 원본·편집본 다운로드와 모바일 화면을 확인한다. 포트를 변경한 경우 `ARCHIVE_TEST_URL`에 로컬 주소를 지정한다. `python3 tools/build_html.py`는 별도 서버 없이 열 수 있는 `dist/archive.html`을 생성한다.

## Git 작업

개발은 `dev`, 배포는 `main`을 쓴다. 처음 복제하면 `git switch dev` 후 `git config core.hooksPath .githooks`로 로컬의 main 직접 커밋 방지 훅을 활성화한다. 검증한 dev 커밋을 main으로 승격하는 절차는 [설계서 9절](docs/DESIGN.md)에 있다. Three.js와 OrbitControls의 라이선스는 [vendor 고지](web/vendor/THREE-LICENSE.txt)를 따른다.
