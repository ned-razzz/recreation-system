# Recreation System

## 구성

`recreation_service`는 독립 실행되는 FastAPI 서비스 컴포넌트다. 서비스 의존성과 로컬 가상환경은 컴포넌트 디렉터리 안에서 관리한다.

```text
src/
  recreation_service/
    .venv/
    requirements.txt
    main.py
  recreation_db/
    recreation.sqlite3
  operator_gui/
  user_gui/
```

`operator_gui`와 `user_gui`는 별도 프론트엔드 빌드 없이 `recreation_service`가 정적 파일로 제공한다.
세션, 참가자, 팀, 퀴즈, 점수, 결과 데이터는 `src/recreation_db/recreation.sqlite3`에 SQLite로 저장한다.
생성된 SQLite 파일은 런타임 데이터이므로 git에는 포함하지 않는다.

## 설치

```bash
cd src/recreation_service
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

## 로컬 브라우저 실행

```bash
cd src/recreation_service
RECREATION_OPERATOR_TOKEN='nedrazzz' \
  .venv/bin/python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

- 운영자 화면: `http://127.0.0.1:8000/operator`

운영자 화면을 처음 열면 `RECREATION_OPERATOR_TOKEN` 값을 묻는다. 기본 토큰은
`nedrazzz`이며, 환경 변수로 다른 값을 지정할 수 있다. 주소에
`/operator?token=...`을 사용하면 해당 토큰을 브라우저에 저장할 수도 있다.
- 참가자 접속 안내: `http://127.0.0.1:8000/connect`
- 참가자 화면: `http://127.0.0.1:8000/user`

## 같은 Wi-Fi 스마트폰 접속

스마트폰에서 접속하려면 서버를 `127.0.0.1`이 아니라 `0.0.0.0`으로 실행해야 한다. `0.0.0.0`은 PC의 모든 네트워크 인터페이스에서 접속을 받겠다는 의미다.

```bash
cd src/recreation_service
RECREATION_OPERATOR_TOKEN='nedrazzz' \
  .venv/bin/python -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

1. PC와 스마트폰을 같은 Wi-Fi에 연결한다.
2. PC에서 `http://127.0.0.1:8000/connect`를 연다.
3. `참가자 접속` 화면에 표시된 주소 또는 QR 코드로 스마트폰에서 접속한다.
4. 스마트폰에서 닉네임과 실명을 입력하면 운영자 화면의 참가자 목록에 바로 표시된다.

접속이 안 되면 다음을 확인한다.

- 스마트폰이 게스트 Wi-Fi에 연결되어 있지 않은지 확인한다.
- 공유기의 AP isolation 또는 client isolation 설정이 꺼져 있는지 확인한다.
- PC 방화벽에서 TCP `8000` 포트가 허용되어 있는지 확인한다.
- `Address already in use`가 나오면 이미 `8000` 포트를 쓰는 서버를 종료하거나 `--port 8001`처럼 다른 포트를 사용한다.

## 외부 발표 PPT 연동 API

발표 PPT는 참가자 접속 주소와 QR 이미지를 HTTP로 조회할 수 있다.
조회 API는 외부 발표 화면에서 호출할 수 있도록 `GET` 요청에 대해 CORS를 허용한다.

```text
GET /api/presentation/participant-access
```

응답 예시:

```json
{
  "type": "participant_access",
  "participant_url": "http://192.168.0.36:8000/user",
  "qr_code_url": "http://127.0.0.1:8000/api/presentation/participant-access/qr.png",
  "connect_page_url": "http://127.0.0.1:8000/connect"
}
```

QR 이미지를 바로 첨부해야 하는 경우 다음 PNG URL을 사용한다.

```text
GET /api/presentation/participant-access/qr.png
```

발표 PPT는 진행 상태와 결과 데이터를 다음 API로 조회할 수 있다.

```text
GET /api/presentation/state
```

응답에는 참가자 수, 팀 배정, 정답 기회 대상자, 개인/팀 점수, 순위, 우승 팀 후보, MVP 후보와 확정 MVP가 포함된다.

## 발표 PPT PDF 변환

`src/recreation_ppt` HTML 슬라이드는 `python3`와 로컬 Chrome/Chromium을 사용해 16:9 PDF로 변환할 수 있다.

```bash
scripts/export_recreation_ppt_pdf.sh --output "Recreation Games.pdf"
```

기본 출력 파일명은 `recreation_ppt.pdf`다. PDF 변환 시 슬라이드는 기본적으로 `1920x1080` 화면 기준으로 렌더링한 뒤 16:9 PDF 페이지에 맞춰 축소한다. 실제 발표 화면 기준 해상도를 바꾸려면 다음 옵션을 사용한다.

```bash
scripts/export_recreation_ppt_pdf.sh \
  --slide-width-px 1920 \
  --slide-height-px 1080 \
  --output "Recreation Games.pdf"
```
