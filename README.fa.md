<div align="left">
  <a href="README.md">🇬🇧 English README</a>
</div>

<div dir="rtl">

# RailCore v3.0 🚆🚦

**پلتفرم متن‌باز اینترلاکینگ الکترونیکی حیاتی (Vital IXL)، مرکز بلوک رادیویی ETCS سطح ۲ (RBC)، پل سخت‌افزاری HIL/PLC، موتور طراحی خودکار علائم (Auto-Signaling CAD)، نقشه ملی مرکز کنترل ترافیک (OCC)، شبیه‌ساز تعاملی CTC و مدیریت ترافیک ریلی مبتنی بر شبکه عصبی Safe-RL**

<div dir="ltr" align="center">

[![CI](https://github.com/raminfathi/RailCore/actions/workflows/ci.yml/badge.svg)](https://github.com/raminfathi/RailCore/actions)
![Release](https://img.shields.io/badge/Release-v3.0.3-10B981)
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

### ۱. اینترلاکینگ الکترونیکی حیاتی، ETCS سطح ۲ (RBC) و امنیت عملیاتی (`services/ixl-core` — Go)
- **تولید خودکار جدول کنترل (Control Table):** پیمایش گراف هر ایستگاه یا کریدور برای تولید خودکار مسیرهای اصلی (`MAIN`)، دعوت (`CALLING_ON`) و مانوری (`SHUNT`) همراه با **حفاظت جانبی اولویت ۱ و ۲**، **اورلپ (Overlap)**، **تقاطع‌های هم‌سطح اینترلاک‌شده**، گروه‌های **آزادسازی بخش‌به‌بخش مسیر (SRR)** و ماتریس کامل **مسیرهای متعارض**.
- **علائم ۳‌نمودی و ۴‌نمودی + ABS/APB:** تغییر زنده بین `THREE_ASPECT` و `FOUR_ASPECT (زرد دوبل)` به همراه سیگنال‌های بلوک خودکار سه‌بخشی (`ABS`) و قفل جهتی خودکار (`APB`).
- **مرکز بلوک رادیویی ETCS سطح ۲ و پل HIL/PLC:** محاسبه مجوز حرکت **UNISIG Subset-026 Movement Authority** (شامل `EoA`، نقطه خطر `Danger Point`، سرعت رهاسازی و منحنی‌های ترمز **SBI/EBI**) در `/api/v1/etcs/rbc/ma` و ارائه نقشه رجیسترهای صنعتی Modbus/PLC (`/api/v1/hil/io-map` و `/api/v1/hil/coil`).
- **ایمنی حیاتی، کنترل دسترسی RBAC و ممیزی SHA-256:** تضمین صفر برخورد، قفل اشغال خط، قفل تقرب ۶۰ ثانیه‌ای، ترمز اضطراری ATP در صورت SPAD، احراز هویت ۳‌سطحی **RBAC (`OBSERVER` / `DISPATCHER` / `TECHNICIAN`)** با توکن امضاشده HMAC-SHA256، **لاگ ممیزی با زنجیره هش SHA-256**، ذخیره‌سازی پایدار سناریوها و جعبه سیاه `.jsonl` با چرخش خودکار.

### ۲. موتور طراحی خودکار علائم (Auto-Signaling CAD) و رجیستری ملی OCC (`services/ai-tms` — Python / NetworkX)
- **طراحی خودکار علائم ریلی:** تبدیل نقشه‌های خام چندایستگاهی به کریدورهای `railcore-ml` و استاندارد `railML 3.2` XML با جانمایی خودکار سیگنال‌های `HOME`، `EXIT`، `SHUNT`، `BUFFER`، `BLOCK_BOUNDARY`، `AUTO_BLOCK` و تقاطع‌های هم‌سطح اینترلاک‌شده.
- **موتور محاسبه مسافت ترمز UIC و سرفاصله عملیاتی:** پیاده‌سازی فرمول‌های سینماتیکی و UIC مسافت ترمز خدماتی (SBD) برای قطارهای مسافری و باری (با درصد وزن ترمز $\lambda$ و شیب خط $i$)، فاصله دید راهبر (`10 s`)، ارتقای خودکار مدار راه‌آهن DC با طول بیش از `1000 m` به **محورشمار (`AXLE_COUNTER`)**، و ضرایب سرفاصله عملیاتی (`+66%` خطوط اصلی / `+33%` مترو).
- **نقشه شبکه ملی راه‌آهن ایران:** نقشه کلان و تعاملی OCC شامل **۶ کریدور واقعی راه‌آهن ایران** — از جمله **محور دوخطه تهران–ورامین–گرمسار با سرعت ۱۶۰ کیلومتر بر ساعت و ETCS سطح ۲** در کنار **سمنان–دامغان–شاهرود**، **قم–اراک–اندیمشک**، **بافق–سیرجان–بندرعباس**، **کاشان–بادرود–اصفهان (۱۶۰ کیلومتر بر ساعت و علائم ۴‌نمودی)** و **قزوین–زنجان–تبریز** — با بارگذاری زنده یک‌کلیکی در CTC.

### ۳. مدیریت ترافیک هوشمند و آزمایشگاه شبکه عصبی Safe-RL (`services/ai-tms` — OR-Tools + NumPy)
- **زمان‌بند مجدد سراسری با OR-Tools CP-SAT:** مدل‌سازی زمان بلوک در خطوط تک‌خطه (`NoOverlap`) و تخصیص خط ایستگاهی (`OptionalIntervalVar`) برای کمینه‌سازی تأخیر وزن‌دار شبکه و نمایش مقایسه **قبل (FIFO) در برابر بعد (CP-SAT)** روی نمودار ماری.
- **دیسپچر شبکه عصبی Safe-RL با ذخیره/بارگذاری مدل:** محیط MDP محافظت‌شده با **سپر ایمنی Action-Masking حیاتی (با `0` برخورد)** با پشتیبانی از **شبکه عصبی ۲‌لایه Residual MLP (`134` پارامتر)** و مدل خطی (`6` پارامتر)، ذخیره پایدار وزن‌ها روی دیسک (`/api/v1/ai-lab/rl-models`)، ارزیابی فوری بدون آموزش مجدد و **بنچمارک مونت‌کارلوی سه‌گانه (`FIFO` در برابر `Safe-RL` در برابر `OR-Tools CP-SAT`)**.
- **رانندگی بهینه موج سبز (ATO Green-Wave Eco-Driving):** فیزیک مقاومت حرکتی دیویس برای بهینه‌سازی رانندگی چهارفازی و کاهش مصرف انرژی کشش (`kWh`) و انتشار `CO₂` بدون تأخیر اضافی.
- **هوش مصنوعی نگهداری پیشگویانه موتور سوزن:** تحلیل منحنی جریان ۵‌فازی موتور سه‌فاز ۳۸۰ ولت همراه با Z-score ناهنجاری، شاخص سلامت (`0–100`) و عمر مفید باقی‌مانده (`RUL`).

### ۴. داشبورد دو‌زبانه و چندفضایی CTC (`web/ctc-dashboard` — React + TypeScript + SVG)
- فضاهای کاری تمام‌صفحه اختصاصی: **نمای کلی OCC**، **نقشه ملی ایران**، **آزمایشگاه AI و Safe-RL**، **طراح ایستگاه و ناوگان (با سناریوهای ذخیره‌شده)**، **پنل میمیک تمام‌صفحه**، **نمودار ماری و جدول زمانی**، **جدول کنترل**، **ممیزی و امنیت (زنجیره هش SHA-256)** و **بازپخش زمانی جعبه سیاه**.
- رابط کاربری کاملاً دو‌زبانه **انگلیسی (LTR) / فارسی (RTL)** با تطابق ۱۰۰٪ کلیدهای ترجمه (تست‌شده با Vitest)، حفظ هندسه LTR روی تمام دیاگرام‌های SVG و ارائه پشت **Nginx Reverse Proxy** برای REST و WebSocket.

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

## مجموعه آزمون‌ها و راستی‌آزمایی (**۴۶ آزمون خودکار**)

| سرویس | دستور اجرا | پوشش آزمون‌ها |
| :--- | :--- | :--- |
| `services/ixl-core` | `go test -v -race ./...` (**۲۷ آزمون**) | کامپایل جدول کنترل، عدم برخورد شاخ‌به‌شاخ، عدم قفل‌شدگی در بلاک مشترک ABS، ورود ایمن قطار جدید، قفل اشغال خط، حفاظت جانبی، قفل تقرب ۶۰ ثانیه‌ای، SRR، علائم ۳/۴‌نمودی ABS، تقاطع هم‌سطح، صف مسیرها، SPAD/ATP، بارگذاری زنده، جعبه سیاه، **ETCS سطح ۲ (RBC)**، **پل HIL/PLC**، **احراز هویت RBAC**، **زنجیره ممیزی SHA-256** و **ذخیره‌سازی سناریوها** |
| `services/ai-tms` | `pytest -v` (**۱۴ آزمون**) | مسافت ترمز UIC مسافری/باری، مثال سرفاصله IUST، طراحی خودکار علائم با NetworkX، **کاتالوگ ۶ کریدور ایران (شامل دوخطه ETCS L2)**، OR-Tools CP-SAT، **شبکه عصبی MLP Safe-RL و ذخیره مدل‌ها**، رانندگی بهینه ATO، هوش مصنوعی ۴ خطای موتور سوزن، railML 3.2 و پل‌های RailGuard/RailSight |
| `web/ctc-dashboard` | `npm test && npm run build` (**۵ آزمون**) | آزمون‌های Vitest برای **تطابق ۱۰۰٪ دیکشنری فارسی/انگلیسی** و کلاینت API، بررسی TypeScript و ساخت نسخه نهایی Vite |

> برای جزئیات تصمیم‌های معماری (ADR) و راهنمای مشارکت به [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) و [CONTRIBUTING.md](CONTRIBUTING.md) مراجعه کنید.

---

## مجوز (License)

این پروژه تحت مجوز [MIT License](LICENSE) منتشر شده است — Copyright (c) 2026 **Ramin Fathi**

</div>
