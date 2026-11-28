# Docker 與 production 部署

`Dockerfile` 採用最佳化的多階段分層架構（Stage 1 前端靜態資源打包、Stage 2 後端 Python 虛擬環境獨立依賴建置、Stage 3 極簡生產環境映像），隔離建置環境、有效利用 Docker Layer 快取並縮減最終映像體積。執行中的 FastAPI 應用程式是 `backend.app.main:app`，容器對外提供 port 8000。

## 準備環境

1. 安裝 Docker Engine 與 Docker Compose v2。
2. 在專案根目錄建立 `.env`：

```powershell
copy .env.example .env
```

3. **極簡配置（推薦）**：正式環境最少僅需設定 `PUBLIC_BASE_URL`，其餘皆可在網頁介面動態設定：

```env
PUBLIC_BASE_URL=https://your-domain.example
```

> **自動金鑰生成與安全保存**：若未在 `.env` 指定 `SECRET_KEY` 與 `CREDENTIAL_ENCRYPTION_KEY`，Toolbox 首次啟動時會自動以密碼學安全方式生成兩把獨立金鑰，並安全保存於 `data/.secrets.json`（檔案權限僅限伺服器端讀寫）。

### 首次啟動與初始化精靈 (Setup Wizard)

1. 啟動容器服務：
   ```powershell
   docker compose up -d
   ```
2. 當系統尚未設定 Google OAuth 憑證時，存取首頁會自動導向至 **/setup（初始化設定精靈）**。
3. **安全防護 PIN 碼 (Setup PIN)**：
   - 若透過反向代理或外部域名存取初始化精靈，後端會在容器日誌中印出**一次性 6 位數 Setup PIN**：
     ```powershell
     docker compose logs toolbox | Select-String "SETUP PIN"
     ```
   - 若直接於本機 (`localhost` / `127.0.0.1`) 存取，則自動豁免 PIN 碼驗證。
4. 在初始化精靈網頁中：
   - 複製畫面上提示的 Google Authorized Redirect URI（格式為 `https://your-domain.example/api/v1/auth/callback`）。
   - 貼入 Google Cloud Console 建立的 **Client ID** 與 **Client Secret**。
   - 輸入首位管理者 Google 信箱。
   - 點擊「儲存並啟用系統」，系統立即熱更新（Hot-reload）生效，隨即可使用該 Google 信箱登入控制台。

### 網頁後續維護與管理

- **系統憑證與白名單維護 (`/settings/system`)**：
  登入後可隨時至「帳號與系統設定 -> 系統安全與白名單」新增/刪除授權 Google 登入信箱（內建自我鎖定防護，禁止刪除當前登入者唯一帳號），或隨時更換 Google OAuth 憑證。
- **YouTube 槽位憑證設定 (`/youtube/settings/connections`)**：
  Primary 槽位可直接勾選「沿用系統 Google OAuth 憑證」，或自行輸入專用 Client ID/Secret；Secondary 槽位亦可隨時於網頁介面啟用、自訂標籤與設定專用憑證。

### 傳統環境變數覆寫（完全向下相容）

若偏好傳統以靜態 `.env` 管理所有設定，仍完全支援下列環境變數；若環境變數已設定，將優先採用：

```env
ENVIRONMENT=production
BIND_HOST=0.0.0.0
PORT=8000
HOST_PORT=8000
PUBLIC_BASE_URL=https://your-domain.example
FRONTEND_URL=https://your-domain.example
TRUSTED_HOSTS=your-domain.example
SECRET_KEY=可選，留空則自動生成並保存於data/.secrets.json
CREDENTIAL_ENCRYPTION_KEY=可選，留空則自動生成並保存於data/.secrets.json
ALLOWED_GOOGLE_EMAILS=user1@gmail.com,user2@gmail.com
GOOGLE_CLIENT_ID=xxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=xxx
YOUTUBE_OAUTH_PRIMARY_CLIENT_ID=
YOUTUBE_OAUTH_PRIMARY_CLIENT_SECRET=
YOUTUBE_OAUTH_SECONDARY_ENABLED=false
YOUTUBE_OAUTH_SECONDARY_CLIENT_ID=
YOUTUBE_OAUTH_SECONDARY_CLIENT_SECRET=
YOUTUBE_OAUTH_DEFAULT_SLOT=primary
```

`PUBLIC_BASE_URL` 是 OAuth callback 與 health response 的公開來源。Google Authorized redirect URI 必須逐字設定為：

```text
https://your-domain.example/api/v1/auth/callback
```

`BIND_HOST`、`PORT` 控制應用程式在容器內的監聽位址；Compose 的 `HOST_PORT` 控制主機端 port。Compose 預設只將主機 `127.0.0.1:${HOST_PORT}` 映射到容器 8000，反向代理若位於另一台主機，請將 bind address 改為明確的私有 LAN 位址並以防火牆限制來源。


### 推薦方式：使用 GitHub Container Registry (ghcr.io) 預先建置映像

當代碼推送至 GitHub `main` 分支時，GitHub Actions (`.github/workflows/publish-container.yml`) 會自動建置映像 (`linux/amd64`) 並推送到 `ghcr.io/minhung1126/toolbox`。

伺服器上無須安裝 Node.js 或 Python，直接拉取並啟動：

```powershell
copy .env.example .env
docker compose pull
docker compose up -d
docker compose ps
docker compose logs -f toolbox
```

- 預設會拉取 `ghcr.io/minhung1126/toolbox:latest`。
- 若欲鎖定特定版號（例如 `v1.0.1`）或 Commit SHA，可直接在 `.env` 設定 `IMAGE_NAME=ghcr.io/minhung1126/toolbox:v1.0.1`。
- 若伺服器已運行 Watchtower，可配置自動偵測 `ghcr.io` 更新並無縫重啟。

### 替代方式：從本機原始碼自建映像 (Local Build)

若在本機開發階段欲直接從原始碼編譯映像：

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
docker compose ps
docker compose logs -f toolbox
```

> **注意**：若要在 GitHub Actions 中自動回寫 Git Tag，請確認 GitHub 倉庫設定 `Settings -> Actions -> General -> Workflow permissions` 設定為 **Read and write permissions**。

`docker compose config` 需要先存在 `.env`，也可用來確認 interpolation 與 volume 路徑。Compose 使用 `./data:/app/data` 保存執行期資料。

## 前端快取與版本驗證

FastAPI 會對首頁及其他 HTML 回傳：

```text
Cache-Control: no-store, max-age=0, must-revalidate
```

Vite 產生的 `/assets/*-<hash>.js` 與 `/assets/*-<hash>.css` 則回傳一年 immutable 快取。若前方使用 Cloudflare 或其他 CDN，請確認 Browser Cache TTL 沒有覆寫 origin 的 HTML header，也不要對首頁套用一年 immutable 規則；不需要使用 `Clear-Site-Data`。

部署後至少確認：

```powershell
$base = "https://your-domain.example"
(Invoke-WebRequest "$base/" -UseBasicParsing).Headers['Cache-Control']
$html = (Invoke-WebRequest "$base/" -UseBasicParsing).Content
$assets = [regex]::Matches($html, '/assets/[^"'']+\.(?:js|css)') | ForEach-Object Value | Sort-Object -Unique
foreach ($asset in $assets) {
  $response = Invoke-WebRequest "$base$asset" -UseBasicParsing
  "$asset :: $($response.StatusCode) :: $($response.Headers['Content-Type']) :: $($response.Headers['Cache-Control'])"
}
```

`APP_COMMIT_SHA` 會同時傳給 backend runtime 與 frontend builder 的 `VITE_APP_COMMIT_SHA`；health API 的 `commit_sha` 可用來辨識前後端版本是否一致。部署策略必須保留至少前一版 hashed assets，直到所有可能仍在使用舊 HTML 的分頁都能自然失效；若使用 Docker image 直接替換，請由 CDN 或共享靜態資產儲存保留舊版 `/assets/*`。HTML 的 `no-store` 只能避免新的 HTML 被重複使用，不能補回已被刪除的舊 JS/CSS。

## 健康檢查與資料保存

- Health endpoint：`/api/v1/health`。部署後可確認 HTTP 200 與 JSON 的 `ready` 為 `true`；若 plugin 初始化失敗，response 會列出非敏感的 `tools` 狀態並將 readiness 設為 `false`。
- OAuth callback：`/api/v1/auth/callback`。
- `data/` 包含加密憑證、session、帳號工作狀態、runtime 設定與兩個 YouTube 配額 ledger。服務重建或搬遷時必須保留整個 volume。
- 容器預設以 `root` 進入 `backend.app.docker_entrypoint`，於啟動階段自動將 `/app/data`（或 `TOOLBOX_DATA_DIR`）內非符號連結檔案與目錄的擁有權調整為非特權使用者 `app`（`10001:10001`）後再永久降權執行 `uvicorn`，讓先前版本以 `root` 建立的 `./data/.secrets.json` 等檔案可直接升級。若您以 `--user` 或 Compose `user:` 直接指定非 `root` UID 啟動，請先於主機端確保 `./data` 可由該 UID/GID 讀寫（例如 `chown -R 10001:10001 ./data`）。
- 不要提交 `.env`、`data/` 或任何 client secret。修改 `.env` 後要重新建立或重啟容器。
- 正式環境若遇到 `409 stale_preview`，請讓使用者重新讀取並確認完整預覽；不要在 proxy 或 client 層自動重送寫入請求。
- API 錯誤的公開格式固定為 `detail.code`、`detail.message`、`detail.retryable`、`detail.field_errors`；不要把 provider 原始錯誤 body 寫入 response 或 log。


## 停機、資料隔離與回退驗收


`TOOLBOX_DATA_DIR` 可指定資料根目錄；未設定仍是專案 `data/`（容器 `/app/data`），原 JSON 格式與檔名保持相容。pytest 會自行使用暫存目錄並阻擋第三方網路；正式啟動時不要把測試暫存路徑放進 `.env`。

回退演練必須使用隔離環境及資料副本：

1. 記錄目前與前一版的完整 image SHA，先停止測試環境的寫入，備份整個 data volume，保留同一組加密主密鑰。
2. 以本版啟動副本，確認 health、舊 notes／帳號設定可讀，以及 fake provider 的上傳狀態；中斷上傳後重啟，確認未再次呼叫 provider。
3. 將 `.env` 的 `IMAGE_NAME` 設為前一版 SHA，執行 `docker compose pull` 及 `docker compose up -d`，確認資料可讀、深層網址可直接載入、登入與靜態資源正常。
4. 比對新版本寫入的 JSON 與前一版 reader；若 reader 不相容，先停機並使用演練前備份，不能只回退 image。
5. 將實際使用的 SHA、資料相容結果與中斷工作核對結果記入交付紀錄。此處提供操作規程，不代表已完成真實部署演練。


## YouTube 背景發布的部署界線

目前只支援 Linux Docker 的單一 uvicorn process／單副本，不可加 `--workers` 或多容器共享 queue。runner 由 lifespan 啟停，使用 `operations.sqlite3` 與同目錄 `.runner.lock` 保留執行擁有權；重複 runner 啟動會拒絕。維持現有 data volume 與 Compose 45 秒 graceful stop 設定。

前後端須一起更新，讓 cleanup v2 與 202/polling 契約匹配。上線前以 SQLite backup API 留存一致備份並驗證遷移；不刪 data 或重建空庫。舊清理 token 失效後要求重新預覽。瀏覽器草稿 key 不變，舊 pending 可按 request ID 或唯一 stage 恢復。

重啟只復原進度與核對能力，不續送未知寫入。回退時先停新受理、等待或核對現有作業，保留新 journal／reconciler／cleanup-only 安全修正，再回退 UI 或 runner；舊 binary 不保證讀 schema v2，舊清理程式亦會恢復公開副作用。外部已寫入後不得用舊 DB 覆蓋新證據。本次實作未自動部署或以真實帳號演練。
