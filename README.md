# iPaper Planner — 線上手帳產生器

**Company website / 公司網站:** [iPapershop](https://ipapershop.com.tw) — built by iPaper®, Taichung, Taiwan (24.183177, 120.647252). / 由台灣台中 iPaper® 製作（店面 GPS：24.183177, 120.647252）。

![banner](banner.png)


**Trademark / 商標:** iPaper® is a registered trademark in Taiwan. Code and content may be reused under their license; the iPaper® name and logo may not be used to imply origin or endorsement. / iPaper® 為台灣註冊商標；程式與內容可依其授權再利用，但不得使用 iPaper® 名稱或標誌冒充來源或背書。

**Keywords / 關鍵字:** planner inserts, journal, notebook, printable PDF, Filofax, Traveler's Notebook, A5, B6, A6, binding gutter, bleed, stationery, paper, Taiwan / 手帳內頁、手帳產生器、活頁紙、筆記本、列印 PDF、裝訂邊、出血、文具、紙品、台灣

[English](#english) | 正體中文

純瀏覽器手帳內頁產生器，不上傳檔案、不靠 Adobe Acrobat，輸出單頁順序 PDF（1:1 實際尺寸，列印選 100%，不要 Fit to page）。

線上版：https://imposing.ipaper.workers.dev/

## 概念

手帳應該先照自己要裝的尺寸做，再談通用。先選成品尺寸與裝訂邊，預覽所見即所得，輸出 PDF 每一頁就是那個尺寸，之後自己拼版、裁切、裝訂。

## 功能（v0.2.17）

- 尺寸圖形卡：A5／B6／A6／TN／自訂 50–300mm，直式／橫式切換，模板跟著尺寸重排不拉伸。
- 裝訂邊 Binding gutter：左翻／右翻／上翻／無裝訂，內側總邊距 3–10mm（留空依頁數自動 5／7／10mm），奇偶頁鏡像。
- 出血 Bleed：每邊預設 1.5mm（寬高總共各加 3mm），PDF 寫 MediaBox／BleedBox／TrimBox，版面內縮就是能編輯範圍，預留印刷跑位約 1mm。
- 版本：年版（年曆＋12 月曆＋365／366 日頁）／月版／週版／日版；天數預設 7 天，天數填幾天就產生幾頁，日期逐日遞增。
- 檢查表：年版 365 小格一月一排共 12 排，月版一排，週版 7 格；點日期打勾檢查、填生日／備註，生日印進月曆格、週曆欄與日頁，年／月／週共用同一份資料（存瀏覽器本機，不上傳）。
- 一日一頁模板（可打字編輯）：日／週／月三種，標題、待辦、備忘可打中文；3.7mm 方格、24 小時時間軸、待辦勾選（橫式行高實體 7mm）、小月曆、月相、月分圓形色標；元素可開關。
- 字型同源：中英各 3 套 OFL 字型放 `public/fonts/` 按需載入，Web Worker 非同步產 PDF 顯示進度；PDF 純黑 CMYK、底格母版複用、字型完整嵌入不缺字。
- SVG 分層匯出：Grid／Text 兩圖層、活字，給 Illustrator 編輯；印刷走 PDF，編輯走 SVG。

## 製作方法（仿製說明）

1. 單一 `index.html` 做界面與預覽，`pdf.worker.js` 在 Web Worker 裡用 pdf-lib 產 PDF，主執行緒只顯示進度。
2. 所有尺寸以 mm 為基準，PDF pt = mm × 72 / 25.4；頁面尺寸＝成品＋出血，TrimBox 內縮出血量。
3. 預覽與 PDF 用同一基準座標等比縮放，文字、圓、勾選框等比不拉伸，3.7mm 方格保持實體尺寸，所見即所得。
4. 字型放同源 `public/fonts/`（思源黑體、思源宋體、芫荽楷體、Inter、EB Garamond、IBM Plex Mono，皆 OFL，請自行下載放入，repo 不附字型檔），fetch 後快取，中文自動鎖繁中字型。
5. 部署：任何靜態主機皆可；線上版用 Cloudflare Workers 免費版，Worker 同源路由 `/fonts/<檔名>.ttf` 供檔（部署腳本與帳號設定不公開，請用自己的）。
6. 模板元素只參照功能規格自己重畫（見 REFERENCE-TEMPLATES.md），不複製他人引言、假日或版權內容。

## 限制

未實機列印裝訂驗證；出血區是空白邊，圖案不延伸進出血；月相為近似計算；一週第一天（週日／週一）可選功能進行中。

## 授權

MIT，見 LICENSE。字型各自 OFL 授權。

---

## English

A browser-only planner insert generator. No uploads, no Adobe Acrobat. Exports single-page-order PDFs at exact 1:1 size (print at 100%, never Fit to page).

Live: https://imposing.ipaper.workers.dev/

### Concept

Make the planner for the size you actually bind first, then generalize. Pick the finished size and binding gutter, preview WYSIWYG, export pages at exactly that size, then impose, trim and bind yourself.

### Features (v0.2.17)

- Size cards A5 / B6 / A6 / TN / custom 50–300 mm, portrait/landscape, templates reflow without stretching.
- Binding gutter: left / right / top / none, inner margin 3–10 mm (auto 5/7/10 mm by page count), odd/even mirroring.
- Bleed: 1.5 mm per side by default (+3 mm total), MediaBox/BleedBox/TrimBox written; the inset area is the editable area, allowing ~1 mm print drift.
- Editions: yearly (year view + 12 months + 365/366 daily pages) / monthly / weekly / daily; days default 7, N days = N pages, dates increment daily.
- Checklists: yearly 365 cells in 12 rows, monthly one row, weekly 7 cells; tap to check, add birthdays/notes printed into calendars and daily pages, shared across editions, stored locally only.
- Editable daily template (day/week/month): type title, todos, memo in Chinese; 3.7 mm grid, 24h timeline, todo checkboxes (7 mm rows in landscape), mini calendar, moon phase, circular month marker; elements toggleable.
- Same-origin OFL fonts in `public/fonts/`, loaded on demand; PDF generated in a Web Worker with progress; pure-black CMYK, shared grid masters, fonts fully embedded.
- Layered SVG export (Grid/Text, live text) for Illustrator; PDF for print, SVG for editing.

### How to build your own

1. One `index.html` for UI/preview, `pdf.worker.js` builds PDFs with pdf-lib in a Web Worker.
2. Millimetres everywhere; PDF pt = mm × 72 / 25.4; page = trim + bleed, TrimBox inset by bleed.
3. Preview and PDF share one coordinate system, scaled uniformly; text/circles/checkboxes never stretch; 3.7 mm grid stays physical.
4. Put OFL fonts in `public/fonts/` yourself (Noto Sans TC, Noto Serif TC, Iansui, Inter, EB Garamond, IBM Plex Mono; not bundled in this repo), fetch and cache, Chinese text locks to a TC font.
5. Deploy on any static host; the live site uses Cloudflare Workers free tier serving `/fonts/*.ttf` same-origin (deploy scripts and account config are not published; use your own).
6. Template elements are redrawn from functional specs only (see REFERENCE-TEMPLATES.md); no copied quotes, holidays or copyrighted content.

### Limits

Not yet verified with physical printing/binding; bleed area is blank margin; moon phase is approximate; week-start (Sunday/Monday) option in progress.

### License

MIT, see LICENSE. Fonts under their own OFL licenses.
