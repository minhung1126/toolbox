# 瀏覽器與 E2E 驗證

`npm run test:e2e` 執行 provider fake 的功能測試與 390／768／1440 px 響應式版面驗證，使用連接埠 `4173`（可用 `PLAYWRIGHT_PORT` 覆寫），輸出位於 `test-results/e2e`。未安裝 Playwright Chromium 的 Windows 環境可先設定 `$env:PLAYWRIGHT_BROWSER_CHANNEL='msedge'`。本機可用 `--repeat-each=3 --retries=0` 重跑特定案例，保留每輪的失敗資訊。

測試預覽（`vite preview --mode playwright`）停用開發 API 代理。瀏覽器 fixture 在每個情境的 context 內攔截 API 請求，避免導航或關閉頁面時轉送至本機後端。

GitHub Actions 會在 `.github/workflows/validate-container.yml` 中執行 Linux Chromium 功能 E2E（涵蓋 PR 合併至 `main`、手動觸發 `workflow_dispatch`，以及透過 `.github/workflows/publish-container.yml` 進行的發版前檢查）。僅在測試失敗時才會上傳失敗 trace 與截圖 artifact。

`npm run test:benchmark` 按需執行操作量測（單一 worker 逐一執行），並將點擊、設定頁跳轉與耗時寫入 `test-results/benchmarks/**/workflow-metrics.json`。
