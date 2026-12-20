import React, { createContext, useContext, useEffect, useState } from 'react';

export type Lang = 'en' | 'fa';

const dict = {
  en: {
    brandTitle: 'RAILCORE CTC / VITAL IXL',
    wsLive: 'WS Live (5 Hz)',
    wsOffline: 'Disconnected',
    vitalCore: 'Vital Core: Go',
    resume: 'Resume',
    pause: 'Pause',
    reset: 'Reset',
    arsOn: 'ARS: ON',
    arsManual: 'ARS: MANUAL',
    vitalSafe: 'VITAL SAFE (0 Collisions)',
    tabOverview: 'OCC Overview',
    tabNational: 'Iran National Map',
    tabAiLab: 'AI & Safe-RL Lab',
    tabManager: 'Stations & Fleet',
    tabMimicFull: 'Mimic Fullscreen',
    tabMareyFull: 'Marey & Timetable',
    tabTableFull: 'Control Table',
    blackBoxReplay: 'Black-Box Replay',
    exitReplay: 'Exit Replay',
    connecting: 'Connecting to RailCore Vital IXL Server (port 8080)...',

    // Mimic Panel
    mimicTitle: 'Interactive SVG Mimic Panel (Multi-Aspect + ABS + LX)',
    aspect3: '3-Aspect',
    aspect4: '4-Aspect (YY)',
    nxCall: 'NX: Call',
    nxQueue: 'NX: Queue',
    clsMain: 'MAIN',
    clsCallingOn: 'CALLING-ON',
    clsShunt: 'SHUNT',
    legendGreen: 'Green',
    legendYellow: 'Y / YY',
    legendRed: 'Red',
    legendOverlap: 'Overlap',
    zoomAll: 'Full Corridor',
    zoomFocus: 'Zoom Station:',
    lockedRoutes: 'Locked Routes',
    queuedRoutes: 'Queued',
    clickExit: 'Click Exit Signal',

    // Marey Graph
    mareyLiveTitle: 'Marey Time-Distance Graph (Dashed = Scheduled | Solid = Actual)',
    mareyAiTitle: 'Marey Before vs. After (Dashed Red = FIFO | Solid = AI CP-SAT)',
    mareyLiveBtn: 'Live Sim',
    mareyAiBtn: 'AI Before/After',
    mareyWindow: 'Window:',
    mareyFocus: 'Focus:',
    mareyAll: 'All',

    // AI Advisor
    aiTitle: 'AI TMS & OR-Tools CP-SAT Delay Minimizer',
    aiOptimizeLive: 'Optimize Live Traffic',
    aiRunBenchmark: 'Run Disruption Benchmark',
    aiApplyPlan: 'Apply AI Plan to Vital IXL',
    aiHint: 'Click Optimize Live Traffic or Run Disruption Benchmark to detect single-track conflicts and compare Before (FIFO) vs. After (OR-Tools CP-SAT) on the Marey Graph.',
    aiWeightedDelay: 'Weighted Delay (FIFO → AI)',
    aiDelayReduction: 'Delay Reduction',
    aiKnockOnRisk: 'Knock-on Risk',
    aiBottleneck: 'Bottleneck Block',
    aiPredictedConflicts: 'Predicted Conflicts',
    aiNoConflicts: 'No single-track conflicts detected.',
    aiRecommendations: 'AI Dispatcher Recommendations',

    // Technician Terminal
    techTitle: 'Technician Terminal & Fault Injection',
    faultTC: 'Track Circuit',
    faultPoint: 'Point Machine',
    faultLX: 'Level Crossing',
    faultTrain: 'Delay / SPAD',
    btnFaultTC: 'Fault TC',
    btnClearTC: 'Clear TC',
    btnJamPoint: 'Jam Point',
    btnRestorePoint: 'Restore Pt',
    btnFaultLX: 'Fault Gate',
    btnRestoreLX: 'Restore LX',
    btnDelay2m: '+2m',
    btnSPAD: 'SPAD',

    // Control Table
    ctTitle: 'Auto-Generated Control Table',
    ctRoutes: 'Routes',
    ctFilter: 'Filter routes...',
    colRouteId: 'Route ID',
    colClass: 'Class',
    colPoints: 'Points',
    colOverlap: 'Overlap',
    colFlank: 'Flank Protection',
    colStatus: 'Status',
    colAction: 'Action',
    btnSet: 'Set',
    btnCancel: 'Cancel',
    statusLocked: 'LOCKED',
    statusConflict: 'CONFLICT',
    statusReady: 'READY',

    // Cab DMI
    cabTitle: 'ETCS Cab Signaling DMI (RailSight Bridge)',
    cabAspect: 'Cab Aspect',
    cabNextSig: 'Next Signal',
    cabDist: 'Distance-to-Go',
    cabTargetV: 'Target Speed',
    cabTrack: 'Track',
    cabPos: 'Position',
    cabDelay: 'Delay',
    atpNormal: 'ATP SUPERVISION NORMAL',
    atpEmergency: 'ATP EMERGENCY BRAKE',

    // App Toasts
    toastIxlError: 'Cannot connect to Go IXL Server on port 8080',
    toastAccepted: 'ACCEPTED',
    toastRejected: 'VITAL REJECTED',
    toastHotLoaded: 'Hot-Loaded corridor',

    // Replay Bar
    replayMode: 'BLACK-BOX REPLAY MODE',
    replayFrame: 'Frame',
    replayFaults: 'FAULTS',
    replayPlay: 'Play',
    replayPause: 'Pause',
    replayExport: 'Export .jsonl',
    replayReturnLive: 'Return to Live',

    // National Iran Map
    natTitle: 'National OCC — Islamic Republic of Iran Railway Network',
    natSubtitle: 'Click any corridor on the national map to inspect engineering parameters and Hot-Load it into Live Vital CTC',
    natActiveCorridor: 'Active CTC Corridor',
    natLiveInCtc: 'LIVE IN CTC',
    natMaxSpeed: 'Max Speed',
    natMaxGrade: 'Max Grade',
    natSignalingTech: 'Signaling & Interlocking',
    natCompiling: 'Compiling & Hot-Loading...',
    natHotLoadBtn: 'Hot-Load Corridor into Live CTC',
    natAllCorridors: 'All National Corridors',
    natErrLoad: 'Start Python AI-TMS (port 8000) to load Iran National Rail Map',
    natErrHotLoad: 'Failed to hot-load corridor. Ensure both Go (8080) & Python (8000) are running.',

    // AI & Safe-RL Lab
    labRlTitle: 'Safe-RL Policy Gradient vs. OR-Tools CP-SAT vs. FIFO Benchmark',
    labRlSubtitle: 'Vital Action-Masked Reinforcement Learning trained live on randomized single-track corridor disruptions',
    labEpisodes: 'Episodes',
    labTrainBtn: 'Train Safe-RL & Run 3-Way Showdown',
    labTrainingBtn: 'Training Safe-RL & Running 15x Monte Carlo...',
    labEmptyHint: 'Click Train Safe-RL & Run 3-Way Showdown to train the Safety-Shielded RL agent live and compare FIFO vs. OR-Tools CP-SAT vs. Safe-RL across 15 Monte Carlo disruptions.',
    labColMethod: 'Dispatching Method',
    labColWeightedDelay: 'Weighted Delay',
    labColVsFifo: 'vs. FIFO',
    labColSolveTime: 'Inference / Solve',
    labColCollisions: 'Vital Collisions',
    labBaseline: 'Baseline',
    labMcFifo: 'FIFO Mean',
    labMcRl: 'MC Safe-RL Mean',
    labMcCpsat: 'MC CP-SAT Optimal',
    labMcSpeedup: 'Speedup (RL vs CP-SAT)',
    labLearningCurve: 'Safe-RL Learning Curve',
    labEcoTitle: 'ATO Green-Wave Eco-Driving & Coasting Vector',
    labEcoSubtitle: 'Davis Resistance Physics + Optimal Traction Cut-Off (IUST Ch. 7.5)',
    labEcoOptimize: 'Optimize',
    labMass: 'Mass (t)',
    labBlock: 'Block (m)',
    labVmax: 'Vmax km/h',
    labGrade: 'Grade (‰)',
    labSlack: 'Slack (s)',
    labTractionEnergy: 'Traction Energy',
    labSaved: 'Saved',
    labCo2Avoided: 'CO₂ Avoided',
    labPtTitle: 'Point Machine Predictive Maintenance AI (IUST Fig. 4-3)',
    labPtSubtitle: '3-Phase 380V Motor Current Signature Anomaly & RUL Detector',
    labHealthScore: 'AI Health Score',
    labAnomalyZ: 'Anomaly Z-Score',
    labRulThrows: 'Est. RUL (Throws)',
    labDiagnosis: 'Diagnosis',
    labErrAiTms: 'Cannot reach Python AI-TMS (port 8000)',
  },
  fa: {
    brandTitle: 'مرکز کنترل ترافیک ریلی (CTC) و اینترلاکینگ حیاتی',
    wsLive: 'ارتباط زنده (۵ هرتز)',
    wsOffline: 'قطع ارتباط',
    vitalCore: 'هسته حیاتی: Go',
    resume: 'ادامه',
    pause: 'توقف',
    reset: 'بازنشانی',
    arsOn: 'مسیرسازی خودکار: روشن',
    arsManual: 'مسیرسازی: دستی',
    vitalSafe: 'ایمنی حیاتی (صفر برخورد)',
    tabOverview: 'نمای جامع OCC',
    tabNational: 'نقشه ریلی ملی ایران',
    tabAiLab: 'آزمایشگاه هوش مصنوعی و Safe-RL',
    tabManager: 'مدیریت ایستگاه‌ها و ناوگان',
    tabMimicFull: 'تابلو میمیک تمام‌صفحه',
    tabMareyFull: 'گراف حرکت و زمان‌بندی',
    tabTableFull: 'جدول کنترل',
    blackBoxReplay: 'بازپخش جعبه سیاه',
    exitReplay: 'خروج از بازپخش',
    connecting: 'در حال اتصال به سرور اینترلاکینگ حیاتی (پورت 8080)...',

    // Mimic Panel
    mimicTitle: 'تابلو میمیک تعاملی SVG (چندنمایی + بلاک اتوماتیک ABS + تقاطع همسطح)',
    aspect3: '۳ نمایی',
    aspect4: '۴ نمایی (دوزرد)',
    nxCall: 'NX: بستن مسیر',
    nxQueue: 'NX: صف مسیر',
    clsMain: 'اصلی',
    clsCallingOn: 'فراخوان',
    clsShunt: 'مانور',
    legendGreen: 'سبز',
    legendYellow: 'زرد / دوزرد',
    legendRed: 'قرمز',
    legendOverlap: 'همپوشانی',
    zoomAll: 'کل کریدور',
    zoomFocus: 'زوم ایستگاه:',
    lockedRoutes: 'مسیرهای قفل‌شده',
    queuedRoutes: 'در صف',
    clickExit: 'سیگنال خروج را انتخاب کنید',

    // Marey Graph
    mareyLiveTitle: 'گراف زمان-مکان حرکت قطارها (خط‌چین = برنامه | ممتد = حرکت واقعی)',
    mareyAiTitle: 'مقایسه قبل و بعد هوش مصنوعی (قرمز خط‌چین = FIFO | ممتد = CP-SAT)',
    mareyLiveBtn: 'شبیه‌ساز زنده',
    mareyAiBtn: 'مقایسه AI قبل/بعد',
    mareyWindow: 'پنجره زمان:',
    mareyFocus: 'بازه ایستگاه:',
    mareyAll: 'همه',

    // AI Advisor
    aiTitle: 'مغز هوش مصنوعی و بهینه‌ساز تأخیر (OR-Tools CP-SAT)',
    aiOptimizeLive: 'بهینه‌سازی ترافیک زنده',
    aiRunBenchmark: 'اجرای بنچمارک اختلال',
    aiApplyPlan: 'اعمال برنامه AI به اینترلاکینگ',
    aiHint: 'روی «بهینه‌سازی ترافیک زنده» یا «اجرای بنچمارک اختلال» کلیک کنید تا تداخل‌های بلاک تک‌خطه شناسایی و مقایسه قبل/بعد روی گراف Marey نمایش داده شود.',
    aiWeightedDelay: 'تأخیر وزن‌دار (FIFO ← هوش مصنوعی)',
    aiDelayReduction: 'کاهش تأخیر شبکه',
    aiKnockOnRisk: 'ریسک انتشار تأخیر',
    aiBottleneck: 'بلاک گلوگاه',
    aiPredictedConflicts: 'تداخل‌های پیش‌بینی‌شده',
    aiNoConflicts: 'هیچ تداخل تک‌خطه‌ای پیش‌بینی نشد.',
    aiRecommendations: 'توصیه‌های دیسپاچر هوشمند',

    // Technician Terminal
    techTitle: 'پایانه تعمیرات و تزریق خرابی (Technician Terminal)',
    faultTC: 'مدار راه (TC)',
    faultPoint: 'ماشین سوزن',
    faultLX: 'تقاطع همسطح',
    faultTrain: 'تأخیر / SPAD',
    btnFaultTC: 'خرابی مدار خط',
    btnClearTC: 'رفع خرابی TC',
    btnJamPoint: 'قفل/خرابی سوزن',
    btnRestorePoint: 'رفع خرابی سوزن',
    btnFaultLX: 'خرابی راهبند',
    btnRestoreLX: 'رفع خرابی راهبند',
    btnDelay2m: '۲+ دقیقه',
    btnSPAD: 'عبور از قرمز',

    // Control Table
    ctTitle: 'جدول کنترل خودکار (Geo-to-Tabular)',
    ctRoutes: 'مسیر',
    ctFilter: 'جستجو در مسیرها...',
    colRouteId: 'شناسه مسیر',
    colClass: 'کلاس حرکت',
    colPoints: 'سوزن‌ها',
    colOverlap: 'فاصله همپوشانی',
    colFlank: 'حفاظت جانبی',
    colStatus: 'وضعیت',
    colAction: 'عملیات',
    btnSet: 'تنظیم',
    btnCancel: 'کنسل',
    statusLocked: 'قفل‌شده',
    statusConflict: 'متعارض',
    statusReady: 'آماده',

    // Cab DMI
    cabTitle: 'نمایشگر داخل کابین (ETCS DMI — پل RailSight)',
    cabAspect: 'نمای سیگنال کابین',
    cabNextSig: 'سیگنال پیش‌رو',
    cabDist: 'فاصله تا سیگنال',
    cabTargetV: 'سرعت هدف',
    cabTrack: 'مدار خط فعلی',
    cabPos: 'موقعیت کیلومتری',
    cabDelay: 'تأخیر فعلی',
    atpNormal: 'نظارت حفاظت اتوماتیک (ATP) عادی',
    atpEmergency: 'مداخله ترمز اضطراری ATP',

    // App Toasts
    toastIxlError: 'امکان اتصال به سرور اینترلاکینگ حیاتی (پورت 8080) وجود ندارد',
    toastAccepted: 'تأیید شد',
    toastRejected: 'رد حیاتی',
    toastHotLoaded: 'بارگذاری زنده کریدور',

    // Replay Bar
    replayMode: 'حالت بازپخش جعبه سیاه',
    replayFrame: 'فریم',
    replayFaults: 'خرابی‌ها',
    replayPlay: 'پخش',
    replayPause: 'توقف',
    replayExport: 'خروجی .jsonl',
    replayReturnLive: 'بازگشت به حالت زنده',

    // National Iran Map
    natTitle: 'مرکز کنترل ملی (OCC) — شبکه راه‌آهن جمهوری اسلامی ایران',
    natSubtitle: 'روی هر کریدور در نقشه ملی کلیک کنید تا مشخصات فنی را بررسی و آن را به‌صورت زنده در CTC بارگذاری کنید',
    natActiveCorridor: 'کریدور فعال CTC',
    natLiveInCtc: 'فعال در CTC',
    natMaxSpeed: 'حداکثر سرعت',
    natMaxGrade: 'حداکثر شیب',
    natSignalingTech: 'فناوری علائم و اینترلاکینگ',
    natCompiling: 'در حال کامپایل و بارگذاری زنده...',
    natHotLoadBtn: 'بارگذاری زنده کریدور در CTC',
    natAllCorridors: 'همه کریدورهای ملی',
    natErrLoad: 'برای بارگذاری نقشه ملی، سرویس Python AI-TMS (پورت 8000) را اجرا کنید',
    natErrHotLoad: 'بارگذاری زنده کریدور ناموفق بود. از اجرای سرویس‌های Go (8080) و Python (8000) اطمینان حاصل کنید.',

    // AI & Safe-RL Lab
    labRlTitle: 'بنچمارک سه‌گانه Safe-RL در برابر OR-Tools CP-SAT و FIFO',
    labRlSubtitle: 'یادگیری تقویتی با سپر ایمنی حیاتی (Action-Masking) آموزش‌دیده روی اختلالات تصادفی خطوط تک‌خطه',
    labEpisodes: 'اپیزود',
    labTrainBtn: 'آموزش Safe-RL و اجرای بنچمارک سه‌گانه',
    labTrainingBtn: 'در حال آموزش Safe-RL و اجرای ۱۵× مونت‌کارلو...',
    labEmptyHint: 'روی «آموزش Safe-RL و اجرای بنچمارک سه‌گانه» کلیک کنید تا عامل RL محافظت‌شده به‌صورت زنده آموزش ببیند و با FIFO و CP-SAT در ۱۵ سناریوی مونت‌کارلو مقایسه شود.',
    labColMethod: 'روش اعزام قطار',
    labColWeightedDelay: 'تأخیر وزن‌دار',
    labColVsFifo: 'نسبت به FIFO',
    labColSolveTime: 'زمان حل / استنتاج',
    labColCollisions: 'برخورد حیاتی',
    labBaseline: 'مبنا',
    labMcFifo: 'میانگین FIFO',
    labMcRl: 'میانگین Safe-RL',
    labMcCpsat: 'بهینه CP-SAT',
    labMcSpeedup: 'سرعت (RL در برابر CP-SAT)',
    labLearningCurve: 'منحنی یادگیری Safe-RL',
    labEcoTitle: 'رانندگی بهینه موج سبز (ATO Eco-Driving و سیر بدون قوه)',
    labEcoSubtitle: 'فیزیک مقاومت حرکتی دیویس + قطع بهینه کشش (فصل ۷.۵ جزوه IUST)',
    labEcoOptimize: 'بهینه‌سازی',
    labMass: 'جرم (تن)',
    labBlock: 'طول بلاک (متر)',
    labVmax: 'حداکثر سرعت',
    labGrade: 'شیب (در هزار)',
    labSlack: 'زمان اضافه (ثانیه)',
    labTractionEnergy: 'انرژی کشش',
    labSaved: 'صرفه‌جویی',
    labCo2Avoided: 'کاهش CO₂',
    labPtTitle: 'هوش مصنوعی نگهداری پیشگویانه موتور سوزن (شکل ۴-۳ IUST)',
    labPtSubtitle: 'تشخیص ناهنجاری منحنی جریان موتور سه‌فاز ۳۸۰ ولت و عمر مفید باقی‌مانده (RUL)',
    labHealthScore: 'امتیاز سلامت AI',
    labAnomalyZ: 'نمره ناهنجاری Z',
    labRulThrows: 'عمر مفید باقی‌مانده (تعداد کلید)',
    labDiagnosis: 'تشخیص',
    labErrAiTms: 'امکان اتصال به سرویس Python AI-TMS (پورت 8000) وجود ندارد',
  },
} as const;

export type DictKey = keyof typeof dict.en;

interface I18nValue {
  lang: Lang;
  isRTL: boolean;
  toggleLang: () => void;
  t: (key: DictKey) => string;
}

const I18nContext = createContext<I18nValue>({
  lang: 'en',
  isRTL: false,
  toggleLang: () => {},
  t: (k) => dict.en[k],
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('railcore_lang');
    return saved === 'fa' ? 'fa' : 'en';
  });

  useEffect(() => {
    localStorage.setItem('railcore_lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  }, [lang]);

  const toggleLang = () => setLang((prev) => (prev === 'en' ? 'fa' : 'en'));
  const t = (key: DictKey) => dict[lang][key];

  return (
    <I18nContext.Provider value={{ lang, isRTL: lang === 'fa', toggleLang, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => useContext(I18nContext);