# Recreation System

## 로컬 브라우저 실행

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn recreation_service.main:app --app-dir src --reload --host 127.0.0.1 --port 8000
```

- 운영자 화면: `http://127.0.0.1:8000/operator`
- 참가자 화면: `http://127.0.0.1:8000/user`

## 같은 Wi-Fi 스마트폰 접속

스마트폰에서 접속하려면 서버를 `127.0.0.1`이 아니라 `0.0.0.0`으로 실행해야 한다.

```bash
.venv/bin/python -m uvicorn recreation_service.main:app --app-dir src --reload --host 0.0.0.0 --port 8000
```

1. PC와 스마트폰을 같은 Wi-Fi에 연결한다.
2. PC에서 `http://127.0.0.1:8000/operator`를 연다.
3. 운영자 화면의 `참가자 접속` 영역에 표시된 주소 또는 QR 코드로 스마트폰에서 접속한다.
4. 스마트폰에서 닉네임을 입력하면 운영자 화면의 참가자 목록에 바로 표시된다.

접속이 안 되면 다음을 확인한다.

- 스마트폰이 게스트 Wi-Fi에 연결되어 있지 않은지 확인한다.
- 공유기의 AP isolation 또는 client isolation 설정이 꺼져 있는지 확인한다.
- PC 방화벽에서 TCP `8000` 포트가 허용되어 있는지 확인한다.
