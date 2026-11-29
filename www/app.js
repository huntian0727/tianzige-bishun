(() => {
  'use strict';

  const BUCKET_COUNT = 64;
  const HISTORY_KEY = 'tianzige_recent_chars_v1';
  const DEFAULT_EXAMPLES = ['春', '学', '赢', '舞', '鼎', '藏', '飞', '国'];

  const bucketCache = new Map();

  const state = {
    currentChar: '春',
    currentData: null,
    multiChars: [],
    history: [],
    gridMode: 'tian', // 'tian' | 'mi'
    speed: 1,
    loop: false,
    isPlaying: false,
    currentStep: 0, // 0 = full/idle, 1..N = highlighted step
    writer: null,
    zoomWriter: null,
    playSessionId: 0,
  };

  // DOM 元素
  const el = {
    searchForm: document.getElementById('searchForm'),
    charInput: document.getElementById('charInput'),
    clearBtn: document.getElementById('clearBtn'),
    multiCharStrip: document.getElementById('multiCharStrip'),
    quickLabel: document.getElementById('quickLabel'),
    quickChips: document.getElementById('quickChips'),
    pinyinText: document.getElementById('pinyinText'),
    strokeCountBadge: document.getElementById('strokeCountBadge'),
    gridModeBtn: document.getElementById('gridModeBtn'),
    zoomBtn: document.getElementById('zoomBtn'),
    mainGridBox: document.getElementById('mainGridBox'),
    hanziTarget: document.getElementById('hanziTarget'),
    fallbackChar: document.getElementById('fallbackChar'),
    fallbackNotice: document.getElementById('fallbackNotice'),
    stepIndicator: document.getElementById('stepIndicator'),
    controlsPanel: document.getElementById('controlsPanel'),
    prevStepBtn: document.getElementById('prevStepBtn'),
    playPauseBtn: document.getElementById('playPauseBtn'),
    playPauseIcon: document.getElementById('playPauseIcon'),
    playPauseLabel: document.getElementById('playPauseLabel'),
    nextStepBtn: document.getElementById('nextStepBtn'),
    loopBtn: document.getElementById('loopBtn'),
    replayBtn: document.getElementById('replayBtn'),
    speedBtns: Array.from(document.querySelectorAll('[data-speed]')),
    breakdownCard: document.getElementById('breakdownCard'),
    breakdownTitle: document.getElementById('breakdownTitle'),
    breakdownGrid: document.getElementById('breakdownGrid'),
    zoomModal: document.getElementById('zoomModal'),
    zoomPinyin: document.getElementById('zoomPinyin'),
    zoomStrokeInfo: document.getElementById('zoomStrokeInfo'),
    zoomReplayBtn: document.getElementById('zoomReplayBtn'),
    closeZoomBtn: document.getElementById('closeZoomBtn'),
    zoomGridBox: document.getElementById('zoomGridBox'),
    zoomHanziTarget: document.getElementById('zoomHanziTarget'),
    zoomFallbackChar: document.getElementById('zoomFallbackChar'),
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
  };

  const GITHUB_RELEASES_API = 'https://api.github.com/repos/huntian0727/tianzige-bishun/releases/latest';
  const GITHUB_RELEASES_URL = 'https://github.com/huntian0727/tianzige-bishun/releases';
  const updateState = {
    isDownloading: false,
    latestRelease: null,
  };

  // 提取中文字符（含常用汉字区及扩展A区）
  function extractHanzi(text) {
    if (!text) return [];
    const matches = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g);
    return matches || [];
  }

  // 加载离线分桶笔顺数据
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

  // 获取拼音（优先使用离线 pinyin-pro）
  function getPinyin(char) {
    try {
      if (window.pinyinPro && typeof window.pinyinPro.pinyin === 'function') {
        const multi = window.pinyinPro.pinyin(char, { multiple: true, type: 'array' });
        const unique = Array.from(new Set(multi)).filter(Boolean);
        if (unique.length > 0) {
          return unique.slice(0, 3).join(' / ');
        }
      }
    } catch (e) {
      console.warn('pinyin error:', e);
    }
    return '';
  }

  // 读取与保存最近查询历史
  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          state.history = parsed.filter((c) => typeof c === 'string' && c.length > 0).slice(0, 16);
        }
      }
    } catch (_) {
      state.history = [];
    }
  }

  function saveHistory(char) {
    state.history = [char, ...state.history.filter((c) => c !== char)].slice(0, 16);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function renderQuickChips() {
    const hasHistory = state.history.length > 0;
    const list = hasHistory ? state.history : DEFAULT_EXAMPLES;
    el.quickLabel.textContent = hasHistory ? '最近查过' : '常用示例';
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

  function updatePlayButtonUI() {
    if (state.isPlaying) {
      el.playPauseIcon.textContent = '⏸';
      el.playPauseLabel.textContent = '暂停';
    } else {
      el.playPauseIcon.textContent = '▶';
      el.playPauseLabel.textContent = '播放笔顺';
    }
  }

  function updateStepIndicator(step, total) {
    if (!total || step <= 0) {
      el.stepIndicator.classList.add('hidden');
      el.stepIndicator.textContent = '';
    } else {
      el.stepIndicator.classList.remove('hidden');
      el.stepIndicator.textContent = `第 ${step} / ${total} 笔`;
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
      } catch (_) {}
    }
    updatePlayButtonUI();
  }

  // 构建主田字格 HanziWriter 实例
  function mountWriter(char, data) {
    el.hanziTarget.innerHTML = '';
    state.writer = null;

    if (!data || !Array.isArray(data.strokes) || data.strokes.length === 0) {
      el.hanziTarget.classList.add('hidden');
      el.fallbackChar.textContent = char;
      el.fallbackChar.classList.remove('hidden');
      el.fallbackNotice.classList.remove('hidden');
      el.controlsPanel.classList.add('hidden');
      el.breakdownCard.classList.add('hidden');
      updateStepIndicator(0, 0);
      return;
    }

    el.hanziTarget.classList.remove('hidden');
    el.fallbackChar.classList.add('hidden');
    el.fallbackNotice.classList.add('hidden');
    el.controlsPanel.classList.remove('hidden');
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

  // 自定义逐笔播放循环（便于精确更新“第 X / N 笔”提示、暂停、单步控制以及联动拆解图）
  async function playFromStep(startStep = 1) {
    if (!state.writer || !state.currentData) return;
    const total = state.currentData.strokes.length;
    const sessionId = ++state.playSessionId;
    state.isPlaying = true;
    updatePlayButtonUI();

    const runCycle = async (fromStep) => {
      if (sessionId !== state.playSessionId) return;

      // 重置到 fromStep - 1 笔的静态状态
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

  // 直接在主田字格静态渲染前 count 笔，并可选平滑演示最后一笔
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

  // 生成“逐笔拆解图”静态田字格网格
  function renderBreakdownGrid(data) {
    el.breakdownGrid.innerHTML = '';
    if (!data || !Array.isArray(data.strokes)) return;

    const strokes = data.strokes;
    const medians = data.medians || [];
    const total = strokes.length;
    el.breakdownTitle.textContent = `逐笔拆解（共 ${total} 笔）`;

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const isMi = state.gridMode === 'mi';

    strokes.forEach((_, stepIdx) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'step-tile';
      tile.setAttribute('aria-label', `第 ${stepIdx + 1} 笔，点击演示这一笔`);

      const numBadge = document.createElement('span');
      numBadge.className = 'step-tile-num';
      numBadge.textContent = String(stepIdx + 1);
      tile.appendChild(numBadge);

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 1024 1024');

      // 田字格 / 米字格辅助虚线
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

      // 使用 HanziWriter 官方坐标变换，确保与主田字格完全一致的居中比例
      const g = document.createElementNS(SVG_NS, 'g');
      const transformData = window.HanziWriter.getScalingTransform(1024, 1024, 88);
      g.setAttribute('transform', transformData.transform);

      // 1. 全字淡灰轮廓底稿
      strokes.forEach((d) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', '#EAE3D6');
        g.appendChild(p);
      });

      // 2. 已完成的前序笔画（深墨色）
      for (let j = 0; j < stepIdx; j++) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', strokes[j]);
        p.setAttribute('fill', '#2C2B29');
        g.appendChild(p);
      }

      // 3. 当前新增的一笔（醒目朱红色）
      const activePath = document.createElementNS(SVG_NS, 'path');
      activePath.setAttribute('d', strokes[stepIdx]);
      activePath.setAttribute('fill', '#D93829');
      g.appendChild(activePath);

      // 4. 起笔小绿点（来自 median 起点，帮助小学生辨认起笔方向）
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
        stopPlayback();
        renderStaticUpTo(stepIdx + 1, true);
      });

      el.breakdownGrid.appendChild(tile);
    });
  }

  // 选中并展示某个汉字
  async function selectCharacter(char, options = {}) {
    if (!char) return;
    stopPlayback();

    state.currentChar = char;
    state.currentStep = 0;

    if (!options.keepStrip) {
      // 如果不是点击多字切换条触发，且输入框不是当前字，保持体验连贯
      if (options.fromQuick) {
        state.multiChars = [];
        el.charInput.value = char;
        updateClearBtnVisibility();
      }
    }

    if (!options.skipHistory) {
      saveHistory(char);
    }

    renderMultiCharStrip();
    renderQuickChips();

    const pinyin = getPinyin(char);
    el.pinyinText.textContent = pinyin || char;
    el.strokeCountBadge.textContent = '加载中...';

    const data = await loadCharData(char);
    // 防止快速切换时异步竞态
    if (state.currentChar !== char) return;

    state.currentData = data;
    if (data && Array.isArray(data.strokes)) {
      el.strokeCountBadge.textContent = `共 ${data.strokes.length} 画`;
    } else {
      el.strokeCountBadge.textContent = '生僻字';
    }

    mountWriter(char, data);
    renderBreakdownGrid(data);

    // 查字后自动演示一遍笔顺，体验直观顺滑
    if (data && data.strokes && data.strokes.length > 0) {
      setTimeout(() => {
        if (state.currentChar === char && !state.isPlaying) {
          playFromStep(1);
        }
      }, 180);
    }
  }

  // 处理用户输入搜索
  function handleSearchInput(rawText, isSubmit = false) {
    const chars = extractHanzi(rawText);
    if (chars.length === 0) {
      if (isSubmit) {
        el.charInput.focus();
      }
      return;
    }

    state.multiChars = chars;
    const targetChar = chars[0];
    selectCharacter(targetChar, { keepStrip: true });
    if (isSubmit) {
      el.charInput.blur();
    }
  }

  function updateClearBtnVisibility() {
    el.clearBtn.classList.toggle('hidden', el.charInput.value.length === 0);
  }

  // 切换田字格 / 米字格
  function toggleGridMode() {
    state.gridMode = state.gridMode === 'tian' ? 'mi' : 'tian';
    const isMi = state.gridMode === 'mi';
    el.gridModeBtn.textContent = isMi ? '米字格' : '田字格';
    el.mainGridBox.classList.toggle('mode-tian', !isMi);
    el.zoomGridBox.classList.toggle('mode-tian', !isMi);
    if (state.currentData) {
      renderBreakdownGrid(state.currentData);
      if (state.currentStep > 0) {
        highlightBreakdownTile(state.currentStep);
      }
    }
  }

  // 全屏放大浮层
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

  // 事件绑定
  function bindEvents() {
    el.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSearchInput(el.charInput.value, true);
    });

    el.charInput.addEventListener('input', () => {
      updateClearBtnVisibility();
    });

    // 兼容中文输入法上屏后自动响应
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

    el.gridModeBtn.addEventListener('click', toggleGridMode);
    el.zoomBtn.addEventListener('click', openZoomModal);
    el.closeZoomBtn.addEventListener('click', closeZoomModal);
    el.zoomReplayBtn.addEventListener('click', () => {
      if (state.zoomWriter) {
        state.zoomWriter.animateCharacter();
      }
    });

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
        if (state.writer) {
          state.writer._options.strokeAnimationSpeed = nextSpeed;
        }
      });
    });

    el.loopBtn.addEventListener('click', () => {
      state.loop = !state.loop;
      el.loopBtn.classList.toggle('active', state.loop);
      el.loopBtn.setAttribute('aria-pressed', String(state.loop));
    });

    // 支持 Android 返回键优先关闭弹窗或全屏放大浮层
    window.__handleBackPress = () => {
      if (!el.updateModal.classList.contains('hidden')) {
        if (!updateState.isDownloading) {
          closeUpdateModal();
        }
        return true;
      }
      if (!el.zoomModal.classList.contains('hidden')) {
        closeZoomModal();
        return true;
      }
      return false;
    };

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
        return window.AndroidUpdater.getAppVersion() || '1.0.0';
      } catch (_) {}
    }
    return '1.0.0';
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
      // 浏览器预览模式降级检查
      fetch(GITHUB_RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((release) => {
          const tag = (release.tag_name || '').replace(/^v/i, '');
          const apk = (release.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
          window.__onUpdateCheckResult(JSON.stringify({
            status: tag && tag !== curVer ? 'available' : 'up_to_date',
            currentVersion: curVer,
            latestVersion: tag || curVer,
            releaseNotes: release.body || '',
            htmlUrl: release.html_url || GITHUB_RELEASES_URL,
            apkUrl: apk ? apk.browser_download_url : '',
            apkName: apk ? apk.name : 'tianzige-bishun.apk',
            apkSize: apk ? apk.size : 0,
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
        onClick: () => {
          window.AndroidUpdater.cancelDownload();
        },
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
      const actions = [
        { label: '暂不更新', onClick: closeUpdateModal },
      ];
      if (res.apkUrl) {
        actions.push({
          label: '浏览器下载',
          onClick: () => openExternalUrl(res.apkUrl),
        });
        actions.push({
          label: '立即下载更新',
          variant: 'primary',
          onClick: () => startApkDownload(res),
        });
      } else {
        actions.push({
          label: '前往发布页',
          variant: 'primary',
          onClick: () => openExternalUrl(res.htmlUrl || GITHUB_RELEASES_URL),
        });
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
        {
          label: '立即安装',
          variant: 'primary',
          onClick: () => {
            if (window.AndroidUpdater) window.AndroidUpdater.installDownloadedApk();
          },
        },
      ]);
    } else if (st.state === 'need_permission') {
      el.updateModalTitle.textContent = '需要允许安装应用';
      el.updateStatusText.textContent = st.message || '请在系统设置中允许安装未知应用，返回后点击「立即安装」。';
      setDialogActions([
        { label: '关闭', onClick: closeUpdateModal },
        {
          label: '立即安装',
          variant: 'primary',
          onClick: () => {
            if (window.AndroidUpdater) window.AndroidUpdater.installDownloadedApk();
          },
        },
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

  // 初始化启动
  function init() {
    el.versionLabel.textContent = `v${getCurrentAppVersion()}`;
    loadHistory();
    bindEvents();
    const initialChar = state.history.length > 0 ? state.history[0] : '春';
    selectCharacter(initialChar, { skipHistory: true });
  }

  init();
})();
