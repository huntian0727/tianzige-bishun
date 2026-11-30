import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const wwwDir = path.join(rootDir, 'www');
const vendorDir = path.join(wwwDir, 'vendor');
const dataOutDir = path.join(wwwDir, 'data');
const androidAssetsDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'www');

const BUCKET_COUNT = 64;

// Load build-time Chinese linguistic datasets
const cnchar = require('cnchar');
const cncharOrder = require('cnchar-order');
const cncharRadical = require('cnchar-radical');
const cncharWords = require('cnchar-words');
cnchar.use(cncharOrder, cncharRadical, cncharWords);

const { pinyin: getPinyinLib } = require('pinyin-pro');

const modernDictPath = path.join(rootDir, 'node_modules', '@pinyin-pro', 'data', 'json', 'modern.json');
const modernDict = JSON.parse(fs.readFileSync(modernDictPath, 'utf8'));

// Extract verified 4-character idiom set from cnchar-idiom
const idiomRawSrc = fs.readFileSync(
  path.join(rootDir, 'node_modules', 'cnchar-idiom', 'cnchar.idiom.min.js'),
  'utf8'
);
const verifiedIdiomSet = new Set(idiomRawSrc.match(/[\u4e00-\u9fff]{4}/g) || []);

const confusableGroups = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'scripts', 'data', 'confusables.json'), 'utf8')
);
const syncGradesPath = path.join(rootDir, 'scripts', 'data', 'sync-grades.json');

// Optional build-time Xinhua dictionary cache for concise modern definitions & idiom explanations
const xinhuaCachePath = path.join(process.env.TEMP || '', 'xinhua-word.json');
const xinhuaIdiomCachePath = path.join(process.env.TEMP || '', 'xinhua-idiom.json');
const xinhuaDefMap = new Map();
const idiomDetailMap = new Map();
const INAPPROPRIATE_RE = /(嫖|妓|淫|娼|睾|交媾|性交|猥亵|秽|奸淫|自杀|殉情)/;

function cleanIdiomText(text, word) {
  if (!text || typeof text !== 'string') return '';
  let s = text.trim();
  if (!s || s === '无') return '';
  s = s.replace(/～/g, word).replace(/★.*$/g, '').trim();
  // Remove unbalanced trailing closing quote if opening quote is missing
  if (s.endsWith('”') && !s.includes('“')) {
    s = s.slice(0, -1).trim();
  }
  return s;
}

if (fs.existsSync(xinhuaIdiomCachePath)) {
  try {
    const idiomList = JSON.parse(fs.readFileSync(xinhuaIdiomCachePath, 'utf8'));
    for (const item of idiomList) {
      if (!item || !item.word || item.word.length !== 4) continue;
      const exp = cleanIdiomText(item.explanation, item.word);
      if (!exp || INAPPROPRIATE_RE.test(exp) || INAPPROPRIATE_RE.test(item.word)) continue;
      const entry = {
        p: (item.pinyin || '').trim(),
        e: exp,
      };
      const ex = cleanIdiomText(item.example, item.word);
      if (ex && !INAPPROPRIATE_RE.test(ex) && ex.length <= 120) {
        entry.x = ex;
      }
      const der = cleanIdiomText(item.derivation, item.word);
      if (der && !INAPPROPRIATE_RE.test(der) && der.length <= 120) {
        entry.d = der;
      }
      idiomDetailMap.set(item.word, entry);
    }
    console.log(`Loaded ${idiomDetailMap.size} kid-safe idiom explanations from local Xinhua cache.`);
  } catch (err) {
    console.warn('Skipping Xinhua idiom explanations:', err.message);
  }
}

function extractConciseModernDef(ch, explanation) {
  if (!explanation || typeof explanation !== 'string') return '';
  const lines = explanation
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Collect numbered modern Xinhua senses: ⒈ / ⒉ / ① / ②
  const senses = [];
  for (const line of lines) {
    if (/^[⒈⒉⒊①②③]/.test(line)) {
      if (INAPPROPRIATE_RE.test(line)) continue;
      if (line.includes('《') && line.includes('》')) continue;
      if (line.includes('〈古〉') || line.includes('同“') || line.includes('见【')) continue;
      // Clean up verbose bracketed examples and shorten cleanly
      let cleaned = line
        .replace(/^[⒈⒉⒊①②③]\s*/, '')
        .replace(/〈[^〉]+〉/g, '')
        .replace(/～/g, ch)
        .replace(/\s+/g, '')
        .trim();
      if (cleaned.length < 2) continue;
      if (cleaned.length > 42) {
        const cut = cleaned.search(/[。；]/);
        cleaned = cut > 3 && cut <= 44 ? cleaned.slice(0, cut) : cleaned.slice(0, 40) + '…';
      }
      senses.push(cleaned);
      if (senses.length >= 2) break;
    }
  }
  if (senses.length > 0) {
    return senses.map((s, idx) => `${idx + 1}. ${s}`).join('  ');
  }
  return '';
}

if (fs.existsSync(xinhuaCachePath)) {
  try {
    const xinhuaList = JSON.parse(fs.readFileSync(xinhuaCachePath, 'utf8'));
    for (const item of xinhuaList) {
      if (!item || !item.word) continue;
      const def = extractConciseModernDef(item.word, item.explanation);
      if (def) xinhuaDefMap.set(item.word, def);
    }
    console.log(`Loaded ${xinhuaDefMap.size} concise modern definitions from local Xinhua cache.`);
  } catch (err) {
    console.warn('Skipping Xinhua definitions:', err.message);
  }
}

// Build confusables lookup
const confusableMap = new Map();
for (const group of confusableGroups) {
  for (const ch of group) {
    if (!confusableMap.has(ch)) confusableMap.set(ch, new Set());
    for (const peer of group) {
      if (peer !== ch) confusableMap.get(ch).add(peer);
    }
  }
}

// Build word, polyphone-word, and frequency-ranked 4-char idiom indexes
const charWordByPinyin = new Map();
const charIdiomsMap = new Map();
const HANZI_2_3_RE = /^[\u4e00-\u9fff]{2,3}$/;
const HANZI_4_RE = /^[\u4e00-\u9fff]{4}$/;

for (const [word, meta] of Object.entries(modernDict)) {
  const freq = Array.isArray(meta) && typeof meta[1] === 'number' ? meta[1] : 0;

  if (HANZI_4_RE.test(word) && verifiedIdiomSet.has(word) && !INAPPROPRIATE_RE.test(word)) {
    const uniqueChars = new Set(Array.from(word));
    for (const ch of uniqueChars) {
      if (!charIdiomsMap.has(ch)) charIdiomsMap.set(ch, []);
      charIdiomsMap.get(ch).push({ word, freq });
    }
    continue;
  }

  if (!HANZI_2_3_RE.test(word)) continue;
  if (!Array.isArray(meta) || typeof meta[0] !== 'string') continue;
  const pyList = meta[0].trim().split(/\s+/);
  const chars = Array.from(word);
  if (pyList.length !== chars.length) continue;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const py = pyList[i];
    if (!charWordByPinyin.has(ch)) charWordByPinyin.set(ch, new Map());
    const pyMap = charWordByPinyin.get(ch);
    if (!pyMap.has(py)) pyMap.set(py, []);
    const score = chars.length === 2 ? freq * 2.2 : freq;
    pyMap.get(py).push({ word, score });
  }
}

// Curated Grade 3-6 polyphone & elementary words
const CURATED_POLY_WORDS = {
  '朝': [['cháo', ['朝代', '朝向', '朝着']], ['zhāo', ['朝阳', '朝霞', '朝气']]],
  '铺': [['pū', ['铺路', '铺满', '铺开']], ['pù', ['床铺', '店铺', '当铺']]],
  '假': [['jiǎ', ['假山', '真假', '假如']], ['jià', ['放假', '假期', '暑假']]],
  '背': [['bèi', ['背诵', '后背', '背景']], ['bēi', ['背负', '背包', '背着']]],
  '圈': [['quān', ['圆圈', '花圈', '圈出']], ['juàn', ['羊圈', '猪圈', '圈养']]],
  '处': [['chǔ', ['处理', '相处', '处罚']], ['chù', ['到处', '住处', '好处']]],
  '露': [['lù', ['露水', '露珠', '甘露']], ['lòu', ['露出', '露面', '露脸']]],
  '调': [['diào', ['调动', '调查', '声调']], ['tiáo', ['调整', '空调', '协调']]],
  '晃': [['huàng', ['摇晃', '晃动', '晃荡']], ['huǎng', ['晃眼', '明晃晃', '一晃']]],
  '差': [['chà', ['差不多', '差劲', '相差']], ['chā', ['差别', '差距', '偏差']], ['chāi', ['出差', '差遣', '公差']]],
  '盛': [['shèng', ['盛开', '茂盛', '盛大']], ['chéng', ['盛饭', '盛满', '盛水']]],
  '数': [['shǔ', ['数一数', '数不清', '数落']], ['shù', ['数学', '数字', '数量']]],
  '磨': [['mó', ['磨刀', '打磨', '折磨']], ['mò', ['石磨', '磨盘', '磨坊']]],
  '曲': [['qū', ['弯曲', '曲折', '曲线']], ['qǔ', ['歌曲', '乐曲', '曲调']]],
  '强': [['qiáng', ['坚强', '强大', '强壮']], ['qiǎng', ['勉强', '强迫', '强求']]],
  '乘': [['chéng', ['乘法', '乘车', '乘凉']], ['shèng', ['千乘', '一乘']]],
  '称': [['chēng', ['称呼', '名称', '称赞']], ['chèn', ['匀称', '称心', '对称']]],
  '禁': [['jīn', ['不禁', '禁不住', '情不自禁']], ['jìn', ['禁止', '严禁', '禁令']]],
  '撒': [['sā', ['撒娇', '撒腿', '撒手']], ['sǎ', ['撒种', '撒落', '播撒']]],
  '挣': [['zhèng', ['挣脱', '挣钱']], ['zhēng', ['挣扎']]],
  '累': [['lèi', ['劳累', '累了']], ['lěi', ['积累', '累积']], ['léi', ['硕果累累', '果实累累']]],
  '鲜': [['xiān', ['鲜花', '新鲜', '鲜艳']], ['xiǎn', ['朝鲜', '鲜为人知', '屡见不鲜']]],
  '笼': [['lóng', ['笼子', '鸟笼', '灯笼']], ['lǒng', ['笼罩', '笼统']]],
  '折': [['zhé', ['折纸', '曲折', '转折']], ['zhē', ['折腾']], ['shé', ['折本', '折了']]],
  '涨': [['zhǎng', ['涨潮', '上涨', '涨水']], ['zhàng', ['涨红', '头昏脑涨']]],
  '吐': [['tǔ', ['吐露', '谈吐', '吞吐']], ['tù', ['呕吐', '上吐下泻']]],
  '粘': [['nián', ['粘稠', '粘液']], ['zhān', ['粘贴', '粘连']]],
  '夹': [['jiā', ['夹住', '文件夹', '夹菜']], ['jiá', ['夹袄', '夹被']]],
  '模': [['mó', ['模型', '模仿', '模糊']], ['mú', ['模样', '模具', '模子']]],
  '应': [['yīng', ['应该', '应当', '应有尽有']], ['yìng', ['答应', '反应', '回应']]],
  '答': [['dá', ['回答', '答案', '解答']], ['dā', ['答应', '答理']]],
  '骨': [['gǔ', ['骨头', '骨干', '傲骨']], ['gū', ['花骨朵', '骨碌']]],
  '重': [['zhòng', ['重要', '重量', '尊重']], ['chóng', ['重复', '重新', '重叠']]],
  '觉': [['jué', ['觉得', '感觉', '觉察']], ['jiào', ['睡觉', '午觉', '睡大觉']]],
  '落': [['luò', ['落叶', '降落', '落后']], ['là', ['落下', '丢三落四']]],
  '载': [['zài', ['满载', '载重', '装载']], ['zǎi', ['记载', '刊载', '一年半载']]],
  '参': [['cān', ['参加', '参观', '参考']], ['shēn', ['人参', '海参']], ['cēn', ['参差不齐']]],
  '担': [['dān', ['担心', '承担', '担任']], ['dàn', ['扁担', '担子', '重担']]],
  '斗': [['dòu', ['战斗', '斗争', '争奇斗艳']], ['dǒu', ['北斗', '斗笠', '一斗']]],
  '几': [['jǐ', ['几个', '几何', '几年']], ['jī', ['几乎', '茶几', '窗明几净']]],
  '好': [['hǎo', ['美好', '友好', '好事']], ['hào', ['爱好', '好奇', '好学']]],
  '挑': [['tiāo', ['挑选', '挑水', '挑剔']], ['tiǎo', ['挑战', '挑灯', '挑明']]],
  '中': [['zhōng', ['中国', '中间', '中心']], ['zhòng', ['中奖', '打中', '百发百中']]],
  '扇': [['shàn', ['扇子', '电扇', '一扇门']], ['shān', ['扇风', '扇动']]],
  '长': [['cháng', ['长城', '长短', '漫长']], ['zhǎng', ['成长', '长大', '班长']]],
  '行': [['xíng', ['行走', '旅行', '行动']], ['háng', ['银行', '一行', '行业']]],
  '乐': [['lè', ['快乐', '欢乐', '乐趣']], ['yuè', ['音乐', '乐器', '乐曲']]],
};

const CURATED_SIMPLE_WORDS = {
  '瓣': ['花瓣', '豆瓣', '蒜瓣', '瓜瓣'],
  '蝶': ['蝴蝶', '彩蝶', '蝶泳', '粉蝶'],
  '燕': ['燕子', '海燕', '雨燕', '燕麦'],
  '融': ['融化', '冰雪消融', '融洽', '融合'],
  '鸳': ['鸳鸯'],
  '鸯': ['鸳鸯'],
  '绒': ['绒毛', '羽绒', '丝绒', '绒线'],
  '舞': ['跳舞', '舞蹈', '飞舞', '鼓舞'],
  '蛛': ['蜘蛛', '蜘蛛网'],
  '蜘': ['蜘蛛'],
  '葫': ['葫芦', '冰糖葫芦'],
  '芦': ['芦苇', '芦芽', '葫芦'],
  '蘑': ['蘑菇'],
  '菇': ['蘑菇', '香菇', '平菇'],
  '狐': ['狐狸', '雪狐'],
  '狸': ['狐狸', '果子狸'],
  '蚂': ['蚂蚁'],
  '蚁': ['蚂蚁', '蚁穴'],
  '蓬': ['莲蓬', '蓬勃', '蓬松'],
  '胀': ['饱胀', '膨胀', '发胀'],
  '懦': ['懦弱'],
  '骄': ['骄傲', '骄阳'],
  '傲': ['骄傲', '傲慢', '高傲'],
  '谦': ['谦虚', '谦让', '谦逊'],
  '溪': ['小溪', '溪水', '山溪'],
  '掠': ['掠过', '飞掠', '掠夺'],
  '倦': ['疲倦', '倦意', '不知疲倦'],
  '痕': ['痕迹', '泪痕', '伤痕'],
  '耕': ['耕地', '春耕', '耕田'],
  '颈': ['颈部', '长颈鹿', '瓶颈'],
  '释': ['解释', '释放', '爱不释手'],
  '衬': ['衬衫', '衬托', '映衬'],
  '衫': ['衬衫', '衣衫', '汗衫'],
  '贼': ['小贼', '窃贼', '盗贼'],
  '驴': ['毛驴', '小驴'],
  '蜡': ['蜡烛', '蜡笔', '蜂蜡'],
  '烛': ['蜡烛', '烛光', '火烛'],
  '皂': ['肥皂', '肥皂泡', '香皂'],
  '廊': ['走廊', '长廊', '画廊'],
};

function cleanStrokeName(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  return rawName.split('|')[0].replace(/\d+$/g, '').trim();
}

function getWordData(ch) {
  if (CURATED_POLY_WORDS[ch]) {
    const pw = CURATED_POLY_WORDS[ch];
    const flat = [];
    for (const [, ws] of pw) {
      for (const w of ws) {
        if (!flat.includes(w)) flat.push(w);
      }
    }
    return { w: flat.slice(0, 6), pw };
  }

  if (CURATED_SIMPLE_WORDS[ch]) {
    return { w: CURATED_SIMPLE_WORDS[ch], pw: null };
  }

  const pyMap = charWordByPinyin.get(ch);
  const flatWords = [];
  let polyGroups = null;

  if (pyMap && pyMap.size > 0) {
    const groupScores = [];
    for (const [py, list] of pyMap.entries()) {
      list.sort((a, b) => b.score - a.score);
      const topWords = [];
      for (const item of list) {
        if (!topWords.includes(item.word)) {
          topWords.push(item.word);
          if (topWords.length >= 3) break;
        }
      }
      const maxScore = list[0] ? list[0].score : 0;
      if (topWords.length > 0) {
        groupScores.push({ py, words: topWords, maxScore });
      }
    }
    groupScores.sort((a, b) => b.maxScore - a.maxScore);

    const significant = groupScores.filter(
      (g, idx) => idx === 0 || g.maxScore >= groupScores[0].maxScore * 0.04
    );
    if (significant.length >= 2) {
      polyGroups = significant.slice(0, 3).map((g) => [g.py, g.words]);
    }

    const allCandidates = [];
    for (const g of groupScores) {
      for (const item of pyMap.get(g.py).slice(0, 6)) {
        allCandidates.push(item);
      }
    }
    allCandidates.sort((a, b) => b.score - a.score);
    for (const item of allCandidates) {
      if (!flatWords.includes(item.word)) {
        flatWords.push(item.word);
        if (flatWords.length >= 5) break;
      }
    }
  }

  if (flatWords.length < 2) {
    try {
      const cw = cnchar.words(ch) || [];
      for (const w of cw) {
        if (typeof w === 'string' && w.length >= 2 && w.length <= 4 && !flatWords.includes(w)) {
          flatWords.push(w);
          if (flatWords.length >= 4) break;
        }
      }
    } catch (_) {}
  }

  return { w: flatWords, pw: polyGroups };
}

function getIdiomsForChar(ch) {
  const list = charIdiomsMap.get(ch);
  if (!list || list.length === 0) return [];
  list.sort((a, b) => b.freq - a.freq);
  const out = [];
  for (const item of list) {
    // Only include idioms that have verified explanations when idiomDetailMap is loaded
    if (idiomDetailMap.size > 0 && !idiomDetailMap.has(item.word)) continue;
    if (!out.includes(item.word)) {
      out.push(item.word);
      if (out.length >= 4) break;
    }
  }
  return out;
}

fs.mkdirSync(vendorDir, { recursive: true });
fs.mkdirSync(dataOutDir, { recursive: true });

// 1. Copy vendor JS bundles (100% offline, zero CDN)
fs.copyFileSync(
  path.join(rootDir, 'node_modules', 'hanzi-writer', 'dist', 'hanzi-writer.min.js'),
  path.join(vendorDir, 'hanzi-writer.min.js')
);
fs.copyFileSync(
  path.join(rootDir, 'node_modules', 'pinyin-pro', 'dist', 'index.js'),
  path.join(vendorDir, 'pinyin-pro.min.js')
);

// 2. Pack enriched hanzi-writer-data + build reverse radical & pinyin indexes
const srcDataDir = path.join(rootDir, 'node_modules', 'hanzi-writer-data');
const allFiles = fs.readdirSync(srcDataDir);
const buckets = Array.from({ length: BUCKET_COUNT }, () => ({}));

// Reverse indexes for offline Dictionary Lookup (部首查字 / 拼音查字)
// radicalIndex: { [radStrokeCount]: { [radical]: { [restStrokes]: string[] } } }
const radicalIndex = {};
// pinyinIndex: { [toneless]: { [toned]: string[] } }
const pinyinIndex = {};
const usedIdiomsSet = new Set();

let charCount = 0;
let withRadical = 0;
let withStrokeNames = 0;
let withWords = 0;
let withPoly = 0;
let withIdioms = 0;
let withDefs = 0;
let withConfusables = 0;

for (const file of allFiles) {
  if (!file.endsWith('.json') || file === 'all.json' || file === 'package.json') continue;
  const charName = file.slice(0, -5);
  const chars = Array.from(charName);
  if (chars.length !== 1) continue;

  const ch = chars[0];
  const code = ch.codePointAt(0);
  const bucketIdx = code % BUCKET_COUNT;

  const raw = JSON.parse(fs.readFileSync(path.join(srcDataDir, file), 'utf8'));
  if (!raw || !Array.isArray(raw.strokes)) continue;

  const totalStrokes = raw.strokes.length;
  const compact = {
    strokes: raw.strokes,
    medians: raw.medians,
  };
  if (Array.isArray(raw.radStrokes)) {
    compact.radStrokes = raw.radStrokes;
  }

  // Radical & structure + reverse radical index
  try {
    const radRes = cnchar.radical(ch);
    if (Array.isArray(radRes) && radRes[0] && radRes[0].radical) {
      const rad = radRes[0].radical;
      const rc = typeof radRes[0].radicalCount === 'number' ? radRes[0].radicalCount : 0;
      compact.r = rad;
      if (rc > 0) compact.rc = rc;
      if (radRes[0].struct) compact.st = radRes[0].struct;
      withRadical++;

      if (rc > 0) {
        const rest = Math.max(0, totalStrokes - rc);
        if (!radicalIndex[rc]) radicalIndex[rc] = {};
        if (!radicalIndex[rc][rad]) radicalIndex[rc][rad] = {};
        if (!radicalIndex[rc][rad][rest]) radicalIndex[rc][rad][rest] = [];
        radicalIndex[rc][rad][rest].push(ch);
      }
    }
  } catch (_) {}

  // Reverse pinyin index (only for common/indexable chars with radical or words to keep index crisp & useful)
  try {
    const tonedArr = Array.from(new Set(getPinyinLib(ch, { multiple: true, type: 'array' }))).filter(Boolean);
    const tonelessArr = Array.from(
      new Set(getPinyinLib(ch, { multiple: true, toneType: 'none', type: 'array' }))
    ).filter(Boolean);
    if (tonedArr.length > 0 && tonelessArr.length > 0 && (compact.r || charWordByPinyin.has(ch))) {
      tonedArr.forEach((toned, idx) => {
        const toneless = (tonelessArr[idx] || tonelessArr[0] || '').toLowerCase().replace(/[^a-zü]/g, '');
        if (!toneless) return;
        const key = toneless.replace(/ü/g, 'v');
        if (!pinyinIndex[key]) pinyinIndex[key] = {};
        if (!pinyinIndex[key][toned]) pinyinIndex[key][toned] = [];
        if (!pinyinIndex[key][toned].includes(ch)) {
          pinyinIndex[key][toned].push(ch);
        }
      });
    }
  } catch (_) {}

  // Standard Chinese stroke names (strictly matching hanzi-writer stroke count)
  try {
    const orderRes = cnchar.stroke(ch, 'order', 'name');
    if (Array.isArray(orderRes) && Array.isArray(orderRes[0]) && orderRes[0].length === totalStrokes) {
      const cleaned = orderRes[0].map(cleanStrokeName);
      if (cleaned.every((n) => n.length > 0)) {
        compact.sn = cleaned;
        withStrokeNames++;
      }
    }
  } catch (_) {}

  // Words & polyphone groups
  const wordData = getWordData(ch);
  if (wordData.w.length > 0) {
    compact.w = wordData.w;
    withWords++;
  }
  if (wordData.pw && wordData.pw.length >= 2) {
    compact.pw = wordData.pw;
    withPoly++;
  }

  // Frequency-ranked 4-character idioms
  const idioms = getIdiomsForChar(ch);
  if (idioms.length > 0) {
    compact.id = idioms;
    idioms.forEach((w) => usedIdiomsSet.add(w));
    withIdioms++;
  }

  // Concise modern definition
  const def = xinhuaDefMap.get(ch);
  if (def) {
    compact.df = def;
    withDefs++;
  }

  // Elementary confusable siblings
  const peers = confusableMap.get(ch);
  if (peers && peers.size > 0) {
    compact.cf = Array.from(peers).slice(0, 6);
    withConfusables++;
  }

  buckets[bucketIdx][ch] = compact;
  charCount++;
}

let totalBytes = 0;
for (let i = 0; i < BUCKET_COUNT; i++) {
  const outName = `b${String(i).padStart(2, '0')}.json`;
  const jsonStr = JSON.stringify(buckets[i]);
  totalBytes += Buffer.byteLength(jsonStr, 'utf8');
  fs.writeFileSync(path.join(dataOutDir, outName), jsonStr, 'utf8');
}

// Compact radical index: convert char arrays to strings for tiny size & instant parsing
const compactRadicalIndex = {};
for (const rc of Object.keys(radicalIndex).sort((a, b) => Number(a) - Number(b))) {
  compactRadicalIndex[rc] = {};
  const rads = Object.keys(radicalIndex[rc]).sort((a, b) => {
    const countA = Object.values(radicalIndex[rc][a]).reduce((s, arr) => s + arr.length, 0);
    const countB = Object.values(radicalIndex[rc][b]).reduce((s, arr) => s + arr.length, 0);
    return countB - countA;
  });
  for (const rad of rads) {
    compactRadicalIndex[rc][rad] = {};
    for (const rest of Object.keys(radicalIndex[rc][rad]).sort((a, b) => Number(a) - Number(b))) {
      compactRadicalIndex[rc][rad][rest] = radicalIndex[rc][rad][rest].join('');
    }
  }
}
const radJson = JSON.stringify(compactRadicalIndex);
fs.writeFileSync(path.join(dataOutDir, 'index-radicals.json'), radJson, 'utf8');

// Compact pinyin index: sort common words first inside each toned bucket
const compactPinyinIndex = {};
for (const key of Object.keys(pinyinIndex).sort()) {
  compactPinyinIndex[key] = {};
  for (const toned of Object.keys(pinyinIndex[key]).sort()) {
    const sorted = pinyinIndex[key][toned].sort((a, b) => {
      const aHasW = charWordByPinyin.has(a) ? 1 : 0;
      const bHasW = charWordByPinyin.has(b) ? 1 : 0;
      return bHasW - aHasW;
    });
    compactPinyinIndex[key][toned] = sorted.join('');
  }
}
const pyJson = JSON.stringify(compactPinyinIndex);
fs.writeFileSync(path.join(dataOutDir, 'index-pinyin.json'), pyJson, 'utf8');

// Pack only the referenced idioms with full explanations into www/data/idioms.json
const packedIdioms = {};
for (const word of Array.from(usedIdiomsSet).sort()) {
  if (idiomDetailMap.has(word)) {
    packedIdioms[word] = idiomDetailMap.get(word);
  }
}
const idiomsJson = JSON.stringify(packedIdioms);
fs.writeFileSync(path.join(dataOutDir, 'idioms.json'), idiomsJson, 'utf8');

// Copy Grades 3-6 textbook sync JSON (and remove legacy grade3.json if present)
fs.rmSync(path.join(dataOutDir, 'grade3.json'), { force: true });
fs.copyFileSync(syncGradesPath, path.join(dataOutDir, 'sync-grades.json'));

console.log(
  `Packed ${charCount} chars (${(totalBytes / 1024 / 1024).toFixed(2)} MB) | ` +
    `rad=${withRadical}, sn=${withStrokeNames}, words=${withWords}, poly=${withPoly}, ` +
    `idioms=${withIdioms} (${Object.keys(packedIdioms).length} detailed, ${(Buffer.byteLength(idiomsJson) / 1024).toFixed(1)} KB), ` +
    `defs=${withDefs}, confusables=${withConfusables}`
);
console.log(
  `Reverse indexes: radicals=${(Buffer.byteLength(radJson) / 1024).toFixed(1)} KB, ` +
    `pinyin=${(Buffer.byteLength(pyJson) / 1024).toFixed(1)} KB`
);

// Mirror www/ into android/app/src/main/assets/www/
function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

fs.rmSync(androidAssetsDir, { recursive: true, force: true });
copyDirSync(wwwDir, androidAssetsDir);
console.log(`Synced offline web assets to ${androidAssetsDir}`);
