<div align="left">
  <a href="README.md">🇬🇧 English README</a>
</div>

<div dir="rtl">

# RailCore v2.0 🚆🚦

**پلتفرم متن‌باز اینترلاکینگ الکترونیکی حیاتی (Vital IXL)، موتور طراحی خودکار علائم (Auto-Signaling CAD)، نقشه ملی مرکز کنترل ترافیک (OCC)، شبیه‌ساز تعاملی CTC و مدیریت ترافیک ریلی مبتنی بر هوش مصنوعی و یادگیری تقویتی ایمن (AI/Safe-RL)**

<div dir="ltr" align="center">

[![CI](https://github.com/raminfathi/railcore/actions/workflows/ci.yml/badge.svg)](https://github.com/raminfathi/railcore/actions)
![Release](https://img.shields.io/badge/Release-v2.0.0-10B981)
![Go](https://img.shields.io/badge/Vital_IXL-Go_1.22_(Zero_Deps)-00ADD8?logo=go)
![Python](https://img.shields.io/badge/AI_&_Safe--RL-FastAPI_+_OR--Tools_+_NumPy-3776AB?logo=python)
![React](https://img.shields.io/badge/CTC_HMI-React_+_TypeScript_+_SVG-61DAFB?logo=react)
![railML](https://img.shields.io/badge/Standard-railML_3.2_&_UIC-f59e0b)
![Bilingual](https://img.shields.io/badge/UI-English_LTR_|_Persian_RTL-6366f1)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

> توسعه‌یافته توسط **رامین فتحی** (کارشناسی ارشد مهندسی کنترل و علائم راه‌آهن، دانشگاه علم و صنعت ایران — IUST) به‌عنوان هسته زیرساخت، اینترلاکینگ و اعزام هوشمند قطار در **اکوسیستم ریلی (Rail Ecosystem)**، در کنار پروژه‌های [**RailGuard Pro**](https://github.com/raminfathi) (بازرسی سیستم ترمز قطارهای باری) و [**RailSight**](https://github.com/raminfathi) (دستیار راننده ADAS و نمایشگر کابین ETCS DMI).

---

## تصاویر محیط زنده پلتفرم

### ۱. اینترلاکینگ الکترونیکی حیاتی، سیگنال‌های چندنمودی ABS و نمایشگر کابین ETCS DMI
![پنل تعاملی CTC و نمایشگر کابین ETCS DMI در RailCore](docs/screenshots/01-ctc-mimic-live.png)

### ۲. مرکز کنترل ملی (OCC) — نقشه شبکه راه‌آهن ایران (بارگذاری زنده کریدورها)
![نقشه شبکه ملی راه‌آهن ایران](docs/screenshots/02-iran-national-map.png)

### ۳. کمینه‌سازی تأخیر با OR-Tools CP-SAT و مقایسه نمودار ماری (قبل و بعد)
![بهینه‌سازی OR-Tools CP-SAT و نمودار ماری](docs/screenshots/03-ai-cpsat-marey.png)

### ۴. آزمایشگاه هوش مصنوعی و Safe-RL (بنچمارک سه‌گانه، رانندگی بهینه ATO و اسیلوسکوپ موتور سوزن)
![بنچمارک Safe-RL، رانندگی بهینه ATO و عیب‌یابی هوشمند موتور سوزن](docs/screenshots/04-safe-rl-ai-lab.png)

---

## معماری سیستم — جداسازی اکید لایه حیاتی (Vital) و غیرحیاتی (Non-Vital)

در مهندسی علائم و کنترل ریلی واقعی، نه دیسپچر انسانی در مرکز CTC و نه عامل هوش مصنوعی/یادگیری تقویتی، هیچ‌کدام نمی‌توانند مستقیماً به سوزن‌ها، چراغ‌های سیگنال یا راه‌بندهای تقاطع هم‌سطح فرمان دهند. هر دو تنها **درخواست‌های غیرحیاتی (Non-Vital)** را به **هسته قطعی و حیاتی اینترلاکینگ (Vital IXL Core با زبان Go)** ارسال می‌کنند؛ این هسته به‌صورت مستقل تمامی قیود ایمنی را بررسی کرده و در صورت نقض قوانین، عملیات ناایمن را همراه با کد خطای ساختاریافته رد می‌کند.

<div dir="ltr">

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                       NON-VITAL LAYER (UI & AI)                         │
│  CTC Multi-Workspace HMI (React/TS)  │  AI TMS & Safe-RL Lab (Python)   │
│  • Interactive SVG NX Mimic + Zoom   │  • NetworkX Auto-Signaling CAD   │
│  • Iran National OCC Corridor Map    │  • UIC SBD & Operational Headway │
│  • Station & Fleet Live Manager      │  • OR-Tools CP-SAT Rescheduler   │
│  • Marey Graph + ETCS Cab DMI        │  • Safe-RL Policy (Action-Mask)  │
│  • Black-Box Time-Travel Replay      │  • ATO Eco-Driving & Point AI    │
│  • Bilingual English LTR / Persian   │  • railML 3.2 & DMI/Brake Bridge │
└──────────────────┬───────────────────┴─────────────────┬────────────────┘
                   │ REST + WebSocket (5 Hz)             │ REST
═══════════════════╪══════════ VITAL BOUNDARY ═══════════╪═════════════════
                   ▼                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               VITAL & REAL-TIME CORE (Go — Zero External Deps)          │
│  • Geographical-to-Tabular Control Table Compiler (Geo -> Table + CSV)  │
│  • 5-Step Route Setting FSM (Calling->Checking->Setting->Lock->Signal)  │
│  • 3/4-Aspect Cascading (R / Y / YY / G) + ABS/APB Block Signals        │
│  • Flank Protection (P1 Escape Point / P2 Red Signal), Overlap, Feather │
│  • Interlocked Level Crossings, Route Queuing, Approach Lock (60s), SRR │
│  • Single-Track Direction Lock (Zero Head-On Collisions) + Hot-Reload   │
│  • Train Kinematics, ARS, SPAD -> ATP Emergency Brake, NDJSON Black-Box │
└─────────────────────────────────────────────────────────────────────────┘
```

</div>

---

## قابلیت‌های کلیدی

### ۱. اینترلاکینگ الکترونیکی حیاتی و کامپایلر جغرافیایی به جدولی (`services/ixl-core` — Go)
- **تولید خودکار جدول کنترل (Control Table):** پیمایش گراف هر ایستگاه یا کریدور برای تولید خودکار مسیرهای اصلی (`MAIN`)، دعوت (`CALLING_ON`) و مانوری (`SHUNT`) همراه با **حفاظت جانبی اولویت ۱ (سوزن‌های فرار/جانبی)**، **حفاظت جانبی اولویت ۲ (قفل سیگنال‌ها روی قرمز)**، **اورلپ (Overlap)**، **معافیت اورلپ در مسیرهای عبوری (Through-Route)**، **تقاطع‌های هم‌سطح اینترلاک‌شده**، گروه‌های **آزادسازی بخش‌به‌بخش مسیر (SRR)** و ماتریس کامل **مسیرهای متعارض (Conflicting Routes)**.
- **علائم ۳‌نمودی و ۴‌نمودی + ABS/APB:** تغییر زنده بین حالت‌های `THREE_ASPECT` و `FOUR_ASPECT (زرد دوبل)` به همراه سیگنال‌های بلوک خودکار سه‌بخشی (`ABS`) و قفل جهتی خودکار خطوط تک‌خطه (`APB`).
- **ایمنی حیاتی و قطعی (Deterministic Vital Safety):** اعمال قفل جهتی تک‌خطه با تضمین صفر برخورد شاخ‌به‌شاخ، قفل اشغال خط (Track Locking برای جلوگیری از تغییر وضعیت سوزن زیر قطار)، خطاهای ایمن در شکست (Fail-Safe) برای مدار راه‌آهن، سوزن و تقاطع هم‌سطح، قفل تقرب ۶۰ ثانیه‌ای (Approach Locking)، نگهداری مسیر (Route Holding)، صف‌بندی مسیرها (Route Queuing/Stacking) و **اعمال ترمز اضطراری ATP در صورت عبور از چراغ قرمز (SPAD)** در محدوده اورلپ.
- **بارگذاری زنده بدون ری‌استارت (Hot-Reload) و جعبه سیاه (Black-Box):** بارگذاری پویا و لحظه‌ای ایستگاه‌ها و کریدورهای تازه طراحی‌شده، ایجاد و حذف زنده قطارها، خروجی جدول کنترل با فرمت `.csv` آماده برای اکسل، و ثبت رویدادها در قالب `.jsonl` جهت **بازپخش زمانی حوادث (Incident Time-Travel Replay)**.

### ۲. موتور طراحی خودکار علائم (Auto-Signaling CAD) و رجیستری ملی OCC (`services/ai-tms` — Python / NetworkX)
- **طراحی خودکار علائم ریلی:** تبدیل نقشه‌های خام چندایستگاهی به کریدورهای `railcore-ml` و استاندارد `railML 3.2` XML با جانمایی خودکار سیگنال‌های `HOME`، `EXIT`، `SHUNT`، `BUFFER`، `BLOCK_BOUNDARY`، `AUTO_BLOCK` و تقاطع‌های هم‌سطح اینترلاک‌شده.
- **موتور محاسبه مسافت ترمز UIC و سرفاصله عملیاتی:** پیاده‌سازی فرمول‌های سینماتیکی و UIC مسافت ترمز خدماتی (SBD) برای قطارهای مسافری و باری (با در نظر گرفتن درصد وزن ترمز $\lambda$ و شیب خط $i$)، فاصله دید راهبر (`10 s`)، ارتقای خودکار مدار راه‌آهن DC با طول بیش از `1000 m` به **محورشمار (`AXLE_COUNTER`)**، و ضرایب سرفاصله عملیاتی (`+66%` برای خطوط اصلی و `+33%` برای مترو).
- **نقشه شبکه ملی راه‌آهن ایران:** نقشه کلان و تعاملی OCC شامل ۵ کریدور واقعی راه‌آهن ایران (**سمنان–دامغان–شاهرود**، **قم–اراک–اندیمشک**، **بافق–سیرجان–بندرعباس**، **کاشان–بادرود–اصفهان با سرعت ۱۶۰ کیلومتر بر ساعت و علائم ۴‌نمودی** و **قزوین–زنجان–تبریز**) با قابلیت بارگذاری زنده با یک کلیک در CTC.

### ۳. مدیریت ترافیک هوشمند و آزمایشگاه تحقیقاتی Safe-RL (`services/ai-tms` — OR-Tools + NumPy)
- **زمان‌بند مجدد سراسری با OR-Tools CP-SAT:** مدل‌سازی زمان بلوک در خطوط تک‌خطه (`NoOverlap`) و تخصیص سکو/خط ایستگاهی (`OptionalIntervalVar` برای خط اصلی M1 در برابر خط فرعی L2) برای کمینه‌سازی تأخیر وزن‌دار شبکه، نمایش مقایسه **قبل (FIFO) در برابر بعد (CP-SAT)** روی نمودار ماری و ارسال فرمان‌های تأییدشده به هسته Vital IXL.
- **دیسپچر یادگیری تقویتی ایمن (Safe-RL Policy Gradient):** محیط MDP کریدور تک‌خطه مشابه Gymnasium محافظت‌شده با **سپر ایمنی Action-Masking حیاتی (با `0` برخورد)**. قابلیت آموزش زنده تحت اختلالات تصادفی و اجرای **بنچمارک مونت‌کارلوی سه‌گانه (`FIFO` در برابر `Safe-RL` در برابر `OR-Tools CP-SAT`)**.
- **رانندگی بهینه موج سبز (ATO Green-Wave Eco-Driving):** شبیه‌سازی فیزیک مقاومت حرکتی دیویس (Davis) برای بهینه‌سازی رانندگی چهارفازی (**شتاب‌گیری ← کروز ← سیر بدون قوه/Coasting ← ترمز**) به منظور کاهش مصرف انرژی کشش (`kWh`) و انتشار `CO₂` بدون ایجاد تأخیر اضافی.
- **هوش مصنوعی نگهداری پیشگویانه موتور سوزن (Point Machine Predictive Maintenance):** بازتولید منحنی جریان ۵‌فازی موتور سه‌فاز ۳۸۰ ولت (حالت سالم، خشکی صفحات لغزش، مانع بین تیغه و ریل، فرسودگی سیم‌پیچ موتور) به همراه محاسبه Z-score ناهنجاری، شاخص سلامت (`0–100`) و عمر مفید باقی‌مانده (`RUL`).

### ۴. داشبورد دو‌زبانه و چندفضایی CTC (`web/ctc-dashboard` — React + TypeScript + SVG)
- فضاهای کاری تمام‌صفحه اختصاصی: **نمای کلی OCC**، **نقشه ملی ایران**، **آزمایشگاه AI و Safe-RL**، **طراح ایستگاه و ناوگان**، **پنل میمیک تمام‌صفحه (با بزرگ‌نمایی HD برای هر ایستگاه)**، **نمودار ماری و جدول زمانی (با بزرگ‌نمایی زمان/ایستگاه)**، **جدول کنترل** و **بازپخش زمانی جعبه سیاه**.
- رابط کاربری کاملاً دو‌زبانه **انگلیسی (LTR) / فارسی (RTL)** با اصطلاحات تخصصی دقیق مهندسی علائم ریلی و حفظ هندسه مهندسی چپ‌به‌راست (LTR) در تمامی دیاگرام‌های SVG.

---

## راه‌اندازی سریع (Quick Start)

### روش الف: اجرا با یک دستور Docker Compose

<div dir="ltr">

```bash
docker compose up --build
```

</div>

- **داشبورد CTC:** `http://127.0.0.1:5173`
- **سرویس REST و WebSocket هسته Vital IXL (Go):** `http://127.0.0.1:8080/api/v1/state` | `ws://127.0.0.1:8080/ws`
- **مستندات Swagger سرویس AI-TMS و Safe-RL (Python):** `http://127.0.0.1:8000/docs`

### روش ب: اجرای محلی برای توسعه (۳ ترمینال مجزا)

<div dir="ltr">

```bash
# 1. Go Vital IXL Core, Simulator & Black-Box Recorder (Port 8080)
cd services/ixl-core
go test -v ./...
go run ./cmd/railcore-server

# 2. Python Auto-Signaling, OR-Tools CP-SAT & Safe-RL Lab (Port 8000)
cd services/ai-tms
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --host 0.0.0.0 --port 8000

# 3. React + TypeScript Bilingual CTC Dashboard (Port 5173)
cd web/ctc-dashboard
npm install
npm run dev
```

</div>

---

## یکپارچه‌سازی با اکوسیستم ریلی (Railway Ecosystem Integration)

- **پل ارتباطی RailGuard Pro (`POST /api/v1/bridge/railguard-braking`):** تبدیل وزن ترمز بازرسی‌شده قطار باری به درصد ترمز UIC ($\lambda$)، محاسبه مسافت ترمز خدماتی کریدور (SBD) و صدور هشدار محدودیت سرعت در صورت تجاوز SBD از فاصله سیگنال‌ها.
- **پل ارتباطی RailSight (`GET /api/v1/bridge/railsight-etcs-dmi`):** ارسال جریانی و لحظه‌ای بسته‌های سیگنالینگ کابین ETCS / DMI (`permitted_speed_kmh`، `target_speed_kmh`، `distance_to_go_m`، `atp_intervention`) مستقیماً از هسته Vital IXL.
- **خروجی استاندارد railML 3.2 (`GET /api/v1/export/railml`):** دریافت خروجی XML استاندارد `railML 3.2` از کریدورهای طراحی‌شده.

---

## مجموعه آزمون‌ها و راستی‌آزمایی (Verification Suite)

| سرویس | دستور اجرا | پوشش آزمون‌ها |
| :--- | :--- | :--- |
| `services/ixl-core` | `go test -v ./...` (**۱۷ آزمون**) | کامپایل جدول کنترل، عدم برخورد شاخ‌به‌شاخ، قفل اشغال خط، حفاظت جانبی، قفل تقرب ۶۰ ثانیه‌ای، آزادسازی بخش‌به‌بخش (SRR)، علائم ۳/۴‌نمودی ABS، تقاطع هم‌سطح، صف مسیرها، حرکت چندقطاره بدون برخورد، SPAD/ATP، بارگذاری زنده (Hot-Reload) و جعبه سیاه |
| `services/ai-tms` | `pytest -v` (**۱۲ آزمون**) | مسافت ترمز UIC مسافری/باری، مثال حل‌شده سرفاصله دانشگاه علم و صنعت (IUST)، طراحی خودکار علائم با NetworkX، کاتالوگ ۵ کریدور ایران، OR-Tools CP-SAT، بنچمارک سه‌گانه مونت‌کارلو Safe-RL، رانندگی بهینه ATO، هوش مصنوعی ۴ خطای موتور سوزن، railML 3.2 و پل‌های RailGuard/RailSight |
| `web/ctc-dashboard` | `npm run build` | بررسی دقیق نوع‌داده‌های TypeScript و ساخت نسخه نهایی Vite |

---

## مجوز (License)

این پروژه تحت مجوز [MIT License](LICENSE) منتشر شده است — Copyright (c) 2026 **Ramin Fathi**

</div>
