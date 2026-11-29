(() => {
  'use strict';

  const BUCKET_COUNT = 64;
  const HISTORY_KEY = 'tianzige_recent_chars_v1';
  const VOCAB_KEY = 'tianzige_vocab_book_v1';
  const DEFAULT_EXAMPLES = ['瓣', '蝶', '朝', '舞', '燕', '铺', '融', '鼎'];

  const GITHUB_RELEASES_URL = 'https://github.com/huntian0727/tianzige-bishun/releases';
  const GITHUB_LATEST_JSON_URL = 'https://github.com/huntian0727/tianzige-bishun/releases/latest/download/latest.json';

  const bucketCache = new Map();
  let grade3Data = null;
  let toastTimer = null;

  const state = {
    activeTab: 'lookup', // 'lookup' | 'grade3' | 'vocab'
    currentChar: '瓣',
    currentData: null,
    multiChars: [],
    history: [],
    vocab: {}, // { [char]: { status: 'pending' | 'mastered', addedAt: number } }
    vocabFilter: 'pending',
    grade3Term: 'g3a',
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

  const updateState = {
    isDownloading: false,
    latestRelease: null,
  };

  const dictation = {
    active: false,
    title: '生字本听写',
    queue: [],
    index: 0,
    right: [],
    wrong: [],
    revealed: false,
    currentPromptPhrase: '',
  };

  const el = {
    // Tabs & nav
    tabLookup: document.getElementById('tabLookup'),
    tabGrade3: document.getElementById('tabGrade3'),
    tabVocab: document.getElementById('tabVocab'),
    navItems: Array.from(document.querySelectorAll('.nav-item')),
    navVocabBadge: document.getElementById('navVocabBadge'),

    // Search & history
    searchForm: document.getElementById('searchForm'),
    charInput: document.getElementById('charInput'),
    clearBtn: document.getElementById('clearBtn'),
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

    // Words & confusables
    wordsCard: document.getElementById('wordsCard'),
    wordsSection: document.getElementById('wordsSection'),
    wordsContainer: document.getElementById('wordsContainer'),
    confusablesSection: document.getElementById('confusablesSection'),
    confusablesContainer: document.getElementById('confusablesContainer'),

    // Breakdown
    breakdownCard: document.getElementById('breakdownCard'),
    breakdownTitle: document.getElementById('breakdownTitle'),
    breakdownGrid: document.getElementById('breakdownGrid'),

    // Grade 3 sync
    termBtns: Array.from(document.querySelectorAll('.term-btn')),
    grade3Stats: document.getElementById('grade3Stats'),
    grade3UnitsList: document.getElementById('grade3UnitsList'),

    // Vocab & dictation
    vocabMainView: document.getElementById('vocabMainView'),
    vocabSummaryText: document.getElementById('vocabSummaryText'),
    startVocabDictationBtn: document.getElementById('startVocabDictationBtn'),
    batchAddForm: document.getElementById('batchAddForm'),
    batchAddInput: document.getElementById('batchAddInput'),
    vocabFilterBtns: Array.from(document.querySelectorAll('[data-vfilter]')),
    vocabGrid: document.getElementById('vocabGrid'),
    vocabEmptyState: document.getElementById('vocabEmptyState'),

    dictationView: document.getElementById('dictationView'),
    dictationSourceTitle: document.getElementById('dictationSourceTitle'),
    dictationProgressLabel: document.getElementById('dictationProgressLabel'),
    exitDictationBtn: document.getElementById('exitDictationBtn'),
    dictationActiveBody: document.getElementById('dictationActiveBody'),
    dictationSpeakBtn: document.getElementById('dictationSpeakBtn'),
    dictationSpeakText: document.getElementById('dictationSpeakText'),
    dictationHintToggleBtn: document.getElementById('dictationHintToggleBtn'),
    dictationHintText: document.getElementById('dictationHintText'),
    dictationAnswerWrap: document.getElementById('dictationAnswerWrap'),
    dictationAnswerChar: document.getElementById('dictationAnswerChar'),
    dictationAnswerPinyin: document.getElementById('dictationAnswerPinyin'),
    dictationAnswerWords: document.getElementById('dictationAnswerWords'),
    dictationStudyCharBtn: document.getElementById('dictationStudyCharBtn'),
    dictationRevealRow: document.getElementById('dictationRevealRow'),
    dictationRevealBtn: document.getElementById('dictationRevealBtn'),
    dictationJudgeRow: document.getElementById('dictationJudgeRow'),
    dictationWrongBtn: document.getElementById('dictationWrongBtn'),
    dictationRightBtn: document.getElementById('dictationRightBtn'),
    dictationSummaryBody: document.getElementById('dictationSummaryBody'),
    dictationSummaryTitle: document.getElementById('dictationSummaryTitle'),
    dictationSummaryScore: document.getElementById('dictationSummaryScore'),
    dictationWrongListWrap: document.getElementById('dictationWrongListWrap'),
    dictationWrongChars: document.getElementById('dictationWrongChars'),
    dictationRetryWrongBtn: document.getElementById('dictationRetryWrongBtn'),
    dictationFinishBtn: document.getElementById('dictationFinishBtn'),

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

  // ==================== 工具函数 ====================
  function showToast(msg) {
    el.toastBar.textContent = msg;
    el.toastBar.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toastBar.classList.add('hidden');
    }, 1900);
  }

  function extractHanzi(text) {
    if (!text) return [];
    return text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
  }

  function getPinyin(char, single = false) {
    try {
      if (window.pinyinPro && typeof window.pinyinPro.pinyin === 'function') {
        const multi = window.pinyinPro.pinyin(char, { multiple: true, type: 'array' });
        const unique = Array.from(new Set(multi)).filter(Boolean);
        if (unique.length > 0) {
          return single ? unique[0] : unique.slice(0, 3).join(' / ');
        }
      }
    } catch (_) {}
    return '';
  }

  function speakText(text) {
    if (!text) return;
    // 1. 优先调用 Android 原生离线中文 TTS
    if (window.AndroidTts && typeof window.AndroidTts.speak === 'function') {
      try {
        if (window.AndroidTts.speak(text)) return;
      } catch (_) {}
    }
    // 2. 降级使用浏览器 Web Speech API（PC 调试或部分设备）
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

  async function loadGrade3Data() {
    if (grade3Data) return grade3Data;
    try {
      const resp = await fetch('./data/grade3.json');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      grade3Data = await resp.json();
    } catch (err) {
      console.warn('Failed to load grade3.json:', err);
      grade3Data = { terms: [] };
    }
    return grade3Data;
  }

  // ==================== 本地持久化（历史 & 生字本） ====================
  function loadStorage() {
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
          state.vocab = parsed;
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

  function setVocabStatus(char, status) {
    if (!char) return;
    if (status === null) {
      delete state.vocab[char];
    } else {
      state.vocab[char] = {
        status,
        addedAt: state.vocab[char]?.addedAt || Date.now(),
      };
    }
    persistVocab();
  }

  function getVocabEntries(filter = 'all') {
    const entries = Object.entries(state.vocab)
      .map(([ch, info]) => ({ ch, status: info.status || 'pending', addedAt: info.addedAt || 0 }))
      .sort((a, b) => b.addedAt - a.addedAt);
    if (filter === 'pending') return entries.filter((e) => e.status !== 'mastered');
    if (filter === 'mastered') return entries.filter((e) => e.status === 'mastered');
    return entries;
  }

  function updateVocabBadge() {
    const pendingCount = getVocabEntries('pending').length;
    el.navVocabBadge.textContent = pendingCount > 99 ? '99+' : String(pendingCount);
    el.navVocabBadge.classList.toggle('hidden', pendingCount === 0);
  }

  function updateFavButtonUI() {
    const entry = state.vocab[state.currentChar];
    if (entry) {
      el.favToggleBtn.classList.add('saved');
      el.favToggleBtn.textContent = entry.status === 'mastered' ? '★ 已掌握' : '★ 生字本';
    } else {
      el.favToggleBtn.classList.remove('saved');
      el.favToggleBtn.textContent = '☆ 收藏';
    }
  }

  // ==================== 导航切换 ====================
  function switchTab(tabName) {
    state.activeTab = tabName;
    if (tabName !== 'lookup') {
      stopPlayback();
    }

    el.tabLookup.classList.toggle('hidden', tabName !== 'lookup');
    el.tabGrade3.classList.toggle('hidden', tabName !== 'grade3');
    el.tabVocab.classList.toggle('hidden', tabName !== 'vocab');

    el.navItems.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    if (tabName === 'grade3') {
      renderGrade3Page();
    } else if (tabName === 'vocab') {
      if (!dictation.active) {
        renderVocabPage();
      }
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
      btn.addEventListener('click', () => {
        selectCharacter(ch, { fromQuick: true });
      });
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
      btn.addEventListener('click', () => {
        selectCharacter(ch, { keepStrip: true });
      });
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
    const hasPoly = data && Array.isArray(data.pw) && data.pw.length >= 2;
    const hasSimpleWords = data && Array.isArray(data.w) && data.w.length > 0;
    const hasWords = hasPoly || hasSimpleWords;
    const hasConfusables = data && Array.isArray(data.cf) && data.cf.length > 0;

    if (!hasWords && !hasConfusables) {
      el.wordsCard.classList.add('hidden');
      return;
    }

    el.wordsCard.classList.remove('hidden');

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

    // 易混形近字对比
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
          if (c !== state.currentChar) {
            selectCharacter(c, { fromQuick: true });
          }
        });
        el.confusablesContainer.appendChild(btn);
      });
    } else {
      el.confusablesSection.classList.add('hidden');
    }
  }

  function updatePlayButtonUI() {
    if (state.isPlaying) {
      el.playPauseIcon.textContent = '⏸';
      el.playPauseLabel.textContent = '暂停';
    } else {
      el.playPauseIcon.textContent = '▶';
      el.playPauseLabel.textContent = '播放笔顺';
    }
  }

  function getStrokeLabel(step) {
    const sn = state.currentData?.sn;
    if (Array.isArray(sn) && sn[step - 1]) {
      return sn[step - 1];
    }
    return '';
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
    tiles.forEach((tile, idx) => {
      tile.classList.toggle('active', idx + 1 === stepIndex);
    });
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

  // 切换 演示 / 描红 / 默写 模式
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

    el.hanziTarget.innerHTML = '';
    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    const writer = window.HanziWriter.create(el.hanziTarget, state.currentChar, {
      width: size,
      height: size,
      padding: padding,
      showOutline: showOutline,
      showCharacter: false,
      outlineColor: '#DDD3C3',
      strokeColor: '#232220',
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

    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    state.writer = window.HanziWriter.create(el.hanziTarget, char, {
      width: size,
      height: size,
      padding: padding,
      showOutline: true,
      showCharacter: true,
      outlineColor: '#E5DDD0',
      strokeColor: '#232220',
      radicalColor: '#232220',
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

        await new Promise((resolve) => {
          state.writer.animateStroke(step - 1, {
            onComplete: resolve,
          });
        });

        if (sessionId !== state.playSessionId) return;

        if (step < total) {
          const pauseMs = Math.round(280 / state.speed);
          await new Promise((r) => setTimeout(r, pauseMs));
        }
      }

      if (sessionId !== state.playSessionId) return;

      if (state.loop) {
        await new Promise((r) => setTimeout(r, 950));
        if (sessionId === state.playSessionId) {
          runCycle(1);
        }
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

    el.hanziTarget.innerHTML = '';
    const size = Math.max(240, Math.round(el.mainGridBox.clientWidth || 300));
    const padding = Math.round(size * 0.085);

    const writer = window.HanziWriter.create(el.hanziTarget, state.currentChar, {
      width: size,
      height: size,
      padding: padding,
      showOutline: true,
      showCharacter: false,
      outlineColor: '#E5DDD0',
      strokeColor: '#232220',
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
        await new Promise((resolve) => {
          writer.animateStroke(i, { onComplete: resolve });
        });
      }
      writer._options.strokeAnimationSpeed = state.speed;
    }

    if (mySession !== state.playSessionId) return;

    if (animateLast && clamped >= 1) {
      state.currentStep = clamped;
      updateStepIndicator(clamped, total);
      highlightBreakdownTile(clamped);
      await new Promise((resolve) => {
        writer.animateStroke(clamped - 1, { onComplete: resolve });
      });
    }
  }

  function renderBreakdownGrid(data) {
    el.breakdownGrid.innerHTML = '';
    if (!data || !Array.isArray(data.strokes)) return;

    const strokes = data.strokes;
    const medians = data.medians || [];
    const strokeNames = Array.isArray(data.sn) ? data.sn : [];
    const total = strokes.length;
    el.breakdownTitle.textContent = `逐笔拆解（共 ${total} 笔）`;

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const isMi = state.gridMode === 'mi';
    const transformData = window.HanziWriter.getScalingTransform(1024, 1024, 88);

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

      addLine('512', '0', '512', '1024', '#F0CFC9', '10', '34,26');
      addLine('0', '512', '1024', '512', '#F0CFC9', '10', '34,26');
      if (isMi) {
        addLine('0', '0', '1024', '1024', '#F5DCD6', '8', '30,28');
        addLine('1024', '0', '0', '1024', '#F5DCD6', '8', '30,28');
      }

      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('transform', transformData.transform);

      strokes.forEach((d) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', '#EAE3D6');
        g.appendChild(p);
      });

      for (let j = 0; j < stepIdx; j++) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', strokes[j]);
        p.setAttribute('fill', '#2C2B29');
        g.appendChild(p);
      }

      const activePath = document.createElementNS(SVG_NS, 'path');
      activePath.setAttribute('d', strokes[stepIdx]);
      activePath.setAttribute('fill', '#D93829');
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

    if (!options.skipHistory) {
      saveHistory(char);
    }

    renderMultiCharStrip();
    renderQuickChips();
    updateFavButtonUI();

    const pinyin = getPinyin(char);
    el.pinyinText.textContent = pinyin || char;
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

  // ==================== 三年级同步写字表 ====================
  async function renderGrade3Page() {
    const data = await loadGrade3Data();
    const term = (data.terms || []).find((t) => t.id === state.grade3Term) || data.terms?.[0];
    if (!term) return;

    el.termBtns.forEach((b) => b.classList.toggle('active', b.dataset.term === term.id));

    let totalLessons = 0;
    const uniqueChars = new Set();
    let masteredInTerm = 0;

    term.units.forEach((u) => {
      totalLessons += u.lessons.length;
      u.lessons.forEach((l) => {
        for (const ch of extractHanzi(l.chars)) {
          uniqueChars.add(ch);
        }
      });
    });

    uniqueChars.forEach((ch) => {
      if (state.vocab[ch]?.status === 'mastered') masteredInTerm++;
    });

    el.grade3Stats.textContent = `${term.subtitle} · 共 ${totalLessons} 课 ${uniqueChars.size} 字 · 已掌握 ${masteredInTerm} 字`;
    el.grade3UnitsList.innerHTML = '';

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

        const head = document.createElement('div');
        head.className = 'lesson-head';
        const lTitle = document.createElement('span');
        lTitle.className = 'lesson-title';
        lTitle.textContent = `${lesson.title}（${chars.length}字）`;
        head.appendChild(lTitle);

        const dictBtn = document.createElement('button');
        dictBtn.type = 'button';
        dictBtn.className = 'ghost-btn accent-outline';
        dictBtn.textContent = '🔊 本课听写';
        dictBtn.addEventListener('click', () => {
          startDictationSession(chars, `${lesson.title} 听写`);
        });
        head.appendChild(dictBtn);
        block.appendChild(head);

        const grid = document.createElement('div');
        grid.className = 'lesson-chars-grid';
        chars.forEach((ch) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          const v = state.vocab[ch];
          btn.className = 'lesson-char-btn' + (v?.status === 'mastered' ? ' mastered' : '');
          btn.textContent = ch;
          if (v?.status === 'mastered') {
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
        card.appendChild(block);
      });

      el.grade3UnitsList.appendChild(card);
    });
  }

  // ==================== 生字本 & 听写模式 ====================
  function renderVocabPage() {
    el.vocabMainView.classList.remove('hidden');
    el.dictationView.classList.add('hidden');

    const pending = getVocabEntries('pending');
    const mastered = getVocabEntries('mastered');
    el.vocabSummaryText.textContent = `待练习 ${pending.length} 字 · 已掌握 ${mastered.length} 字`;

    el.vocabFilterBtns.forEach((b) => {
      b.classList.toggle('active', b.dataset.vfilter === state.vocabFilter);
    });

    const list = getVocabEntries(state.vocabFilter);
    el.vocabGrid.innerHTML = '';

    if (list.length === 0) {
      el.vocabEmptyState.classList.remove('hidden');
      return;
    }
    el.vocabEmptyState.classList.add('hidden');

    list.forEach(({ ch, status }) => {
      const card = document.createElement('div');
      card.className = 'vocab-item' + (status === 'mastered' ? ' mastered' : '');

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
      toggleBtn.className = 'mini-act-btn' + (status === 'mastered' ? '' : ' ok');
      toggleBtn.textContent = status === 'mastered' ? '重练' : '会了';
      toggleBtn.addEventListener('click', () => {
        setVocabStatus(ch, status === 'mastered' ? 'pending' : 'mastered');
        renderVocabPage();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-act-btn';
      delBtn.textContent = '移除';
      delBtn.addEventListener('click', () => {
        setVocabStatus(ch, null);
        renderVocabPage();
      });

      actRow.appendChild(toggleBtn);
      actRow.appendChild(delBtn);
      card.appendChild(actRow);
      el.vocabGrid.appendChild(card);
    });
  }

  async function startDictationSession(chars, title = '生字本听写') {
    const clean = Array.from(new Set(chars.filter(Boolean)));
    if (clean.length === 0) {
      showToast('生字本里还没有待听写的字');
      return;
    }

    dictation.active = true;
    dictation.title = title;
    dictation.queue = clean;
    dictation.index = 0;
    dictation.right = [];
    dictation.wrong = [];
    dictation.revealed = false;

    switchTab('vocab');
    el.vocabMainView.classList.add('hidden');
    el.dictationView.classList.remove('hidden');
    el.dictationActiveBody.classList.remove('hidden');
    el.dictationSummaryBody.classList.add('hidden');
    el.dictationSourceTitle.textContent = title;

    await renderCurrentDictationItem();
  }

  async function renderCurrentDictationItem() {
    if (dictation.index >= dictation.queue.length) {
      showDictationSummary();
      return;
    }

    const ch = dictation.queue[dictation.index];
    dictation.revealed = false;

    el.dictationProgressLabel.textContent = `第 ${dictation.index + 1} / ${dictation.queue.length} 个`;
    el.dictationAnswerWrap.classList.add('hidden');
    el.dictationRevealRow.classList.remove('hidden');
    el.dictationJudgeRow.classList.add('hidden');
    el.dictationHintText.classList.add('hidden');
    el.dictationHintToggleBtn.textContent = '显示拼音提示';

    const data = await loadCharData(ch);
    const py = getPinyin(ch);
    const primaryWord = data?.w?.[0] || '';
    const hintParts = [py || ch];
    if (data?.r) hintParts.push(`${data.r}部`);
    if (data?.strokes?.length) hintParts.push(`共${data.strokes.length}画`);
    el.dictationHintText.textContent = hintParts.join(' · ');

    el.dictationAnswerChar.textContent = ch;
    el.dictationAnswerPinyin.textContent = py || ch;
    el.dictationAnswerWords.textContent = data?.w?.length ? `组词：${data.w.slice(0, 3).join('、')}` : '';

    // 像家长报听写一样播报：“花瓣的瓣，瓣”
    dictation.currentPromptPhrase = primaryWord ? `${primaryWord}的${ch}，${ch}` : `${ch}，${ch}`;
    el.dictationSpeakText.textContent = primaryWord ? `听读：${primaryWord}` : '再报读一遍';
    speakText(dictation.currentPromptPhrase);
  }

  function showDictationSummary() {
    el.dictationActiveBody.classList.add('hidden');
    el.dictationSummaryBody.classList.remove('hidden');

    const total = dictation.queue.length;
    const rightCount = dictation.right.length;
    const wrongCount = dictation.wrong.length;
    const rate = total > 0 ? Math.round((rightCount / total) * 100) : 100;

    el.dictationSummaryTitle.textContent = wrongCount === 0 ? '全部写对，太棒了！' : '本次听写完成';
    el.dictationSummaryScore.textContent = `共听写 ${total} 字 · 写对 ${rightCount} 字 · 错字 ${wrongCount} 字（正确率 ${rate}%）`;

    if (wrongCount > 0) {
      el.dictationWrongListWrap.classList.remove('hidden');
      el.dictationRetryWrongBtn.classList.remove('hidden');
      el.dictationWrongChars.innerHTML = '';
      dictation.wrong.forEach((ch) => {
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
    }
  }

  function exitDictation() {
    dictation.active = false;
    if (window.AndroidTts && typeof window.AndroidTts.stop === 'function') {
      try {
        window.AndroidTts.stop();
      } catch (_) {}
    }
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

    requestAnimationFrame(() => {
      const size = Math.max(280, Math.round(el.zoomGridBox.clientWidth || 360));
      const padding = Math.round(size * 0.085);
      state.zoomWriter = window.HanziWriter.create(el.zoomHanziTarget, state.currentChar, {
        width: size,
        height: size,
        padding: padding,
        showOutline: true,
        showCharacter: true,
        outlineColor: '#E5DDD0',
        strokeColor: '#232220',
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
        return window.AndroidUpdater.getAppVersion() || '1.1.0';
      } catch (_) {}
    }
    return '1.1.0';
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
      {
        label: '取消下载',
        variant: 'danger',
        onClick: () => window.AndroidUpdater.cancelDownload(),
      },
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
    el.navItems.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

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

    el.speakCharBtn.addEventListener('click', () => {
      const firstWord = state.currentData?.w?.[0];
      speakText(firstWord ? `${state.currentChar}，${firstWord}` : state.currentChar);
    });

    el.favToggleBtn.addEventListener('click', () => {
      const ch = state.currentChar;
      if (state.vocab[ch]) {
        setVocabStatus(ch, null);
        showToast(`已将「${ch}」移出生字本`);
      } else {
        setVocabStatus(ch, 'pending');
        showToast(`已将「${ch}」加入生字本`);
      }
    });

    el.gridModeBtn.addEventListener('click', toggleGridMode);
    el.zoomBtn.addEventListener('click', openZoomModal);
    el.closeZoomBtn.addEventListener('click', closeZoomModal);
    el.zoomReplayBtn.addEventListener('click', () => state.zoomWriter?.animateCharacter());

    // 模式切换：演示 / 描红 / 默写
    el.modeTabBtns.forEach((btn) => {
      btn.addEventListener('click', () => setPracticeMode(btn.dataset.mode));
    });

    el.practiceHintBtn.addEventListener('click', () => {
      if (state.writer && state.currentData) {
        const idx = Math.min(state.quizStrokeIndex, state.currentData.strokes.length - 1);
        state.writer.highlightStroke(idx);
      }
    });

    el.practiceRestartBtn.addEventListener('click', () => {
      if (state.practiceMode === 'trace' || state.practiceMode === 'dictate') {
        startQuizMode(state.practiceMode);
      }
    });

    el.practiceSwitchBtn.addEventListener('click', () => {
      setPracticeMode(state.practiceMode === 'trace' ? 'dictate' : 'trace');
    });

    // 播放控制
    el.playPauseBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      if (state.isPlaying) {
        stopPlayback();
      } else {
        const total = state.currentData.strokes.length;
        const start = state.currentStep > 0 && state.currentStep < total ? state.currentStep + 1 : 1;
        playFromStep(start);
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
      const prev = state.currentStep <= 1 ? total : state.currentStep - 1;
      renderStaticUpTo(prev, true);
    });

    el.nextStepBtn.addEventListener('click', () => {
      if (!state.currentData) return;
      stopPlayback();
      const total = state.currentData.strokes.length;
      const next = state.currentStep >= total ? 1 : state.currentStep + 1;
      renderStaticUpTo(next, true);
    });

    el.speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSpeed = Number(btn.dataset.speed) || 1;
        state.speed = nextSpeed;
        el.speedBtns.forEach((b) => b.classList.toggle('active', b === btn));
        if (state.writer) state.writer._options.strokeAnimationSpeed = nextSpeed;
      });
    });

    el.loopBtn.addEventListener('click', () => {
      state.loop = !state.loop;
      el.loopBtn.classList.toggle('active', state.loop);
      el.loopBtn.setAttribute('aria-pressed', String(state.loop));
    });

    // 三年级同步学期切换
    el.termBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.grade3Term = btn.dataset.term;
        renderGrade3Page();
      });
    });

    // 生字本事件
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
      chars.forEach((ch) => setVocabStatus(ch, 'pending'));
      el.batchAddInput.value = '';
      state.vocabFilter = 'pending';
      renderVocabPage();
      showToast(`已加入 ${chars.length} 个生字到待练习`);
    });

    el.startVocabDictationBtn.addEventListener('click', () => {
      const pending = getVocabEntries('pending').map((e) => e.ch);
      const list = pending.length > 0 ? pending : getVocabEntries('all').map((e) => e.ch);
      if (list.length === 0) {
        showToast('生字本为空，可以先去「三年级同步」选一课听写');
        return;
      }
      startDictationSession(list, pending.length > 0 ? '待练习生字听写' : '全部生字听写');
    });

    // 听写过程事件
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
      const ch = dictation.queue[dictation.index];
      exitDictation();
      switchTab('lookup');
      selectCharacter(ch, { fromQuick: true });
    });

    el.dictationRightBtn.addEventListener('click', () => {
      const ch = dictation.queue[dictation.index];
      dictation.right.push(ch);
      setVocabStatus(ch, 'mastered');
      dictation.index += 1;
      renderCurrentDictationItem();
    });

    el.dictationWrongBtn.addEventListener('click', () => {
      const ch = dictation.queue[dictation.index];
      dictation.wrong.push(ch);
      setVocabStatus(ch, 'pending');
      dictation.index += 1;
      renderCurrentDictationItem();
    });

    el.dictationRetryWrongBtn.addEventListener('click', () => {
      if (dictation.wrong.length > 0) {
        startDictationSession([...dictation.wrong], '错字重听');
      }
    });

    el.dictationFinishBtn.addEventListener('click', exitDictation);

    // 更新弹窗事件
    el.checkUpdateBtn.addEventListener('click', startManualUpdateCheck);
    el.closeUpdateBtn.addEventListener('click', () => {
      if (updateState.isDownloading && window.AndroidUpdater) {
        window.AndroidUpdater.cancelDownload();
      }
      closeUpdateModal();
    });
    el.updateModal.addEventListener('click', (e) => {
      if (e.target === el.updateModal && !updateState.isDownloading) {
        closeUpdateModal();
      }
    });

    // Android 返回键分层关闭
    window.__handleBackPress = () => {
      if (!el.updateModal.classList.contains('hidden')) {
        if (!updateState.isDownloading) closeUpdateModal();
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
    updateVocabBadge();
    bindEvents();
    const initialChar = state.history.length > 0 ? state.history[0] : '瓣';
    selectCharacter(initialChar, { skipHistory: true });
  }

  init();
})();
