(() => {
  'use strict';

  const BUCKET_COUNT = 64;
  const HISTORY_KEY = 'tianzige_recent_chars_v1';
  const VOCAB_KEY = 'tianzige_vocab_book_v1';
  const THEME_KEY = 'tianzige_theme_v1';
  const DEFAULT_EXAMPLES = ['瓣', '舞', '朝', '燕', '辨', '铺', '融', '蝶'];
  const DAY_MS = 24 * 60 * 60 * 1000;
  // 艾宾浩斯复习间隔（天）：阶段 0=今日到期，1=1天后，2=3天后，3=7天后，4=已牢记
  const STAGE_DAYS = [0, 1, 3, 7];

  const THEMES = [
    { id: 'paper', icon: '☀️', label: '暖纸', bg: '#FBF8F1', lightBars: true, stroke: '#232220', outline: '#E5DDD0', done: '#2C2B29' },
    { id: 'eye', icon: '🌿', label: '护眼绿', bg: '#E9F2E7', lightBars: true, stroke: '#1F2E24', outline: '#D4E2D3', done: '#233529' },
    { id: 'night', icon: '🌙', label: '夜间', bg: '#191B1A', lightBars: false, stroke: '#F2ECE3', outline: '#3B3E3C', done: '#DDD6CB' },
  ];

  const GITHUB_RELEASES_URL = 'https://github.com/huntian0727/tianzige-bishun/releases';
  const GITHUB_LATEST_JSON_URL = 'https://github.com/huntian0727/tianzige-bishun/releases/latest/download/latest.json';

  const bucketCache = new Map();
  let syncGradesData = null;
  let radicalIndexData = null;
  let pinyinIndexData = null;
  let idiomsDetailData = null;
  let activeIdiomWord = '';
  let toastTimer = null;

  const state = {
    activeTab: 'lookup', // 'lookup' | 'sync' | 'vocab'
    themeIdx: 0,
    currentChar: '瓣',
    currentData: null,
    multiChars: [],
    history: [],
    vocab: {}, // { [char]: { stage: 0..4, nextReviewAt: number, addedAt: number } }
    vocabFilter: 'due', // 'due' | 'learning' | 'mastered' | 'all'
    syncGradeId: 'g3',
    syncTermIdx: 0,
    gridMode: 'tian', // 'tian' | 'mi'
    practiceMode: 'demo', // 'demo' | 'trace' | 'dictate'
    speed: 1,
    loop: false,
    isPlaying: false,
    currentStep: 0,
    quizStrokeIndex: 0,
    writer: null,
    zoomWriter: null,
    playSessionId: 0,
  };

  const dictUI = {
    mode: 'radical', // 'radical' | 'pinyin'
    radStroke: '3',
    selectedRad: '',
    selectedRest: 'all',
    selectedLetter: 'a',
    selectedSyllable: '',
  };

  const updateState = {
    isDownloading: false,
    latestRelease: null,
  };

  const dictation = {
    active: false,
    mode: 'manual', // 'manual' | 'auto'
    autoIntervalSec: 10,
    autoPaused: false,
    autoTimer: null,
    autoSecondReadTimer: null,
    autoRemaining: 10,
    title: '生字本听写',
    queue: [], // Array<string> (single chars OR multi-char words!)
    index: 0,
    right: [],
    wrong: [],
    batchWrongSet: new Set(),
    revealed: false,
    currentPromptPhrase: '',
  };

  const el = {
    // Theme & nav
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeIcon: document.getElementById('themeIcon'),
    themeLabel: document.getElementById('themeLabel'),
    tabLookup: document.getElementById('tabLookup'),
    tabSync: document.getElementById('tabSync'),
    tabVocab: document.getElementById('tabVocab'),
    navItems: Array.from(document.querySelectorAll('.nav-item')),
    navVocabBadge: document.getElementById('navVocabBadge'),

    // Search & history
    searchForm: document.getElementById('searchForm'),
    charInput: document.getElementById('charInput'),
    clearBtn: document.getElementById('clearBtn'),
    openDictBtn: document.getElementById('openDictBtn'),
    multiCharStrip: document.getElementById('multiCharStrip'),
    quickLabel: document.getElementById('quickLabel'),
    quickChips: document.getElementById('quickChips'),

    // Hero & stage
    pinyinText: document.getElementById('pinyinText'),
    speakCharBtn: document.getElementById('speakCharBtn'),
    favToggleBtn: document.getElementById('favToggleBtn'),
    gridModeBtn: document.getElementById('gridModeBtn'),
    zoomBtn: document.getElementById('zoomBtn'),
    metaRadical: document.getElementById('metaRadical'),
    metaRestStrokes: document.getElementById('metaRestStrokes'),
    strokeCountBadge: document.getElementById('strokeCountBadge'),
    metaStructure: document.getElementById('metaStructure'),
    modeTabs: document.getElementById('modeTabs'),
    modeTabBtns: Array.from(document.querySelectorAll('.mode-tab')),
    mainGridBox: document.getElementById('mainGridBox'),
    hanziTarget: document.getElementById('hanziTarget'),
    fallbackChar: document.getElementById('fallbackChar'),
    fallbackNotice: document.getElementById('fallbackNotice'),
    stepIndicator: document.getElementById('stepIndicator'),

    // Demo controls
    controlsPanel: document.getElementById('controlsPanel'),
    prevStepBtn: document.getElementById('prevStepBtn'),
    playPauseBtn: document.getElementById('playPauseBtn'),
    playPauseIcon: document.getElementById('playPauseIcon'),
    playPauseLabel: document.getElementById('playPauseLabel'),
    nextStepBtn: document.getElementById('nextStepBtn'),
    loopBtn: document.getElementById('loopBtn'),
    replayBtn: document.getElementById('replayBtn'),
    speedBtns: Array.from(document.querySelectorAll('[data-speed]')),

    // Practice controls
    practicePanel: document.getElementById('practicePanel'),
    practicePrompt: document.getElementById('practicePrompt'),
    practiceHintBtn: document.getElementById('practiceHintBtn'),
    practiceRestartBtn: document.getElementById('practiceRestartBtn'),
    practiceSwitchBtn: document.getElementById('practiceSwitchBtn'),

    // Def / Words / Idioms / Confusables
    wordsCard: document.getElementById('wordsCard'),
    defSection: document.getElementById('defSection'),
    defText: document.getElementById('defText'),
    wordsSection: document.getElementById('wordsSection'),
    wordsContainer: document.getElementById('wordsContainer'),
    idiomsSection: document.getElementById('idiomsSection'),
    idiomsContainer: document.getElementById('idiomsContainer'),
    idiomDetailCard: document.getElementById('idiomDetailCard'),
    idiomDetailWord: document.getElementById('idiomDetailWord'),
    idiomDetailPinyin: document.getElementById('idiomDetailPinyin'),
    idiomSpeakDetailBtn: document.getElementById('idiomSpeakDetailBtn'),
    closeIdiomDetailBtn: document.getElementById('closeIdiomDetailBtn'),
    idiomDetailExp: document.getElementById('idiomDetailExp'),
    idiomDetailExample: document.getElementById('idiomDetailExample'),
    idiomDetailOrigin: document.getElementById('idiomDetailOrigin'),
    idiomDetailChars: document.getElementById('idiomDetailChars'),
    confusablesSection: document.getElementById('confusablesSection'),
    confusablesContainer: document.getElementById('confusablesContainer'),

    // Breakdown & Print
    breakdownCard: document.getElementById('breakdownCard'),
    breakdownTitle: document.getElementById('breakdownTitle'),
    printCurrentBtn: document.getElementById('printCurrentBtn'),
    breakdownGrid: document.getElementById('breakdownGrid'),

    // Sync grades 3-6
    gradeBtns: Array.from(document.querySelectorAll('.grade-btn')),
    termBtns: Array.from(document.querySelectorAll('.term-btn')),
    syncStats: document.getElementById('syncStats'),
    syncUnitsList: document.getElementById('syncUnitsList'),

    // Vocab & dictation
    vocabMainView: document.getElementById('vocabMainView'),
    vocabSummaryText: document.getElementById('vocabSummaryText'),
    startVocabDictationBtn: document.getElementById('startVocabDictationBtn'),
    printVocabBtn: document.getElementById('printVocabBtn'),
    batchAddForm: document.getElementById('batchAddForm'),
    batchAddInput: document.getElementById('batchAddInput'),
    vocabFilterBtns: Array.from(document.querySelectorAll('[data-vfilter]')),
    vocabGrid: document.getElementById('vocabGrid'),
    vocabEmptyState: document.getElementById('vocabEmptyState'),

    dictationView: document.getElementById('dictationView'),
    dictationSourceTitle: document.getElementById('dictationSourceTitle'),
    dictationProgressLabel: document.getElementById('dictationProgressLabel'),
    exitDictationBtn: document.getElementById('exitDictationBtn'),
    dictationConfigBar: document.getElementById('dictationConfigBar'),
    dictModeBtns: Array.from(document.querySelectorAll('[data-dmode]')),
    autoIntervalGroup: document.getElementById('autoIntervalGroup'),
    dictSecBtns: Array.from(document.querySelectorAll('[data-dsec]')),
    dictationActiveBody: document.getElementById('dictationActiveBody'),
    dictationSpeakBtn: document.getElementById('dictationSpeakBtn'),
    dictationSpeakText: document.getElementById('dictationSpeakText'),
    dictationHintToggleBtn: document.getElementById('dictationHintToggleBtn'),
    dictationHintText: document.getElementById('dictationHintText'),
    dictationAnswerWrap: document.getElementById('dictationAnswerWrap'),
    dictationAnswerCharsRow: document.getElementById('dictationAnswerCharsRow'),
    dictationAnswerPinyin: document.getElementById('dictationAnswerPinyin'),
    dictationAnswerWords: document.getElementById('dictationAnswerWords'),
    dictationStudyCharBtn: document.getElementById('dictationStudyCharBtn'),
    dictationRevealRow: document.getElementById('dictationRevealRow'),
    dictationRevealBtn: document.getElementById('dictationRevealBtn'),
    dictationJudgeRow: document.getElementById('dictationJudgeRow'),
    dictationWrongBtn: document.getElementById('dictationWrongBtn'),
    dictationRightBtn: document.getElementById('dictationRightBtn'),
    dictationAutoBody: document.getElementById('dictationAutoBody'),
    autoCountdownNum: document.getElementById('autoCountdownNum'),
    autoStatusSub: document.getElementById('autoStatusSub'),
    autoPauseBtn: document.getElementById('autoPauseBtn'),
    autoReplayItemBtn: document.getElementById('autoReplayItemBtn'),
    autoNextItemBtn: document.getElementById('autoNextItemBtn'),
    autoFinishEarlyBtn: document.getElementById('autoFinishEarlyBtn'),
    dictationBatchCheckBody: document.getElementById('dictationBatchCheckBody'),
    batchCheckGrid: document.getElementById('batchCheckGrid'),
    confirmBatchCheckBtn: document.getElementById('confirmBatchCheckBtn'),
    dictationSummaryBody: document.getElementById('dictationSummaryBody'),
    dictationSummaryTitle: document.getElementById('dictationSummaryTitle'),
    dictationSummaryScore: document.getElementById('dictationSummaryScore'),
    dictationWrongListWrap: document.getElementById('dictationWrongListWrap'),
    dictationWrongChars: document.getElementById('dictationWrongChars'),
    dictationPrintWrongBtn: document.getElementById('dictationPrintWrongBtn'),
    dictationRetryWrongBtn: document.getElementById('dictationRetryWrongBtn'),
    dictationFinishBtn: document.getElementById('dictationFinishBtn'),

    // Dictionary reverse lookup modal
    dictModal: document.getElementById('dictModal'),
    closeDictBtn: document.getElementById('closeDictBtn'),
    dictTabBtns: Array.from(document.querySelectorAll('[data-dictmode]')),
    dictRadicalPane: document.getElementById('dictRadicalPane'),
    radCountRow: document.getElementById('radCountRow'),
    radListGrid: document.getElementById('radListGrid'),
    radResultArea: document.getElementById('radResultArea'),
    radResultHeader: document.getElementById('radResultHeader'),
    radRestRow: document.getElementById('radRestRow'),
    radCharsGrid: document.getElementById('radCharsGrid'),
    dictPinyinPane: document.getElementById('dictPinyinPane'),
    pyFilterInput: document.getElementById('pyFilterInput'),
    pyLetterRow: document.getElementById('pyLetterRow'),
    pySyllablesRow: document.getElementById('pySyllablesRow'),
    pyResultsArea: document.getElementById('pyResultsArea'),

    // Zoom modal
    zoomModal: document.getElementById('zoomModal'),
    zoomPinyin: document.getElementById('zoomPinyin'),
    zoomStrokeInfo: document.getElementById('zoomStrokeInfo'),
    zoomReplayBtn: document.getElementById('zoomReplayBtn'),
    closeZoomBtn: document.getElementById('closeZoomBtn'),
    zoomGridBox: document.getElementById('zoomGridBox'),
    zoomHanziTarget: document.getElementById('zoomHanziTarget'),
    zoomFallbackChar: document.getElementById('zoomFallbackChar'),

    // Update modal
    checkUpdateBtn: document.getElementById('checkUpdateBtn'),
    versionLabel: document.getElementById('versionLabel'),
    updateModal: document.getElementById('updateModal'),
    updateModalTitle: document.getElementById('updateModalTitle'),
    closeUpdateBtn: document.getElementById('closeUpdateBtn'),
    updateStatusText: document.getElementById('updateStatusText'),
    updateNotesBox: document.getElementById('updateNotesBox'),
    updateProgressWrap: document.getElementById('updateProgressWrap'),
    updateProgressFill: document.getElementById('updateProgressFill'),
    updateProgressText: document.getElementById('updateProgressText'),
    updateDialogActions: document.getElementById('updateDialogActions'),

    toastBar: document.getElementById('toastBar'),
  };

  // ==================== 主题与工具 ====================
  function getTheme() {
    return THEMES[state.themeIdx] || THEMES[0];
  }

  function applyTheme(idx, notify = false) {
    state.themeIdx = ((idx % THEMES.length) + THEMES.length) % THEMES.length;
    const t = getTheme();
    document.documentElement.setAttribute('data-theme', t.id);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', t.bg);
    el.themeIcon.textContent = t.icon;
    el.themeLabel.textContent = t.label;
    try {
      localStorage.setItem(THEME_KEY, t.id);
    } catch (_) {}
    if (window.AndroidTheme && typeof window.AndroidTheme.setSystemBars === 'function') {
      try {
        window.AndroidTheme.setSystemBars(t.bg, t.lightBars);
      } catch (_) {}
    }
    if (notify) {
      showToast(`已切换为「${t.label}」主题`);
      // 重新渲染田字格和拆解图以适配深浅笔画色
      if (state.currentData) {
        renderBreakdownGrid(state.currentData);
        if (state.practiceMode === 'demo') {
          mountWriter(state.currentChar, state.currentData);
        } else {
          startQuizMode(state.practiceMode);
        }
      }
    }
  }

  function showToast(msg) {
    el.toastBar.textContent = msg;
    el.toastBar.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toastBar.classList.add('hidden'), 2000);
  }

  function extractHanzi(text) {
    if (!text) return [];
    return text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
  }

  function getPinyin(text, single = false) {
    try {
      if (window.pinyinPro && typeof window.pinyinPro.pinyin === 'function') {
        const chars = Array.from(text);
        if (chars.length === 1) {
          const multi = window.pinyinPro.pinyin(text, { multiple: true, type: 'array' });
          const unique = Array.from(new Set(multi)).filter(Boolean);
          if (unique.length > 0) return single ? unique[0] : unique.slice(0, 3).join(' / ');
        } else {
          return window.pinyinPro.pinyin(text);
        }
      }
    } catch (_) {}
    return '';
  }

  function speakText(text) {
    if (!text) return;
    if (window.AndroidTts && typeof window.AndroidTts.speak === 'function') {
      try {
        if (window.AndroidTts.speak(text)) return;
      } catch (_) {}
    }
    if (typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined') {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'zh-CN';
        utter.rate = 0.85;
        window.speechSynthesis.speak(utter);
        return;
      } catch (_) {}
    }
    showToast('当前设备未开启系统中文语音引擎');
  }

  function stopSpeaking() {
    if (window.AndroidTts && typeof window.AndroidTts.stop === 'function') {
      try {
        window.AndroidTts.stop();
      } catch (_) {}
    }
    if (typeof window.speechSynthesis !== 'undefined') {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  async function loadCharData(char) {
    const code = char.codePointAt(0);
    const bucketIdx = code % BUCKET_COUNT;
    const bucketName = `b${String(bucketIdx).padStart(2, '0')}`;
    let bucket = bucketCache.get(bucketName);
    if (!bucket) {
      try {
        const resp = await fetch(`./data/${bucketName}.json`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        bucket = await resp.json();
        bucketCache.set(bucketName, bucket);
      } catch (err) {
        console.warn('Failed to load bucket:', bucketName, err);
        return null;
      }
    }
    return bucket[char] || null;
  }

  async function loadSyncGradesData() {
    if (syncGradesData) return syncGradesData;
    try {
      const resp = await fetch('./data/sync-grades.json');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      syncGradesData = await resp.json();
    } catch (err) {
      console.warn('Failed to load sync-grades.json:', err);
      syncGradesData = { grades: [] };
    }
    return syncGradesData;
  }

  async function loadRadicalIndex() {
    if (radicalIndexData) return radicalIndexData;
    const resp = await fetch('./data/index-radicals.json');
    radicalIndexData = await resp.json();
    return radicalIndexData;
  }

  async function loadPinyinIndex() {
    if (pinyinIndexData) return pinyinIndexData;
    const resp = await fetch('./data/index-pinyin.json');
    pinyinIndexData = await resp.json();
    return pinyinIndexData;
  }

  async function loadIdiomsDetail() {
    if (idiomsDetailData) return idiomsDetailData;
    try {
      const resp = await fetch('./data/idioms.json');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      idiomsDetailData = await resp.json();
    } catch (err) {
      console.warn('Failed to load idioms.json:', err);
      idiomsDetailData = {};
    }
    return idiomsDetailData;
  }

  function closeIdiomDetail() {
    activeIdiomWord = '';
    el.idiomDetailCard.classList.add('hidden');
    el.idiomsContainer.querySelectorAll('.idiom-chip').forEach((b) => b.classList.remove('active'));
  }

  async function openIdiomDetail(idiom, clickedBtn) {
    // 再次点击同一个成语则收起
    if (activeIdiomWord === idiom && !el.idiomDetailCard.classList.contains('hidden')) {
      closeIdiomDetail();
      return;
    }

    activeIdiomWord = idiom;
    el.idiomsContainer.querySelectorAll('.idiom-chip').forEach((b) => {
      b.classList.toggle('active', b === clickedBtn);
    });

    speakText(idiom);

    const dict = await loadIdiomsDetail();
    if (activeIdiomWord !== idiom) return;
    const info = dict[idiom];

    el.idiomDetailWord.textContent = idiom;
    el.idiomDetailPinyin.textContent = info?.p || getPinyin(idiom);

    el.idiomDetailExp.innerHTML = `<span class="idiom-tag">意思</span>${
      info?.e || '常用四字成语，可点击下方汉字逐个查看笔顺。'
    }`;

    if (info?.x) {
      el.idiomDetailExample.innerHTML = `<span class="idiom-tag gold">例句</span>${info.x}`;
      el.idiomDetailExample.classList.remove('hidden');
    } else {
      el.idiomDetailExample.classList.add('hidden');
    }

    if (info?.d) {
      el.idiomDetailOrigin.innerHTML = `<span class="idiom-tag">出处</span>${info.d}`;
      el.idiomDetailOrigin.classList.remove('hidden');
    } else {
      el.idiomDetailOrigin.classList.add('hidden');
    }

    // 拆出成语中的 4 个汉字，方便孩子一键查看其中任意字的田字格笔顺
    el.idiomDetailChars.innerHTML = '<span class="idiom-char-label">查字笔顺：</span>';
    Array.from(idiom).forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'idiom-char-pill' + (ch === state.currentChar ? ' current' : '');
      btn.textContent = ch;
      btn.addEventListener('click', () => {
        if (ch !== state.currentChar) {
          state.multiChars = Array.from(idiom);
          el.charInput.value = idiom;
          updateClearBtnVisibility();
          selectCharacter(ch, { keepStrip: true });
        }
      });
      el.idiomDetailChars.appendChild(btn);
    });

    el.idiomDetailCard.classList.remove('hidden');
  }

  // ==================== 持久化 & 艾宾浩斯复习算法 ====================
  function normalizeVocabEntry(raw) {
    if (!raw || typeof raw !== 'object') {
      return { stage: 0, nextReviewAt: 0, addedAt: Date.now() };
    }
    if (typeof raw.stage === 'number') {
      return {
        stage: raw.stage,
        nextReviewAt: typeof raw.nextReviewAt === 'number' ? raw.nextReviewAt : 0,
        addedAt: raw.addedAt || Date.now(),
      };
    }
    // 兼容 v1.1.0 数据结构
    if (raw.status === 'mastered') {
      return { stage: 4, nextReviewAt: Number.MAX_SAFE_INTEGER, addedAt: raw.addedAt || Date.now() };
    }
    return { stage: 0, nextReviewAt: 0, addedAt: raw.addedAt || Date.now() };
  }

  function loadStorage() {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme) {
        const idx = THEMES.findIndex((t) => t.id === savedTheme);
        if (idx >= 0) state.themeIdx = idx;
      }
    } catch (_) {}

    try {
      const rawH = localStorage.getItem(HISTORY_KEY);
      if (rawH) {
        const parsed = JSON.parse(rawH);
        if (Array.isArray(parsed)) {
          state.history = parsed.filter((c) => typeof c === 'string' && c.length > 0).slice(0, 16);
        }
      }
    } catch (_) {}

    try {
      const rawV = localStorage.getItem(VOCAB_KEY);
      if (rawV) {
        const parsed = JSON.parse(rawV);
        if (parsed && typeof parsed === 'object') {
          const normalized = {};
          for (const [ch, val] of Object.entries(parsed)) {
            if (ch && ch.length > 0) normalized[ch] = normalizeVocabEntry(val);
          }
          state.vocab = normalized;
        }
      }
    } catch (_) {}
  }

  function saveHistory(char) {
    state.history = [char, ...state.history.filter((c) => c !== char)].slice(0, 16);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    } catch (_) {}
  }

  function persistVocab() {
    try {
      localStorage.setItem(VOCAB_KEY, JSON.stringify(state.vocab));
    } catch (_) {}
    updateVocabBadge();
    updateFavButtonUI();
  }

  function isVocabDue(entry, now = Date.now()) {
    if (!entry) return false;
    return entry.stage < 4 && (entry.nextReviewAt || 0) <= now;
  }

  function isVocabMastered(entry) {
    return !!entry && entry.stage >= 4;
  }

  function getVocabStageLabel(entry, now = Date.now()) {
    if (!entry) return '';
    if (entry.stage >= 4) return '已牢记 ✓';
    if (isVocabDue(entry, now)) {
      return entry.stage === 0 ? '今日待复习' : `到期复习(${STAGE_DAYS[entry.stage]}天)`;
    }
    const daysLeft = Math.max(1, Math.ceil((entry.nextReviewAt - now) / DAY_MS));
    return `${daysLeft}天后复习`;
  }

  function addOrResetVocab(char) {
    if (!char) return;
    state.vocab[char] = {
      stage: 0,
      nextReviewAt: 0,
      addedAt: state.vocab[char]?.addedAt || Date.now(),
    };
    persistVocab();
  }

  function advanceVocabReview(char) {
    if (!char) return;
    const prev = state.vocab[char] || { stage: 0, nextReviewAt: 0, addedAt: Date.now() };
    const nextStage = Math.min(4, prev.stage + 1);
    const nextReviewAt =
      nextStage >= 4 ? Number.MAX_SAFE_INTEGER : Date.now() + STAGE_DAYS[nextStage] * DAY_MS;
    state.vocab[char] = {
      stage: nextStage,
      nextReviewAt,
      addedAt: prev.addedAt,
    };
    persistVocab();
  }

  function removeVocab(char) {
    if (!char) return;
    delete state.vocab[char];
    persistVocab();
  }

  function getVocabEntries(filter = 'all') {
    const now = Date.now();
    const entries = Object.entries(state.vocab)
      .map(([ch, info]) => ({ ch, ...info }))
      .sort((a, b) => {
        const aDue = isVocabDue(a, now) ? 1 : 0;
        const bDue = isVocabDue(b, now) ? 1 : 0;
        if (aDue !== bDue) return bDue - aDue;
        return (b.addedAt || 0) - (a.addedAt || 0);
      });
    if (filter === 'due') return entries.filter((e) => isVocabDue(e, now));
    if (filter === 'learning') return entries.filter((e) => e.stage < 4 && !isVocabDue(e, now));
    if (filter === 'mastered') return entries.filter((e) => e.stage >= 4);
    return entries;
  }

  function updateVocabBadge() {
    const dueCount = getVocabEntries('due').length;
    el.navVocabBadge.textContent = dueCount > 99 ? '99+' : String(dueCount);
    el.navVocabBadge.classList.toggle('hidden', dueCount === 0);
  }

  function updateFavButtonUI() {
    const entry = state.vocab[state.currentChar];
    if (entry) {
      el.favToggleBtn.classList.add('saved');
      el.favToggleBtn.textContent = entry.stage >= 4 ? '★ 已牢记' : '★ 生字本';
    } else {
      el.favToggleBtn.classList.remove('saved');
      el.favToggleBtn.textContent = '☆ 收藏';
    }
  }

  // ==================== A4 田字格字帖生成与打印 ====================
  async function printCopybook(title, rawChars) {
    const chars = Array.from(new Set(extractHanzi(Array.isArray(rawChars) ? rawChars.join('') : rawChars)));
    if (chars.length === 0) {
      showToast('没有可生成字帖的汉字');
      return;
    }

    showToast(`正在排版 ${chars.length} 字 A4 田字格字帖...`);

    const items = [];
    for (const ch of chars) {
      const data = await loadCharData(ch);
      items.push({
        ch,
        py: getPinyin(ch, true) || '',
        rad: data?.r || '',
        strokesCount: data?.strokes?.length || 0,
        strokes: data?.strokes || null,
      });
    }

    const transform = window.HanziWriter.getScalingTransform(100, 100, 10).transform;
    const COLS = 10; // 每行 10 格：1 格范字 + 3 格描红 + 6 格空白临摹

    function buildCellSvg(strokes, fillColor, fallbackCh) {
      let glyphHtml = '';
      if (strokes && strokes.length > 0 && fillColor) {
        const paths = strokes.map((d) => `<path d="${d}" fill="${fillColor}"/>`).join('');
        glyphHtml = `<g transform="${transform}">${paths}</g>`;
      } else if (fallbackCh && fillColor) {
        glyphHtml = `<text x="50" y="76" text-anchor="middle" font-size="72" font-family="KaiTi, STKaiti, serif" fill="${fillColor}">${fallbackCh}</text>`;
      }
      return `<svg viewBox="0 0 100 100" class="tz">
        <rect x="0.8" y="0.8" width="98.4" height="98.4" fill="#FFFFFF" stroke="#D9534F" stroke-width="1.3"/>
        <line x1="50" y1="1" x2="50" y2="99" stroke="#EAB8B5" stroke-width="0.8" stroke-dasharray="3,2.5"/>
        <line x1="1" y1="50" x2="99" y2="50" stroke="#EAB8B5" stroke-width="0.8" stroke-dasharray="3,2.5"/>
        ${glyphHtml}
      </svg>`;
    }

    const rowsHtml = items
      .map((item) => {
        const cells = [];
        for (let c = 0; c < COLS; c++) {
          let fill = null;
          if (c === 0) fill = '#1E1E1E';
          else if (c <= 3) fill = '#D4CFC7';
          cells.push(buildCellSvg(item.strokes, fill, item.ch));
        }
        const meta = [
          item.py ? `<b>${item.py}</b>` : '',
          item.rad ? `部首：${item.rad}` : '',
          item.strokesCount ? `共${item.strokesCount}画` : '',
        ]
          .filter(Boolean)
          .join(' &nbsp;·&nbsp; ');
        return `<div class="row-block">
          <div class="row-meta">${meta}</div>
          <div class="cells-row">${cells.join('')}</div>
        </div>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/>
<title>${title}</title>
<style>
  @page { size: A4 portrait; margin: 11mm 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 0; font-family: "PingFang SC","Microsoft YaHei",sans-serif; color: #222; background: #fff; }
  .sheet-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #D9534F; padding-bottom: 6px; margin-bottom: 10px; }
  .sheet-head h1 { margin: 0; font-size: 16pt; color: #222; }
  .sheet-head .info { font-size: 10pt; color: #666; }
  .row-block { page-break-inside: avoid; break-inside: avoid; margin-bottom: 9px; }
  .row-meta { font-size: 9.5pt; color: #555; margin-bottom: 3px; }
  .row-meta b { font-size: 11pt; color: #222; }
  .cells-row { display: grid; grid-template-columns: repeat(10, 1fr); gap: 0; border-right: 0.6px solid #D9534F; }
  .tz { width: 100%; height: auto; display: block; }
</style>
</head>
<body>
  <div class="sheet-head">
    <h1>${title}</h1>
    <div class="info">姓名：__________ &nbsp; 日期：____月____日</div>
  </div>
  ${rowsHtml}
</body>
</html>`;

    if (window.AndroidPrint && typeof window.AndroidPrint.printHtml === 'function') {
      window.AndroidPrint.printHtml(title, html);
    } else {
      const win = window.open('', '_blank');
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        setTimeout(() => win.print(), 300);
      } else {
        showToast('请允许弹出窗口以预览打印字帖');
      }
    }
  }

  // ==================== 导航切换 ====================
  function switchTab(tabName) {
    state.activeTab = tabName;
    if (tabName !== 'lookup') stopPlayback();

    el.tabLookup.classList.toggle('hidden', tabName !== 'lookup');
    el.tabSync.classList.toggle('hidden', tabName !== 'sync');
    el.tabVocab.classList.toggle('hidden', tabName !== 'vocab');

    el.navItems.forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tabName));

    if (tabName === 'sync') {
      renderSyncPage();
    } else if (tabName === 'vocab' && !dictation.active) {
      renderVocabPage();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ==================== 查字页渲染 ====================
  function renderQuickChips() {
    const hasHistory = state.history.length > 0;
    const list = hasHistory ? state.history : DEFAULT_EXAMPLES;
    el.quickLabel.textContent = hasHistory ? '最近查过' : '三年级示例';
    el.quickChips.innerHTML = '';

    list.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip' + (ch === state.currentChar ? ' active' : '');
      btn.textContent = ch;
      btn.addEventListener('click', () => selectCharacter(ch, { fromQuick: true }));
      el.quickChips.appendChild(btn);
    });
  }

  function renderMultiCharStrip() {
    if (state.multiChars.length <= 1) {
      el.multiCharStrip.classList.add('hidden');
      el.multiCharStrip.innerHTML = '';
      return;
    }

    el.multiCharStrip.classList.remove('hidden');
    el.multiCharStrip.innerHTML = '';
    state.multiChars.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'strip-char-btn' + (ch === state.currentChar ? ' active' : '');
      btn.textContent = ch;
      btn.setAttribute('aria-label', `查看第${idx + 1}个字：${ch}`);
      btn.addEventListener('click', () => selectCharacter(ch, { keepStrip: true }));
      el.multiCharStrip.appendChild(btn);
    });
  }

  function renderExamMeta(data) {
    if (!data || !Array.isArray(data.strokes)) {
      el.metaRadical.classList.add('hidden');
      el.metaRestStrokes.classList.add('hidden');
      el.metaStructure.classList.add('hidden');
      el.strokeCountBadge.textContent = '生僻字';
      return;
    }

    const total = data.strokes.length;
    el.strokeCountBadge.textContent = `共 ${total} 画`;

    if (data.r) {
      el.metaRadical.textContent = `部首：${data.r}`;
      el.metaRadical.classList.remove('hidden');
      if (typeof data.rc === 'number' && data.rc >= 0 && data.rc <= total) {
        const rest = Math.max(0, total - data.rc);
        el.metaRestStrokes.textContent = `除部首 ${rest} 画`;
        el.metaRestStrokes.classList.remove('hidden');
      } else {
        el.metaRestStrokes.classList.add('hidden');
      }
    } else {
      el.metaRadical.classList.add('hidden');
      el.metaRestStrokes.classList.add('hidden');
    }

    if (data.st) {
      el.metaStructure.textContent = data.st;
      el.metaStructure.classList.remove('hidden');
    } else {
      el.metaStructure.classList.add('hidden');
    }
  }

  function renderWordsAndConfusables(char, data) {
    const hasDef = !!(data && data.df);
    const hasPoly = !!(data && Array.isArray(data.pw) && data.pw.length >= 2);
    const hasSimpleWords = !!(data && Array.isArray(data.w) && data.w.length > 0);
    const hasWords = hasPoly || hasSimpleWords;
    const hasIdioms = !!(data && Array.isArray(data.id) && data.id.length > 0);
    const hasConfusables = !!(data && Array.isArray(data.cf) && data.cf.length > 0);

    if (!hasDef && !hasWords && !hasIdioms && !hasConfusables) {
      el.wordsCard.classList.add('hidden');
      return;
    }
    el.wordsCard.classList.remove('hidden');

    // 简明释义
    if (hasDef) {
      el.defSection.classList.remove('hidden');
      el.defText.textContent = data.df;
    } else {
      el.defSection.classList.add('hidden');
    }

    // 常用组词 & 多音字分组
    if (hasWords) {
      el.wordsSection.classList.remove('hidden');
      el.wordsContainer.innerHTML = '';

      if (hasPoly) {
        data.pw.forEach(([py, words]) => {
          const row = document.createElement('div');
          row.className = 'word-row';
          const tag = document.createElement('span');
          tag.className = 'poly-py-tag';
          tag.textContent = py;
          row.appendChild(tag);
          words.forEach((w) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'word-chip';
            btn.innerHTML = `<span>${w}</span><span class="mini-spk">🔊</span>`;
            btn.addEventListener('click', () => speakText(w));
            row.appendChild(btn);
          });
          el.wordsContainer.appendChild(row);
        });
      } else {
        const row = document.createElement('div');
        row.className = 'word-row';
        data.w.forEach((w) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'word-chip';
          btn.innerHTML = `<span>${w}</span><span class="mini-spk">🔊</span>`;
          btn.addEventListener('click', () => speakText(w));
          row.appendChild(btn);
        });
        el.wordsContainer.appendChild(row);
      }
    } else {
      el.wordsSection.classList.add('hidden');
    }

    // 四字成语（点击展开解读卡片）
    closeIdiomDetail();
    if (hasIdioms) {
      el.idiomsSection.classList.remove('hidden');
      el.idiomsContainer.innerHTML = '';
      data.id.forEach((idiom) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'word-chip idiom-chip';
        btn.innerHTML = `<span>${idiom}</span><span class="mini-spk">解</span>`;
        btn.addEventListener('click', () => openIdiomDetail(idiom, btn));
        el.idiomsContainer.appendChild(btn);
      });
    } else {
      el.idiomsSection.classList.add('hidden');
    }

    // 易混形近字
    if (hasConfusables) {
      el.confusablesSection.classList.remove('hidden');
      el.confusablesContainer.innerHTML = '';
      const group = [char, ...data.cf.filter((c) => c !== char)];
      group.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'confusable-btn' + (c === char ? ' current' : '');
        const py = getPinyin(c, true);
        btn.innerHTML = `<span>${c}</span><span class="cf-py">${py}</span>`;
        btn.addEventListener('click', () => {
          if (c !== state.currentChar) selectCharacter(c, { fromQuick: true });
        });
        el.confusablesContainer.appendChild(btn);
      });
    } else {
      el.confusablesSection.classList.add('hidden');
    }
  }

  function updatePlayButtonUI() {
    el.playPauseIcon.textContent = state.isPlaying ? '⏸' : '▶';
    el.playPauseLabel.textContent = state.isPlaying ? '暂停' : '播放笔顺';
  }

  function getStrokeLabel(step) {
    const sn = state.currentData?.sn;
    return Array.isArray(sn) && sn[step - 1] ? sn[step - 1] : '';
  }

  function updateStepIndicator(step, total) {
    if (!total || step <= 0) {
      el.stepIndicator.classList.add('hidden');
      el.stepIndicator.textContent = '';
    } else {
      const name = getStrokeLabel(step);
      el.stepIndicator.classList.remove('hidden');
      el.stepIndicator.textContent = name ? `第 ${step}/${total} 笔 · ${name}` : `第 ${step} / ${total} 笔`;
    }
  }

  function highlightBreakdownTile(stepIndex) {
    const tiles = el.breakdownGrid.querySelectorAll('.step-tile');
    tiles.forEach((tile, idx) => tile.classList.toggle('active', idx + 1 === stepIndex));
  }

  function stopPlayback() {
    state.playSessionId += 1;
    state.isPlaying = false;
    if (state.writer) {
      try {
        state.writer.pauseAnimation();
        state.writer.cancelQuiz();
      } catch (_) {}
    }
    updatePlayButtonUI();
  }

  function setPracticeMode(mode) {
    state.practiceMode = mode;
    el.modeTabBtns.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const isWriting = mode === 'trace' || mode === 'dictate';
    el.mainGridBox.classList.toggle('is-writing', isWriting);
    if (!state.currentData) return;

    stopPlayback();
    if (mode === 'demo') {
      el.controlsPanel.classList.remove('hidden');
      el.practicePanel.classList.add('hidden');
      mountWriter(state.currentChar, state.currentData);
      playFromStep(1);
    } else {
      el.controlsPanel.classList.add('hidden');
      el.practicePanel.classList.remove('hidden');
      el.practiceSwitchBtn.textContent = mode === 'trace' ? '去挑战默写' : '切回描红';
      startQuizMode(mode);
    }
  }

  function setPracticePrompt(text, tone = '') {
    el.practicePrompt.textContent = text;
    el.practicePrompt.className = 'practice-prompt' + (tone ? ` ${tone}` : '');
  }

  function startQuizMode(mode) {
    if (!state.currentData) return;
    const total = state.currentData.strokes.length;
    const showOutline = mode === 'trace';
    const theme = getTheme();

    el.hanziTarget.innerHTML = '';
    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    const writer = window.HanziWriter.create(el.hanziTarget, state.currentChar, {
      width: size,
      height: size,
      padding: padding,
      showOutline: showOutline,
      showCharacter: false,
      outlineColor: theme.outline,
      strokeColor: theme.stroke,
      drawingColor: '#1E6B5A',
      highlightColor: '#D93829',
      drawingWidth: Math.round(size * 0.078),
      showHintAfterMisses: 2,
      highlightOnComplete: true,
      leniency: 1.25,
      charDataLoader: () => state.currentData,
    });
    state.writer = writer;
    state.quizStrokeIndex = 0;

    const firstStrokeName = getStrokeLabel(1);
    updateStepIndicator(1, total);
    highlightBreakdownTile(1);
    setPracticePrompt(
      mode === 'trace'
        ? `描红练习：请写第 1 笔${firstStrokeName ? `「${firstStrokeName}」` : ''}`
        : `默写挑战（已隐藏底稿）：请写出第 1 笔${firstStrokeName ? `「${firstStrokeName}」` : ''}`
    );

    writer.quiz({
      onMistake: (strokeData) => {
        const step = strokeData.strokeNum + 1;
        const sName = getStrokeLabel(step);
        setPracticePrompt(
          `笔顺或方向不太对，再试一次：第 ${step} 笔${sName ? `「${sName}」` : ''}`,
          'warn'
        );
      },
      onCorrectStroke: (strokeData) => {
        const nextStep = strokeData.strokeNum + 2;
        state.quizStrokeIndex = strokeData.strokeNum + 1;
        if (nextStep <= total) {
          const sName = getStrokeLabel(nextStep);
          updateStepIndicator(nextStep, total);
          highlightBreakdownTile(nextStep);
          setPracticePrompt(
            `写得真好！继续第 ${nextStep} 笔${sName ? `「${sName}」` : ''}（已完成 ${nextStep - 1}/${total}）`
          );
        }
      },
      onComplete: (summaryData) => {
        updateStepIndicator(total, total);
        highlightBreakdownTile(total);
        const mistakes = summaryData.totalMistakes || 0;
        const label = mode === 'dictate' ? '默写' : '描红';
        setPracticePrompt(
          mistakes === 0
            ? `太棒了！一笔没错完成「${state.currentChar}」的${label}！`
            : `完成「${state.currentChar}」的${label}（失误 ${mistakes} 次，再练一遍更牢！）`,
          'success'
        );
      },
    });
  }

  function mountWriter(char, data) {
    el.hanziTarget.innerHTML = '';
    state.writer = null;

    if (!data || !Array.isArray(data.strokes) || data.strokes.length === 0) {
      el.hanziTarget.classList.add('hidden');
      el.fallbackChar.textContent = char;
      el.fallbackChar.classList.remove('hidden');
      el.fallbackNotice.classList.remove('hidden');
      el.modeTabs.classList.add('hidden');
      el.controlsPanel.classList.add('hidden');
      el.practicePanel.classList.add('hidden');
      el.breakdownCard.classList.add('hidden');
      el.mainGridBox.classList.remove('is-writing');
      updateStepIndicator(0, 0);
      return;
    }

    el.hanziTarget.classList.remove('hidden');
    el.fallbackChar.classList.add('hidden');
    el.fallbackNotice.classList.add('hidden');
    el.modeTabs.classList.remove('hidden');
    el.breakdownCard.classList.remove('hidden');

    const theme = getTheme();
    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    state.writer = window.HanziWriter.create(el.hanziTarget, char, {
      width: size,
      height: size,
      padding: padding,
      showOutline: true,
      showCharacter: true,
      outlineColor: theme.outline,
      strokeColor: theme.stroke,
      radicalColor: theme.stroke,
      highlightColor: '#D93829',
      strokeAnimationSpeed: state.speed,
      delayBetweenStrokes: Math.round(320 / Math.sqrt(state.speed)),
      delayBetweenLoops: 1200,
      charDataLoader: () => data,
    });
  }

  async function playFromStep(startStep = 1) {
    if (!state.writer || !state.currentData) return;
    const total = state.currentData.strokes.length;
    const sessionId = ++state.playSessionId;
    state.isPlaying = true;
    updatePlayButtonUI();

    const runCycle = async (fromStep) => {
      if (sessionId !== state.playSessionId) return;
      await renderStaticUpTo(fromStep - 1, false, sessionId);
      if (sessionId !== state.playSessionId) return;

      for (let step = fromStep; step <= total; step++) {
        if (sessionId !== state.playSessionId) return;
        state.currentStep = step;
        updateStepIndicator(step, total);
        highlightBreakdownTile(step);

        await new Promise((resolve) => state.writer.animateStroke(step - 1, { onComplete: resolve }));
        if (sessionId !== state.playSessionId) return;

        if (step < total) {
          await new Promise((r) => setTimeout(r, Math.round(280 / state.speed)));
        }
      }

      if (sessionId !== state.playSessionId) return;

      if (state.loop) {
        await new Promise((r) => setTimeout(r, 950));
        if (sessionId === state.playSessionId) runCycle(1);
      } else {
        state.isPlaying = false;
        updatePlayButtonUI();
      }
    };

    runCycle(Math.max(1, Math.min(startStep, total)));
  }

  async function renderStaticUpTo(count, animateLast = false, guardSessionId = null) {
    if (!state.currentData) return;
    const mySession = guardSessionId ?? ++state.playSessionId;
    const total = state.currentData.strokes.length;
    const clamped = Math.max(0, Math.min(count, total));
    const theme = getTheme();

    el.hanziTarget.innerHTML = '';
    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    const writer = window.HanziWriter.create(el.hanziTarget, state.currentChar, {
      width: size,
      height: size,
      padding: padding,
      showOutline: true,
      showCharacter: false,
      outlineColor: theme.outline,
      strokeColor: theme.stroke,
      highlightColor: '#D93829',
      strokeAnimationSpeed: state.speed,
      delayBetweenStrokes: 0,
      charDataLoader: () => state.currentData,
    });
    state.writer = writer;

    const staticCount = animateLast ? Math.max(0, clamped - 1) : clamped;
    if (staticCount > 0) {
      writer._options.strokeAnimationSpeed = 10000;
      for (let i = 0; i < staticCount; i++) {
        if (mySession !== state.playSessionId) return;
        await new Promise((resolve) => writer.animateStroke(i, { onComplete: resolve }));
      }
      writer._options.strokeAnimationSpeed = state.speed;
    }

    if (mySession !== state.playSessionId) return;

    if (animateLast && clamped >= 1) {
      state.currentStep = clamped;
      updateStepIndicator(clamped, total);
      highlightBreakdownTile(clamped);
      await new Promise((resolve) => writer.animateStroke(clamped - 1, { onComplete: resolve }));
    }
  }

  function renderBreakdownGrid(data) {
    el.breakdownGrid.innerHTML = '';
    if (!data || !Array.isArray(data.strokes)) return;

    const theme = getTheme();
    const strokes = data.strokes;
    const medians = data.medians || [];
    const strokeNames = Array.isArray(data.sn) ? data.sn : [];
    const total = strokes.length;
    el.breakdownTitle.textContent = `逐笔拆解（共 ${total} 笔）`;

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const isMi = state.gridMode === 'mi';
    const transformData = window.HanziWriter.getScalingTransform(1024, 1024, 88);
    const dashColor = theme.id === 'night' ? '#5B3E3B' : '#F0CFC9';

    strokes.forEach((_, stepIdx) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'step-tile';
      const sName = strokeNames[stepIdx] || '';
      tile.setAttribute('aria-label', `第 ${stepIdx + 1} 笔 ${sName}，点击演示`);

      const numBadge = document.createElement('span');
      numBadge.className = 'step-tile-num';
      numBadge.textContent = String(stepIdx + 1);
      tile.appendChild(numBadge);

      if (sName) {
        const nameBadge = document.createElement('span');
        nameBadge.className = 'step-tile-name';
        nameBadge.textContent = sName;
        tile.appendChild(nameBadge);
      }

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 1024 1024');

      const addLine = (x1, y1, x2, y2, stroke, width, dash) => {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);
        line.setAttribute('stroke', stroke);
        line.setAttribute('stroke-width', width);
        if (dash) line.setAttribute('stroke-dasharray', dash);
        svg.appendChild(line);
      };

      addLine('512', '0', '512', '1024', dashColor, '10', '34,26');
      addLine('0', '512', '1024', '512', dashColor, '10', '34,26');
      if (isMi) {
        addLine('0', '0', '1024', '1024', dashColor, '8', '30,28');
        addLine('1024', '0', '0', '1024', dashColor, '8', '30,28');
      }

      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('transform', transformData.transform);

      strokes.forEach((d) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', theme.outline);
        g.appendChild(p);
      });

      for (let j = 0; j < stepIdx; j++) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', strokes[j]);
        p.setAttribute('fill', theme.done);
        g.appendChild(p);
      }

      const activePath = document.createElementNS(SVG_NS, 'path');
      activePath.setAttribute('d', strokes[stepIdx]);
      activePath.setAttribute('fill', '#E24536');
      g.appendChild(activePath);

      if (medians[stepIdx] && medians[stepIdx].length > 0) {
        const [sx, sy] = medians[stepIdx][0];
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', String(sx));
        dot.setAttribute('cy', String(sy));
        dot.setAttribute('r', '34');
        dot.setAttribute('fill', '#1E8E5A');
        dot.setAttribute('stroke', '#FFFFFF');
        dot.setAttribute('stroke-width', '14');
        g.appendChild(dot);
      }

      svg.appendChild(g);
      tile.appendChild(svg);

      tile.addEventListener('click', () => {
        if (state.practiceMode !== 'demo') {
          state.practiceMode = 'demo';
          el.modeTabBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === 'demo'));
          el.mainGridBox.classList.remove('is-writing');
          el.controlsPanel.classList.remove('hidden');
          el.practicePanel.classList.add('hidden');
        }
        stopPlayback();
        renderStaticUpTo(stepIdx + 1, true);
      });

      el.breakdownGrid.appendChild(tile);
    });
  }

  async function selectCharacter(char, options = {}) {
    if (!char) return;
    stopPlayback();

    state.currentChar = char;
    state.currentStep = 0;
    updateStepIndicator(0, 0);
    state.practiceMode = 'demo';
    el.modeTabBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === 'demo'));
    el.mainGridBox.classList.remove('is-writing');
    el.controlsPanel.classList.remove('hidden');
    el.practicePanel.classList.add('hidden');

    if (!options.keepStrip && options.fromQuick) {
      state.multiChars = [];
      el.charInput.value = char;
      updateClearBtnVisibility();
    }

    if (!options.skipHistory) saveHistory(char);

    renderMultiCharStrip();
    renderQuickChips();
    updateFavButtonUI();

    el.pinyinText.textContent = getPinyin(char) || char;
    el.strokeCountBadge.textContent = '加载中...';

    const data = await loadCharData(char);
    if (state.currentChar !== char) return;

    state.currentData = data;
    renderExamMeta(data);
    renderWordsAndConfusables(char, data);
    mountWriter(char, data);
    renderBreakdownGrid(data);

    if (data && data.strokes && data.strokes.length > 0 && state.activeTab === 'lookup') {
      setTimeout(() => {
        if (state.currentChar === char && !state.isPlaying && state.practiceMode === 'demo' && state.activeTab === 'lookup') {
          playFromStep(1);
        }
      }, 160);
    }
  }

  function handleSearchInput(rawText, isSubmit = false) {
    const chars = extractHanzi(rawText);
    if (chars.length === 0) {
      // 如果用户输入了纯拼音（如 "bian"），贴心地打开拼音反查字典并填入！
      const trimmed = (rawText || '').trim().toLowerCase();
      if (isSubmit && /^[a-zü]{1,6}$/.test(trimmed)) {
        openDictModal('pinyin', trimmed);
        return;
      }
      if (isSubmit) el.charInput.focus();
      return;
    }
    state.multiChars = chars;
    selectCharacter(chars[0], { keepStrip: true });
    if (isSubmit) el.charInput.blur();
  }

  function updateClearBtnVisibility() {
    el.clearBtn.classList.toggle('hidden', el.charInput.value.length === 0);
  }

  function toggleGridMode() {
    state.gridMode = state.gridMode === 'tian' ? 'mi' : 'tian';
    const isMi = state.gridMode === 'mi';
    el.gridModeBtn.textContent = isMi ? '米字格' : '田字格';
    el.mainGridBox.classList.toggle('mode-tian', !isMi);
    el.zoomGridBox.classList.toggle('mode-tian', !isMi);
    if (state.currentData) {
      renderBreakdownGrid(state.currentData);
      if (state.currentStep > 0) highlightBreakdownTile(state.currentStep);
    }
  }

  // ==================== 离线字典反查（部首查字 / 拼音查字） ====================
  async function openDictModal(initialMode = 'radical', initialPinyin = '') {
    el.dictModal.classList.remove('hidden');
    await setDictMode(initialMode);
    if (initialMode === 'pinyin' && initialPinyin) {
      el.pyFilterInput.value = initialPinyin;
      renderPinyinLookup(initialPinyin);
    }
  }

  function closeDictModal() {
    el.dictModal.classList.add('hidden');
  }

  async function setDictMode(mode) {
    dictUI.mode = mode;
    el.dictTabBtns.forEach((b) => b.classList.toggle('active', b.dataset.dictmode === mode));
    el.dictRadicalPane.classList.toggle('hidden', mode !== 'radical');
    el.dictPinyinPane.classList.toggle('hidden', mode !== 'pinyin');

    if (mode === 'radical') {
      await loadRadicalIndex();
      renderRadicalStrokeBar();
    } else {
      await loadPinyinIndex();
      renderPinyinLetters();
      renderPinyinLookup(el.pyFilterInput.value.trim().toLowerCase());
    }
  }

  function renderRadicalStrokeBar() {
    const counts = Object.keys(radicalIndexData || {}).sort((a, b) => Number(a) - Number(b));
    if (!counts.includes(dictUI.radStroke) && counts.length > 0) dictUI.radStroke = counts[0];
    el.radCountRow.innerHTML = '';
    counts.forEach((rc) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (rc === dictUI.radStroke ? ' active' : '');
      btn.textContent = `${rc}画`;
      btn.addEventListener('click', () => {
        dictUI.radStroke = rc;
        dictUI.selectedRad = '';
        renderRadicalStrokeBar();
      });
      el.radCountRow.appendChild(btn);
    });
    renderRadicalGrid();
  }

  function renderRadicalGrid() {
    const radsObj = radicalIndexData?.[dictUI.radStroke] || {};
    const rads = Object.keys(radsObj);
    if (!dictUI.selectedRad || !radsObj[dictUI.selectedRad]) {
      dictUI.selectedRad = rads[0] || '';
      dictUI.selectedRest = 'all';
    }
    el.radListGrid.innerHTML = '';
    rads.forEach((rad) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rad-btn' + (rad === dictUI.selectedRad ? ' active' : '');
      btn.textContent = rad;
      btn.addEventListener('click', () => {
        dictUI.selectedRad = rad;
        dictUI.selectedRest = 'all';
        renderRadicalGrid();
      });
      el.radListGrid.appendChild(btn);
    });
    renderRadicalResultChars();
  }

  function renderRadicalResultChars() {
    const restMap = radicalIndexData?.[dictUI.radStroke]?.[dictUI.selectedRad];
    if (!restMap) {
      el.radResultArea.classList.add('hidden');
      return;
    }
    el.radResultArea.classList.remove('hidden');
    const restKeys = Object.keys(restMap).sort((a, b) => Number(a) - Number(b));
    const totalChars = restKeys.reduce((s, k) => s + Array.from(restMap[k]).length, 0);
    el.radResultHeader.textContent = `部首「${dictUI.selectedRad}」（共 ${totalChars} 字）· 按除部首画数筛选：`;

    el.radRestRow.innerHTML = '';
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'seg-btn' + (dictUI.selectedRest === 'all' ? ' active' : '');
    allBtn.textContent = '全部';
    allBtn.addEventListener('click', () => {
      dictUI.selectedRest = 'all';
      renderRadicalResultChars();
    });
    el.radRestRow.appendChild(allBtn);

    restKeys.forEach((rk) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (dictUI.selectedRest === rk ? ' active' : '');
      btn.textContent = `${rk}画`;
      btn.addEventListener('click', () => {
        dictUI.selectedRest = rk;
        renderRadicalResultChars();
      });
      el.radRestRow.appendChild(btn);
    });

    const chosenKeys = dictUI.selectedRest === 'all' ? restKeys : [dictUI.selectedRest];
    const charList = [];
    chosenKeys.forEach((rk) => {
      for (const ch of Array.from(restMap[rk] || '')) charList.push(ch);
    });

    el.radCharsGrid.innerHTML = '';
    charList.slice(0, 120).forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dict-char-btn';
      btn.textContent = ch;
      btn.addEventListener('click', () => {
        closeDictModal();
        switchTab('lookup');
        selectCharacter(ch, { fromQuick: true });
      });
      el.radCharsGrid.appendChild(btn);
    });
  }

  function renderPinyinLetters() {
    const letters = 'abcdefghjklmnopqrstwxyz'.split('');
    el.pyLetterRow.innerHTML = '';
    letters.forEach((ltr) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (ltr === dictUI.selectedLetter ? ' active' : '');
      btn.textContent = ltr.toUpperCase();
      btn.addEventListener('click', () => {
        dictUI.selectedLetter = ltr;
        dictUI.selectedSyllable = '';
        el.pyFilterInput.value = '';
        renderPinyinLetters();
        renderPinyinLookup('');
      });
      el.pyLetterRow.appendChild(btn);
    });
  }

  function renderPinyinLookup(query) {
    const allKeys = Object.keys(pinyinIndexData || {});
    const cleanQ = (query || '').toLowerCase().replace(/ü/g, 'v').replace(/[^a-z]/g, '');

    let matchedSyllables;
    if (cleanQ) {
      matchedSyllables = allKeys.filter((k) => k.startsWith(cleanQ));
      if (matchedSyllables.length === 0) {
        matchedSyllables = allKeys.filter((k) => k.includes(cleanQ));
      }
    } else {
      matchedSyllables = allKeys.filter((k) => k.startsWith(dictUI.selectedLetter));
    }

    if (!dictUI.selectedSyllable || !matchedSyllables.includes(dictUI.selectedSyllable)) {
      dictUI.selectedSyllable = matchedSyllables[0] || '';
    }

    el.pySyllablesRow.innerHTML = '';
    matchedSyllables.slice(0, 30).forEach((syl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (syl === dictUI.selectedSyllable ? ' active' : '');
      btn.textContent = syl.replace(/v/g, 'ü');
      btn.addEventListener('click', () => {
        dictUI.selectedSyllable = syl;
        renderPinyinLookup(query);
      });
      el.pySyllablesRow.appendChild(btn);
    });

    el.pyResultsArea.innerHTML = '';
    const toneObj = pinyinIndexData?.[dictUI.selectedSyllable];
    if (!toneObj) {
      el.pyResultsArea.innerHTML = '<div class="empty-state">未找到该拼音，请检查拼写（例如输入 bian、chao）。</div>';
      return;
    }

    Object.entries(toneObj).forEach(([toned, charsStr]) => {
      const group = document.createElement('div');
      group.className = 'py-tone-group';
      const title = document.createElement('div');
      title.className = 'py-tone-title';
      title.textContent = toned;
      group.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'dict-chars-grid';
      Array.from(charsStr).slice(0, 60).forEach((ch) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dict-char-btn';
        btn.textContent = ch;
        btn.addEventListener('click', () => {
          closeDictModal();
          switchTab('lookup');
          selectCharacter(ch, { fromQuick: true });
        });
        grid.appendChild(btn);
      });
      group.appendChild(grid);
      el.pyResultsArea.appendChild(group);
    });
  }

  // ==================== 3~6 年级同步字词页 ====================
  async function renderSyncPage() {
    const data = await loadSyncGradesData();
    const grade = (data.grades || []).find((g) => g.id === state.syncGradeId) || data.grades?.[0];
    if (!grade) return;
    const term = grade.terms[state.syncTermIdx] || grade.terms[0];
    if (!term) return;

    el.gradeBtns.forEach((b) => b.classList.toggle('active', b.dataset.grade === grade.id));
    el.termBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.termIdx) === state.syncTermIdx));

    let totalLessons = 0;
    const uniqueChars = new Set();
    let masteredCount = 0;

    term.units.forEach((u) => {
      totalLessons += u.lessons.length;
      u.lessons.forEach((l) => {
        for (const ch of extractHanzi(l.chars)) uniqueChars.add(ch);
      });
    });
    uniqueChars.forEach((ch) => {
      if (isVocabMastered(state.vocab[ch])) masteredCount++;
    });

    el.syncStats.textContent = `${term.title} · ${term.subtitle} · 共 ${totalLessons} 课 ${uniqueChars.size} 字（已牢记 ${masteredCount} 字）`;
    el.syncUnitsList.innerHTML = '';

    term.units.forEach((unit) => {
      const card = document.createElement('section');
      card.className = 'card unit-card';

      const title = document.createElement('h2');
      title.className = 'unit-title';
      title.textContent = unit.name;
      card.appendChild(title);

      unit.lessons.forEach((lesson) => {
        const block = document.createElement('div');
        block.className = 'lesson-block';
        const chars = Array.from(new Set(extractHanzi(lesson.chars)));
        const words = Array.isArray(lesson.words) ? lesson.words : [];

        const head = document.createElement('div');
        head.className = 'lesson-head';
        const lTitle = document.createElement('span');
        lTitle.className = 'lesson-title';
        lTitle.textContent = `${lesson.title}（${chars.length}字）`;
        head.appendChild(lTitle);

        const tools = document.createElement('div');
        tools.className = 'lesson-tools';

        const charDictBtn = document.createElement('button');
        charDictBtn.type = 'button';
        charDictBtn.className = 'lesson-tool-btn accent';
        charDictBtn.textContent = '🔊 字听写';
        charDictBtn.addEventListener('click', () => startDictationSession(chars, `${lesson.title} 生字听写`));
        tools.appendChild(charDictBtn);

        if (words.length > 0) {
          const wordDictBtn = document.createElement('button');
          wordDictBtn.type = 'button';
          wordDictBtn.className = 'lesson-tool-btn accent';
          wordDictBtn.textContent = '🔊 词听写';
          wordDictBtn.addEventListener('click', () => startDictationSession(words, `${lesson.title} 词语听写`));
          tools.appendChild(wordDictBtn);
        }

        const printBtn = document.createElement('button');
        printBtn.type = 'button';
        printBtn.className = 'lesson-tool-btn';
        printBtn.textContent = '🖨 字帖';
        printBtn.addEventListener('click', () => printCopybook(`${term.title} ${lesson.title} 练字帖`, chars));
        tools.appendChild(printBtn);

        head.appendChild(tools);
        block.appendChild(head);

        // 会写字按钮
        const grid = document.createElement('div');
        grid.className = 'lesson-chars-grid';
        chars.forEach((ch) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          const v = state.vocab[ch];
          btn.className = 'lesson-char-btn' + (isVocabMastered(v) ? ' mastered' : '');
          btn.textContent = ch;
          if (isVocabMastered(v)) {
            const dot = document.createElement('span');
            dot.className = 'status-dot ok';
            dot.textContent = '✓';
            btn.appendChild(dot);
          } else if (v) {
            const dot = document.createElement('span');
            dot.className = 'status-dot star';
            dot.textContent = '★';
            btn.appendChild(dot);
          }
          btn.addEventListener('click', () => {
            state.multiChars = chars;
            el.charInput.value = chars.join('');
            updateClearBtnVisibility();
            switchTab('lookup');
            selectCharacter(ch, { keepStrip: true });
          });
          grid.appendChild(btn);
        });
        block.appendChild(grid);

        // 重点词语条
        if (words.length > 0) {
          const wStrip = document.createElement('div');
          wStrip.className = 'lesson-words-strip';
          words.forEach((w) => {
            const wBtn = document.createElement('button');
            wBtn.type = 'button';
            wBtn.className = 'lesson-word-pill';
            wBtn.textContent = w;
            wBtn.addEventListener('click', () => {
              speakText(w);
              const wChars = extractHanzi(w);
              if (wChars.length > 0) {
                state.multiChars = wChars;
                el.charInput.value = w;
                updateClearBtnVisibility();
                switchTab('lookup');
                selectCharacter(wChars[0], { keepStrip: true });
              }
            });
            wStrip.appendChild(wBtn);
          });
          block.appendChild(wStrip);
        }

        card.appendChild(block);
      });

      el.syncUnitsList.appendChild(card);
    });
  }

  // ==================== 生字本 & 艾宾浩斯复习 ====================
  function renderVocabPage() {
    el.vocabMainView.classList.remove('hidden');
    el.dictationView.classList.add('hidden');

    const now = Date.now();
    const due = getVocabEntries('due');
    const learning = getVocabEntries('learning');
    const mastered = getVocabEntries('mastered');
    el.vocabSummaryText.textContent = `今日待复习 ${due.length} 字 · 巩固中 ${learning.length} 字 · 已牢记 ${mastered.length} 字`;

    el.vocabFilterBtns.forEach((b) => b.classList.toggle('active', b.dataset.vfilter === state.vocabFilter));

    const list = getVocabEntries(state.vocabFilter);
    el.vocabGrid.innerHTML = '';

    if (list.length === 0) {
      el.vocabEmptyState.classList.remove('hidden');
      return;
    }
    el.vocabEmptyState.classList.add('hidden');

    list.forEach((entry) => {
      const { ch } = entry;
      const dueNow = isVocabDue(entry, now);
      const isMast = isVocabMastered(entry);

      const card = document.createElement('div');
      card.className = 'vocab-item' + (isMast ? ' mastered' : dueNow ? ' due' : '');

      const stageTag = document.createElement('span');
      stageTag.className = 'vocab-stage-tag';
      stageTag.textContent = getVocabStageLabel(entry, now);
      card.appendChild(stageTag);

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'vocab-char-trigger';
      trigger.innerHTML = `<span class="vocab-char-big">${ch}</span><span class="vocab-char-py">${getPinyin(ch, true)}</span>`;
      trigger.addEventListener('click', () => {
        switchTab('lookup');
        selectCharacter(ch, { fromQuick: true });
      });
      card.appendChild(trigger);

      const actRow = document.createElement('div');
      actRow.className = 'vocab-item-actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'mini-act-btn' + (isMast ? '' : ' ok');
      toggleBtn.textContent = isMast ? '重练' : '会了';
      toggleBtn.addEventListener('click', () => {
        if (isMast) addOrResetVocab(ch);
        else advanceVocabReview(ch);
        renderVocabPage();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-act-btn';
      delBtn.textContent = '移除';
      delBtn.addEventListener('click', () => {
        removeVocab(ch);
        renderVocabPage();
      });

      actRow.appendChild(toggleBtn);
      actRow.appendChild(delBtn);
      card.appendChild(actRow);
      el.vocabGrid.appendChild(card);
    });
  }

  // ==================== 听写系统（单字/整词 + 手动/自动连播） ====================
  function clearAutoTimers() {
    if (dictation.autoTimer) {
      clearInterval(dictation.autoTimer);
      dictation.autoTimer = null;
    }
    if (dictation.autoSecondReadTimer) {
      clearTimeout(dictation.autoSecondReadTimer);
      dictation.autoSecondReadTimer = null;
    }
  }

  async function buildDictationSpeech(item) {
    const chars = extractHanzi(item);
    if (chars.length === 1) {
      const data = await loadCharData(chars[0]);
      const primaryWord = data?.w?.[0] || '';
      return {
        phrase: primaryWord ? `${primaryWord}的${chars[0]}，${chars[0]}` : `${chars[0]}，${chars[0]}`,
        label: primaryWord ? `听读：${primaryWord}` : '再报读一遍',
        data,
      };
    }
    return {
      phrase: `${item}，${item}`,
      label: `听读词语（${chars.length}字）`,
      data: null,
    };
  }

  function updateDictationModeUI() {
    el.dictModeBtns.forEach((b) => b.classList.toggle('active', b.dataset.dmode === dictation.mode));
    el.autoIntervalGroup.classList.toggle('hidden', dictation.mode !== 'auto');
    el.dictSecBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.dsec) === dictation.autoIntervalSec));
  }

  async function startDictationSession(items, title = '生字本听写') {
    const clean = Array.from(new Set((items || []).map((s) => String(s).trim()).filter(Boolean)));
    if (clean.length === 0) {
      showToast('没有可听写的字词');
      return;
    }

    clearAutoTimers();
    dictation.active = true;
    dictation.autoPaused = false;
    dictation.title = title;
    dictation.queue = clean;
    dictation.index = 0;
    dictation.right = [];
    dictation.wrong = [];
    dictation.batchWrongSet = new Set();
    dictation.revealed = false;

    switchTab('vocab');
    el.vocabMainView.classList.add('hidden');
    el.dictationView.classList.remove('hidden');
    el.dictationConfigBar.classList.remove('hidden');
    el.dictationBatchCheckBody.classList.add('hidden');
    el.dictationSummaryBody.classList.add('hidden');
    el.dictationSourceTitle.textContent = title;
    updateDictationModeUI();

    if (dictation.mode === 'auto') {
      el.dictationActiveBody.classList.add('hidden');
      el.dictationAutoBody.classList.remove('hidden');
      await runAutoDictationItem();
    } else {
      el.dictationAutoBody.classList.add('hidden');
      el.dictationActiveBody.classList.remove('hidden');
      await renderCurrentManualItem();
    }
  }

  async function renderCurrentManualItem() {
    clearAutoTimers();
    if (dictation.index >= dictation.queue.length) {
      showDictationSummary();
      return;
    }

    const item = dictation.queue[dictation.index];
    const chars = extractHanzi(item);
    dictation.revealed = false;

    el.dictationProgressLabel.textContent = `第 ${dictation.index + 1} / ${dictation.queue.length} 题`;
    el.dictationAnswerWrap.classList.add('hidden');
    el.dictationRevealRow.classList.remove('hidden');
    el.dictationJudgeRow.classList.add('hidden');
    el.dictationHintText.classList.add('hidden');
    el.dictationHintToggleBtn.textContent = '显示拼音提示';

    const speech = await buildDictationSpeech(item);
    const py = getPinyin(item);

    if (chars.length === 1 && speech.data) {
      const parts = [py || item];
      if (speech.data.r) parts.push(`${speech.data.r}部`);
      if (speech.data.strokes?.length) parts.push(`共${speech.data.strokes.length}画`);
      el.dictationHintText.textContent = parts.join(' · ');
      el.dictationAnswerWords.textContent = speech.data.w?.length ? `组词：${speech.data.w.slice(0, 3).join('、')}` : '';
    } else {
      el.dictationHintText.textContent = `${py}（共 ${chars.length} 字）`;
      el.dictationAnswerWords.textContent = '';
    }

    el.dictationAnswerCharsRow.innerHTML = '';
    chars.forEach((ch) => {
      const box = document.createElement('div');
      box.className = 'dictation-mini-stage';
      box.innerHTML = `<span>${ch}</span>`;
      el.dictationAnswerCharsRow.appendChild(box);
    });
    el.dictationAnswerPinyin.textContent = py || item;

    dictation.currentPromptPhrase = speech.phrase;
    el.dictationSpeakText.textContent = speech.label;
    speakText(speech.phrase);
  }

  async function runAutoDictationItem() {
    clearAutoTimers();
    if (!dictation.active || dictation.mode !== 'auto') return;
    if (dictation.index >= dictation.queue.length) {
      openBatchCheckView();
      return;
    }

    const item = dictation.queue[dictation.index];
    const speech = await buildDictationSpeech(item);
    dictation.currentPromptPhrase = speech.phrase;
    dictation.autoRemaining = dictation.autoIntervalSec;
    dictation.autoPaused = false;
    el.autoPauseBtn.textContent = '⏸ 暂停连播';

    el.dictationProgressLabel.textContent = `第 ${dictation.index + 1} / ${dictation.queue.length} 题`;
    el.autoCountdownNum.textContent = `${dictation.autoRemaining}s`;
    el.autoStatusSub.textContent = `正在播报第 ${dictation.index + 1} 题（第 1 遍）`;

    speakText(`第${dictation.index + 1}个，${speech.phrase}`);

    dictation.autoSecondReadTimer = setTimeout(() => {
      if (!dictation.active || dictation.autoPaused || dictation.mode !== 'auto') return;
      el.autoStatusSub.textContent = `正在播报第 ${dictation.index + 1} 题（第 2 遍）`;
      speakText(speech.phrase);
    }, 2600);

    dictation.autoTimer = setInterval(() => {
      if (!dictation.active || dictation.autoPaused || dictation.mode !== 'auto') return;
      dictation.autoRemaining -= 1;
      if (dictation.autoRemaining <= 0) {
        clearAutoTimers();
        dictation.index += 1;
        runAutoDictationItem();
      } else {
        el.autoCountdownNum.textContent = `${dictation.autoRemaining}s`;
      }
    }, 1000);
  }

  function openBatchCheckView() {
    clearAutoTimers();
    stopSpeaking();
    el.dictationConfigBar.classList.add('hidden');
    el.dictationActiveBody.classList.add('hidden');
    el.dictationAutoBody.classList.add('hidden');
    el.dictationSummaryBody.classList.add('hidden');
    el.dictationBatchCheckBody.classList.remove('hidden');

    dictation.batchWrongSet = new Set();
    el.batchCheckGrid.innerHTML = '';

    dictation.queue.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'batch-check-item';
      const py = getPinyin(item);
      btn.innerHTML = `
        <span class="batch-item-word">${item}</span>
        <span class="batch-item-py">${idx + 1}. ${py}</span>
        <span class="batch-item-flag">✓ 写对了</span>
      `;
      btn.addEventListener('click', () => {
        const flag = btn.querySelector('.batch-item-flag');
        if (dictation.batchWrongSet.has(item)) {
          dictation.batchWrongSet.delete(item);
          btn.classList.remove('wrong');
          flag.textContent = '✓ 写对了';
        } else {
          dictation.batchWrongSet.add(item);
          btn.classList.add('wrong');
          flag.textContent = '✗ 写错了';
        }
      });
      el.batchCheckGrid.appendChild(btn);
    });
  }

  function finalizeBatchCheck() {
    dictation.right = [];
    dictation.wrong = [];
    dictation.queue.forEach((item) => {
      const chars = extractHanzi(item);
      if (dictation.batchWrongSet.has(item)) {
        dictation.wrong.push(item);
        chars.forEach((c) => addOrResetVocab(c));
      } else {
        dictation.right.push(item);
        chars.forEach((c) => {
          if (state.vocab[c]) advanceVocabReview(c);
        });
      }
    });
    el.dictationBatchCheckBody.classList.add('hidden');
    showDictationSummary();
  }

  function showDictationSummary() {
    clearAutoTimers();
    stopSpeaking();
    el.dictationConfigBar.classList.add('hidden');
    el.dictationActiveBody.classList.add('hidden');
    el.dictationAutoBody.classList.add('hidden');
    el.dictationBatchCheckBody.classList.add('hidden');
    el.dictationSummaryBody.classList.remove('hidden');

    const total = dictation.queue.length;
    const rightCount = dictation.right.length;
    const wrongCount = dictation.wrong.length;
    const rate = total > 0 ? Math.round((rightCount / total) * 100) : 100;

    el.dictationSummaryTitle.textContent = wrongCount === 0 ? '全部写对，太棒了！' : '本次听写完成';
    el.dictationSummaryScore.textContent = `共听写 ${total} 题 · 写对 ${rightCount} 题 · 错题 ${wrongCount} 题（正确率 ${rate}%）`;

    const wrongChars = Array.from(new Set(extractHanzi(dictation.wrong.join(''))));

    if (wrongChars.length > 0) {
      el.dictationWrongListWrap.classList.remove('hidden');
      el.dictationRetryWrongBtn.classList.remove('hidden');
      el.dictationPrintWrongBtn.classList.remove('hidden');
      el.dictationWrongChars.innerHTML = '';
      wrongChars.forEach((ch) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'lesson-char-btn';
        btn.textContent = ch;
        btn.addEventListener('click', () => {
          exitDictation();
          switchTab('lookup');
          selectCharacter(ch, { fromQuick: true });
        });
        el.dictationWrongChars.appendChild(btn);
      });
    } else {
      el.dictationWrongListWrap.classList.add('hidden');
      el.dictationRetryWrongBtn.classList.add('hidden');
      el.dictationPrintWrongBtn.classList.add('hidden');
    }
  }

  function exitDictation() {
    clearAutoTimers();
    stopSpeaking();
    dictation.active = false;
    renderVocabPage();
  }

  // ==================== 全屏放大浮层 ====================
  function openZoomModal() {
    stopPlayback();
    el.zoomModal.classList.remove('hidden');
    el.zoomPinyin.textContent = el.pinyinText.textContent;
    el.zoomStrokeInfo.textContent = el.strokeCountBadge.textContent;
    el.zoomHanziTarget.innerHTML = '';

    if (!state.currentData) {
      el.zoomHanziTarget.classList.add('hidden');
      el.zoomFallbackChar.textContent = state.currentChar;
      el.zoomFallbackChar.classList.remove('hidden');
      el.zoomReplayBtn.classList.add('hidden');
      return;
    }

    el.zoomHanziTarget.classList.remove('hidden');
    el.zoomFallbackChar.classList.add('hidden');
    el.zoomReplayBtn.classList.remove('hidden');

    const theme = getTheme();
    requestAnimationFrame(() => {
      const size = Math.max(280, Math.round(el.zoomGridBox.clientWidth || 360));
      const padding = Math.round(size * 0.085);
      state.zoomWriter = window.HanziWriter.create(el.zoomHanziTarget, state.currentChar, {
        width: size,
        height: size,
        padding: padding,
        showOutline: true,
        showCharacter: true,
        outlineColor: theme.outline,
        strokeColor: theme.stroke,
        strokeAnimationSpeed: state.speed,
        delayBetweenStrokes: Math.round(300 / Math.sqrt(state.speed)),
        charDataLoader: () => state.currentData,
      });
      state.zoomWriter.animateCharacter();
    });
  }

  function closeZoomModal() {
    el.zoomModal.classList.add('hidden');
    el.zoomHanziTarget.innerHTML = '';
    state.zoomWriter = null;
  }

  // ==================== 手动检查 GitHub 更新 ====================
  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  }

  function getCurrentAppVersion() {
    if (window.AndroidUpdater && typeof window.AndroidUpdater.getAppVersion === 'function') {
      try {
        return window.AndroidUpdater.getAppVersion() || '1.2.0';
      } catch (_) {}
    }
    return '1.2.0';
  }

  function setDialogActions(buttons) {
    el.updateDialogActions.innerHTML = '';
    buttons.forEach((cfg) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dialog-btn' + (cfg.variant ? ` ${cfg.variant}` : '');
      btn.textContent = cfg.label;
      btn.addEventListener('click', cfg.onClick);
      el.updateDialogActions.appendChild(btn);
    });
  }

  function openExternalUrl(url) {
    if (!url) return;
    if (window.AndroidUpdater && typeof window.AndroidUpdater.openInBrowser === 'function') {
      window.AndroidUpdater.openInBrowser(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  function closeUpdateModal() {
    updateState.isDownloading = false;
    el.updateModal.classList.add('hidden');
  }

  function startManualUpdateCheck() {
    const curVer = getCurrentAppVersion();
    el.updateModal.classList.remove('hidden');
    el.updateModalTitle.textContent = '检查更新';
    el.updateStatusText.textContent = `当前版本 v${curVer}，正在连接 GitHub 查询最新版本...`;
    el.updateNotesBox.classList.add('hidden');
    el.updateNotesBox.textContent = '';
    el.updateProgressWrap.classList.add('hidden');
    setDialogActions([{ label: '关闭', onClick: closeUpdateModal }]);

    if (window.AndroidUpdater && typeof window.AndroidUpdater.checkUpdate === 'function') {
      window.AndroidUpdater.checkUpdate();
    } else {
      fetch(GITHUB_LATEST_JSON_URL)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((info) => {
          const latest = (info.version || '').replace(/^v/i, '');
          window.__onUpdateCheckResult(JSON.stringify({
            status: latest && latest !== curVer ? 'available' : 'up_to_date',
            currentVersion: curVer,
            latestVersion: latest || curVer,
            releaseNotes: info.releaseNotes || '',
            htmlUrl: info.htmlUrl || GITHUB_RELEASES_URL,
            apkUrl: info.apkUrl || '',
            apkName: info.apkName || 'tianzige-bishun.apk',
            apkSize: info.apkSize || 0,
          }));
        })
        .catch((err) => {
          window.__onUpdateCheckResult(JSON.stringify({
            status: 'error',
            message: err.message || '连接失败',
            htmlUrl: GITHUB_RELEASES_URL,
          }));
        });
    }
  }

  function startApkDownload(info) {
    if (!window.AndroidUpdater || typeof window.AndroidUpdater.downloadAndInstall !== 'function') {
      openExternalUrl(info.apkUrl || info.htmlUrl || GITHUB_RELEASES_URL);
      return;
    }
    updateState.isDownloading = true;
    el.updateModalTitle.textContent = `正在下载 v${info.latestVersion}`;
    el.updateStatusText.textContent = '正在从 GitHub 下载新版安装包，下载完成后将自动调起系统安装...';
    el.updateProgressWrap.classList.remove('hidden');
    el.updateProgressFill.style.width = '0%';
    el.updateProgressText.textContent = '准备下载...';
    setDialogActions([
      {
        label: '浏览器下载',
        onClick: () => {
          window.AndroidUpdater.cancelDownload();
          updateState.isDownloading = false;
          openExternalUrl(info.apkUrl || info.htmlUrl || GITHUB_RELEASES_URL);
        },
      },
      { label: '取消下载', variant: 'danger', onClick: () => window.AndroidUpdater.cancelDownload() },
    ]);
    window.AndroidUpdater.downloadAndInstall(info.apkUrl, info.apkName || 'tianzige-bishun.apk');
  }

  window.__onUpdateCheckResult = (jsonStr) => {
    let res;
    try {
      res = JSON.parse(jsonStr);
    } catch (_) {
      return;
    }
    if (res.status === 'available') {
      updateState.latestRelease = res;
      const sizeText = res.apkSize ? `（约 ${formatBytes(res.apkSize)}）` : '';
      el.updateModalTitle.textContent = `发现新版本 v${res.latestVersion}`;
      el.updateStatusText.textContent = `当前版本 v${res.currentVersion}，可升级至 v${res.latestVersion}${sizeText}。`;
      if (res.releaseNotes) {
        el.updateNotesBox.textContent = res.releaseNotes;
        el.updateNotesBox.classList.remove('hidden');
      }
      const actions = [{ label: '暂不更新', onClick: closeUpdateModal }];
      if (res.apkUrl) {
        actions.push({ label: '浏览器下载', onClick: () => openExternalUrl(res.apkUrl) });
        actions.push({ label: '立即下载更新', variant: 'primary', onClick: () => startApkDownload(res) });
      } else {
        actions.push({ label: '前往发布页', variant: 'primary', onClick: () => openExternalUrl(res.htmlUrl || GITHUB_RELEASES_URL) });
      }
      setDialogActions(actions);
    } else if (res.status === 'up_to_date') {
      el.updateModalTitle.textContent = '已是最新版本';
      el.updateStatusText.textContent = `当前 v${res.currentVersion} 已经是 GitHub 上的最新版本，无需更新。`;
      setDialogActions([
        { label: '查看发布页', onClick: () => openExternalUrl(res.htmlUrl || GITHUB_RELEASES_URL) },
        { label: '知道了', variant: 'primary', onClick: closeUpdateModal },
      ]);
    } else {
      el.updateModalTitle.textContent = '检查更新失败';
      el.updateStatusText.textContent = `暂时无法连接 GitHub（${res.message || '网络异常'}）。请确认网络畅通后重试，或点击下方在浏览器打开。`;
      setDialogActions([
        { label: '关闭', onClick: closeUpdateModal },
        { label: '浏览器查看', onClick: () => openExternalUrl(res.htmlUrl || GITHUB_RELEASES_URL) },
        { label: '重试', variant: 'primary', onClick: startManualUpdateCheck },
      ]);
    }
  };

  window.__onUpdateDownloadProgress = (jsonStr) => {
    let p;
    try {
      p = JSON.parse(jsonStr);
    } catch (_) {
      return;
    }
    const pct = typeof p.percent === 'number' && p.percent >= 0 ? p.percent : 0;
    el.updateProgressFill.style.width = `${pct}%`;
    const dl = formatBytes(p.downloaded);
    const total = formatBytes(p.total);
    el.updateProgressText.textContent = total ? `${pct}% · ${dl} / ${total}` : `已下载 ${dl}`;
  };

  window.__onUpdateDownloadState = (jsonStr) => {
    let st;
    try {
      st = JSON.parse(jsonStr);
    } catch (_) {
      return;
    }
    updateState.isDownloading = false;
    const rel = updateState.latestRelease;
    if (st.state === 'ready') {
      el.updateModalTitle.textContent = '下载完成';
      el.updateStatusText.textContent = '新版安装包已就绪，正在调起系统安装界面；如未弹出请点击下方「立即安装」。';
      el.updateProgressFill.style.width = '100%';
      setDialogActions([
        { label: '稍后', onClick: closeUpdateModal },
        { label: '立即安装', variant: 'primary', onClick: () => window.AndroidUpdater?.installDownloadedApk() },
      ]);
    } else if (st.state === 'need_permission') {
      el.updateModalTitle.textContent = '需要允许安装应用';
      el.updateStatusText.textContent = st.message || '请在系统设置中允许安装未知应用，返回后点击「立即安装」。';
      setDialogActions([
        { label: '关闭', onClick: closeUpdateModal },
        { label: '立即安装', variant: 'primary', onClick: () => window.AndroidUpdater?.installDownloadedApk() },
      ]);
    } else if (st.state === 'cancelled') {
      el.updateModalTitle.textContent = '已取消下载';
      el.updateStatusText.textContent = '已停止本次更新下载。';
      el.updateProgressWrap.classList.add('hidden');
      setDialogActions([{ label: '知道了', variant: 'primary', onClick: closeUpdateModal }]);
    } else {
      el.updateModalTitle.textContent = '下载失败';
      el.updateStatusText.textContent = `下载未完成（${st.message || '网络波动'}）。如果 GitHub 直连较慢，可尝试用浏览器下载。`;
      const actions = [{ label: '关闭', onClick: closeUpdateModal }];
      if (rel && rel.apkUrl) {
        actions.push({ label: '浏览器下载', onClick: () => openExternalUrl(rel.apkUrl) });
        actions.push({ label: '重试下载', variant: 'primary', onClick: () => startApkDownload(rel) });
      }
      setDialogActions(actions);
    }
  };

  // ==================== 事件绑定 ====================
  function bindEvents() {
    el.themeToggleBtn.addEventListener('click', () => applyTheme(state.themeIdx + 1, true));
    el.navItems.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

    // 搜索与字典反查
    el.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSearchInput(el.charInput.value, true);
    });
    el.charInput.addEventListener('input', updateClearBtnVisibility);
    el.charInput.addEventListener('compositionend', () => {
      updateClearBtnVisibility();
      const chars = extractHanzi(el.charInput.value);
      if (chars.length > 0) {
        state.multiChars = chars;
        selectCharacter(chars[0], { keepStrip: true });
      }
    });
    el.clearBtn.addEventListener('click', () => {
      el.charInput.value = '';
      state.multiChars = [];
      renderMultiCharStrip();
      updateClearBtnVisibility();
      el.charInput.focus();
    });

    el.openDictBtn.addEventListener('click', () => openDictModal('radical'));
    el.closeDictBtn.addEventListener('click', closeDictModal);
    el.closeIdiomDetailBtn.addEventListener('click', closeIdiomDetail);
    el.idiomSpeakDetailBtn.addEventListener('click', async () => {
      if (!activeIdiomWord) return;
      const dict = await loadIdiomsDetail();
      const exp = dict[activeIdiomWord]?.e || '';
      speakText(exp ? `${activeIdiomWord}。意思是：${exp}` : activeIdiomWord);
    });
    el.dictModal.addEventListener('click', (e) => {
      if (e.target === el.dictModal) closeDictModal();
    });
    el.dictTabBtns.forEach((btn) => btn.addEventListener('click', () => setDictMode(btn.dataset.dictmode)));
    el.pyFilterInput.addEventListener('input', () => {
      dictUI.selectedSyllable = '';
      renderPinyinLookup(el.pyFilterInput.value);
    });

    // 主田字格操作
    el.speakCharBtn.addEventListener('click', () => {
      const firstWord = state.currentData?.w?.[0];
      speakText(firstWord ? `${state.currentChar}，${firstWord}` : state.currentChar);
    });
    el.favToggleBtn.addEventListener('click', () => {
      const ch = state.currentChar;
      if (state.vocab[ch]) {
        removeVocab(ch);
        showToast(`已将「${ch}」移出生字本`);
      } else {
        addOrResetVocab(ch);
        showToast(`已将「${ch}」加入今日待复习`);
      }
    });

    el.gridModeBtn.addEventListener('click', toggleGridMode);
    el.zoomBtn.addEventListener('click', openZoomModal);
    el.closeZoomBtn.addEventListener('click', closeZoomModal);
    el.zoomReplayBtn.addEventListener('click', () => state.zoomWriter?.animateCharacter());

    el.printCurrentBtn.addEventListener('click', () => {
      const charsToPrint = state.multiChars.length > 1 ? state.multiChars : [state.currentChar];
      printCopybook(`田字格练字帖 · ${charsToPrint.join('')}`, charsToPrint);
    });

    el.modeTabBtns.forEach((btn) => btn.addEventListener('click', () => setPracticeMode(btn.dataset.mode)));
    el.practiceHintBtn.addEventListener('click', () => {
      if (state.writer && state.currentData) {
        state.writer.highlightStroke(Math.min(state.quizStrokeIndex, state.currentData.strokes.length - 1));
      }
    });
    el.practiceRestartBtn.addEventListener('click', () => {
      if (state.practiceMode === 'trace' || state.practiceMode === 'dictate') startQuizMode(state.practiceMode);
    });
    el.practiceSwitchBtn.addEventListener('click', () => {
      setPracticeMode(state.practiceMode === 'trace' ? 'dictate' : 'trace');
    });

    // 演示控制
    el.playPauseBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      if (state.isPlaying) {
        stopPlayback();
      } else {
        const total = state.currentData.strokes.length;
        playFromStep(state.currentStep > 0 && state.currentStep < total ? state.currentStep + 1 : 1);
      }
    });
    el.replayBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      stopPlayback();
      playFromStep(1);
    });
    el.prevStepBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      stopPlayback();
      const total = state.currentData.strokes.length;
      renderStaticUpTo(state.currentStep <= 1 ? total : state.currentStep - 1, true);
    });
    el.nextStepBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      stopPlayback();
      const total = state.currentData.strokes.length;
      renderStaticUpTo(state.currentStep >= total ? 1 : state.currentStep + 1, true);
    });
    el.speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.speed = Number(btn.dataset.speed) || 1;
        el.speedBtns.forEach((b) => b.classList.toggle('active', b === btn));
        if (state.writer) state.writer._options.strokeAnimationSpeed = state.speed;
      });
    });
    el.loopBtn.addEventListener('click', () => {
      state.loop = !state.loop;
      el.loopBtn.classList.toggle('active', state.loop);
      el.loopBtn.setAttribute('aria-pressed', String(state.loop));
    });

    // 3~6 年级同步页切换
    el.gradeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.syncGradeId = btn.dataset.grade;
        renderSyncPage();
      });
    });
    el.termBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.syncTermIdx = Number(btn.dataset.termIdx) || 0;
        renderSyncPage();
      });
    });

    // 生字本与打印
    el.vocabFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vocabFilter = btn.dataset.vfilter;
        renderVocabPage();
      });
    });
    el.batchAddForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const chars = Array.from(new Set(extractHanzi(el.batchAddInput.value)));
      if (chars.length === 0) {
        showToast('请输入或粘贴至少一个汉字');
        return;
      }
      chars.forEach((ch) => addOrResetVocab(ch));
      el.batchAddInput.value = '';
      state.vocabFilter = 'due';
      renderVocabPage();
      showToast(`已加入 ${chars.length} 个生字到今日待复习`);
    });
    el.startVocabDictationBtn.addEventListener('click', () => {
      const due = getVocabEntries('due').map((e) => e.ch);
      const all = getVocabEntries('all').map((e) => e.ch);
      const list = due.length > 0 ? due : all;
      if (list.length === 0) {
        showToast('生字本为空，可先去「同步字词」挑一课听写');
        return;
      }
      startDictationSession(list, due.length > 0 ? '今日待复习听写' : '全部生字听写');
    });
    el.printVocabBtn.addEventListener('click', () => {
      const filtered = getVocabEntries(state.vocabFilter).map((e) => e.ch);
      const list = filtered.length > 0 ? filtered : getVocabEntries('all').map((e) => e.ch);
      if (list.length === 0) {
        showToast('生字本里还没有字可以生成字帖');
        return;
      }
      printCopybook('我的生字本 · 田字格练字帖', list);
    });

    // 听写模式切换与交互
    el.dictModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.dmode;
        if (nextMode === dictation.mode) return;
        dictation.mode = nextMode;
        updateDictationModeUI();
        clearAutoTimers();
        stopSpeaking();
        if (nextMode === 'auto') {
          el.dictationActiveBody.classList.add('hidden');
          el.dictationAutoBody.classList.remove('hidden');
          runAutoDictationItem();
        } else {
          el.dictationAutoBody.classList.add('hidden');
          el.dictationActiveBody.classList.remove('hidden');
          renderCurrentManualItem();
        }
      });
    });

    el.dictSecBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        dictation.autoIntervalSec = Number(btn.dataset.dsec) || 10;
        updateDictationModeUI();
        showToast(`自动连播间隔已设为 ${dictation.autoIntervalSec} 秒`);
      });
    });

    el.exitDictationBtn.addEventListener('click', exitDictation);
    el.dictationSpeakBtn.addEventListener('click', () => speakText(dictation.currentPromptPhrase));
    el.dictationHintToggleBtn.addEventListener('click', () => {
      const isHidden = el.dictationHintText.classList.toggle('hidden');
      el.dictationHintToggleBtn.textContent = isHidden ? '显示拼音提示' : '隐藏提示';
    });
    el.dictationRevealBtn.addEventListener('click', () => {
      dictation.revealed = true;
      el.dictationAnswerWrap.classList.remove('hidden');
      el.dictationRevealRow.classList.add('hidden');
      el.dictationJudgeRow.classList.remove('hidden');
    });
    el.dictationStudyCharBtn.addEventListener('click', () => {
      const item = dictation.queue[dictation.index];
      const chars = extractHanzi(item);
      exitDictation();
      switchTab('lookup');
      if (chars.length > 0) {
        state.multiChars = chars;
        selectCharacter(chars[0], { keepStrip: true });
      }
    });
    el.dictationRightBtn.addEventListener('click', () => {
      const item = dictation.queue[dictation.index];
      dictation.right.push(item);
      extractHanzi(item).forEach((c) => advanceVocabReview(c));
      dictation.index += 1;
      renderCurrentManualItem();
    });
    el.dictationWrongBtn.addEventListener('click', () => {
      const item = dictation.queue[dictation.index];
      dictation.wrong.push(item);
      extractHanzi(item).forEach((c) => addOrResetVocab(c));
      dictation.index += 1;
      renderCurrentManualItem();
    });

    // 自动连播按钮
    el.autoPauseBtn.addEventListener('click', () => {
      dictation.autoPaused = !dictation.autoPaused;
      el.autoPauseBtn.textContent = dictation.autoPaused ? '▶ 继续连播' : '⏸ 暂停连播';
      if (dictation.autoPaused) {
        stopSpeaking();
        el.autoStatusSub.textContent = '已暂停';
      } else {
        el.autoStatusSub.textContent = `继续播报第 ${dictation.index + 1} 题`;
      }
    });
    el.autoReplayItemBtn.addEventListener('click', () => speakText(dictation.currentPromptPhrase));
    el.autoNextItemBtn.addEventListener('click', () => {
      dictation.index += 1;
      runAutoDictationItem();
    });
    el.autoFinishEarlyBtn.addEventListener('click', openBatchCheckView);
    el.confirmBatchCheckBtn.addEventListener('click', finalizeBatchCheck);

    el.dictationPrintWrongBtn.addEventListener('click', () => {
      const wrongChars = Array.from(new Set(extractHanzi(dictation.wrong.join(''))));
      printCopybook('本次听写错字 · 田字格练字帖', wrongChars);
    });
    el.dictationRetryWrongBtn.addEventListener('click', () => {
      if (dictation.wrong.length > 0) startDictationSession([...dictation.wrong], '错题重听');
    });
    el.dictationFinishBtn.addEventListener('click', exitDictation);

    // 更新弹窗
    el.checkUpdateBtn.addEventListener('click', startManualUpdateCheck);
    el.closeUpdateBtn.addEventListener('click', () => {
      if (updateState.isDownloading && window.AndroidUpdater) window.AndroidUpdater.cancelDownload();
      closeUpdateModal();
    });
    el.updateModal.addEventListener('click', (e) => {
      if (e.target === el.updateModal && !updateState.isDownloading) closeUpdateModal();
    });

    // Android 返回键分层关闭
    window.__handleBackPress = () => {
      if (!el.updateModal.classList.contains('hidden')) {
        if (!updateState.isDownloading) closeUpdateModal();
        return true;
      }
      if (!el.dictModal.classList.contains('hidden')) {
        closeDictModal();
        return true;
      }
      if (!el.zoomModal.classList.contains('hidden')) {
        closeZoomModal();
        return true;
      }
      if (dictation.active) {
        exitDictation();
        return true;
      }
      if (state.activeTab !== 'lookup') {
        switchTab('lookup');
        return true;
      }
      return false;
    };
  }

  // ==================== 启动入口 ====================
  function init() {
    el.versionLabel.textContent = `v${getCurrentAppVersion()}`;
    loadStorage();
    applyTheme(state.themeIdx, false);
    updateVocabBadge();
    bindEvents();
    const initialChar = state.history.length > 0 ? state.history[0] : '瓣';
    selectCharacter(initialChar, { skipHistory: true });
  }

  init();
})();
