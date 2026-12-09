(function () {
  'use strict';

  var P = window.FigureParser, F = window.PlushFigure;
  var STORE_KEY = 'ooc-animal-figure:v1';
  var ARCHIVE_KEY = 'ooc-animal-figure:archive:v1';
  var ARCHIVE_MAX = 30;

  /* ---------- OOC 문구 ---------- */
  var OOC_TEXT =
    '(OOC: 롤플레이를 잠깐 멈추고 답해줘. {{char}}의 모습을 동물로 바꿔서 작은 봉제인형으로 만들려고 해. ' +
    '설정과 지금까지의 대화를 바탕으로 {{char}}에게 가장 어울리는 동물 하나를 골라, 그 모습과 오늘 차림을 적어 줘. ' +
    '색은 "크림색"처럼 구체적으로, 표정·포즈·한마디는 {{char}}의 성격과 말투 그대로, 한마디는 {{user}}에게 건네는 말로. ' +
    '아래 형식 그대로만 답하고, 형식 외의 말은 하지 마.\n\n' +
    '이름: {{char}}\n' +
    '동물: (닮은 동물 하나)\n' +
    '털: 색 | 무늬\n' +
    '눈: 색\n' +
    '옷: 색 | 종류 (안 입었으면 없음)\n' +
    '소품: (들고 있거나 걸친 것)\n' +
    '표정: \n' +
    '포즈: \n' +
    '한마디: \n\n' +
    '예시 한 줄 → 털: 크림색 | 귀와 꼬리 끝만 갈색)';

  var RETRY_TEXT =
    '(OOC: 롤플레이를 잠깐 멈추고 답해줘. 방금 답은 형식이 달라서 읽지 못했어. ' +
    '{{char}}의 설정과 말투는 그대로 두고, 지문이나 대사 없이 아래 라벨로 시작하는 줄만 한 줄씩 써 줘. 동물은 {{char}}와 닮은 동물 하나로. 형식 외의 말은 하지 마.\n\n' +
    '이름: \n동물: \n털: \n눈: \n옷: \n소품: \n표정: \n포즈: \n한마디: \n\n' +
    '예시 한 줄 → 동물: 고양이)';

  var SAMPLE =
    '*잠깐 고민하더니 휴대폰을 내려놓는다*\n' +
    '이름: 한여름\n' +
    '동물: 고양이\n' +
    '털: 크림색 | 귀랑 꼬리 끝은 갈색\n' +
    '눈: 호박색\n' +
    '옷: 연분홍 | 가디건\n' +
    '소품: 꽃다발, 리본\n' +
    '표정: 수줍게 웃음\n' +
    '포즈: 꽃다발을 내미는 중\n' +
    '한마디: 이거… 지나가다 예뻐서 산 거야. 진짜야.';

  /* ---------- 배경 테마 ---------- */
  var THEMES = {
    cream: { bg: '#f5e9dc', rim: [1, 0.95, 0.9], amb: 0.52, shadow: 'rgba(120,80,50,.2)', page: '#fbf5ee' },
    pink: { bg: '#f8dbe1', rim: [1, 0.93, 0.95], amb: 0.52, shadow: 'rgba(160,70,95,.2)', page: '#fdf1f3' },
    butter: { bg: '#f7e9bf', rim: [1, 0.97, 0.88], amb: 0.52, shadow: 'rgba(140,105,40,.2)', page: '#fdf8e7' },
    mint: { bg: '#d8eee1', rim: [0.94, 1, 0.96], amb: 0.52, shadow: 'rgba(50,110,80,.2)', page: '#f0f8f3' },
    sky: { bg: '#d9e9f6', rim: [0.93, 0.97, 1], amb: 0.52, shadow: 'rgba(50,90,130,.2)', page: '#f1f7fc' },
    night: { bg: '#2f3149', rim: [0.75, 0.8, 1], amb: 0.48, shadow: 'rgba(0,0,0,.35)', page: '#25273a' }
  };
  var OLD_THEME = { sunset: 'cream', blossom: 'pink', summer: 'sky' };
  function themeKey(k) { return THEMES[k] ? k : OLD_THEME[k] || 'cream'; }

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    stage: $('stage'), bg: $('bg'), fig: $('fig'), bubble: $('bubble'), plate: $('plate'), badge: $('badge'),
    rotL: $('rotL'), rotR: $('rotR'), motionBtn: $('motionBtn'),
    themeBtns: Array.prototype.slice.call(document.querySelectorAll('.themes [data-theme]')),
    sampleActions: $('sampleActions'), afterActions: $('afterActions'), saveBtn: $('saveBtn'), againBtn: $('againBtn'),
    slip: $('slip'), sTitle: $('sTitle'), sDate: $('sDate'), sNo: $('sNo'), sItems: $('sItems'), sTotal: $('sTotal'),
    sParts: $('sParts'), sMemo: $('sMemo'), sBarcode: $('sBarcode'), sCode: $('sCode'),
    charName: $('charName'), userName: $('userName'), oocText: $('oocText'), oocCount: $('oocCount'), copyOoc: $('copyOoc'),
    reply: $('reply'), buildBtn: $('buildBtn'), clearBtn: $('clearBtn'),
    notice: $('notice'), noticeTitle: $('noticeTitle'), noticeList: $('noticeList'), retryBox: $('retryBox'), retryText: $('retryText'), copyRetry: $('copyRetry'),
    archiveList: $('archiveList'), archiveCount: $('archiveCount'), archiveEmpty: $('archiveEmpty'), archiveClear: $('archiveClear'), wipeAll: $('wipeAll'),
    pngModal: $('pngModal'), pngImg: $('pngImg'), pngLink: $('pngLink'), pngClose: $('pngClose'), toast: $('toast')
  };

  var state = { theme: 'cream', motion: true, char: '', user: '', reply: '' };
  var reduceMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var current = null; // { spec, parsed, seed, polys, sample, id }

  /* ---------- 이름 치환 + 조사 ---------- */
  function hasBatchim(word) {
    var ch = word.charAt(word.length - 1), code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0;
    if (/[013678]/.test(ch)) return true;
    if (/[lmnr]/i.test(ch)) return true;
    return false;
  }
  var JOSA = { '이가': ['이', '가'], '은는': ['은', '는'], '을를': ['을', '를'], '과와': ['과', '와'], '아야': ['아', '야'] };
  function fill(template) {
    var names = { char: cleanName(state.char), user: cleanName(state.user) };
    var out = template;
    ['char', 'user'].forEach(function (key) {
      var v = names[key];
      if (!v) return;
      out = out.replace(new RegExp('\\{\\{' + key + '\\}\\}\\((이|은|을|과|아)\\)(가|는|를|와|야)', 'g'), function (_, a, b) {
        var pair = JOSA[a + b];
        return v + (pair ? (hasBatchim(v) ? pair[0] : pair[1]) : '');
      });
      out = out.split('{{' + key + '}}').join(v);
    });
    return out;
  }
  function cleanName(s) { return String(s || '').replace(/[\r\n\t{}]/g, ' ').trim().slice(0, 20); }

  function renderOoc() {
    var t = fill(OOC_TEXT);
    el.oocText.textContent = t;
    el.oocCount.textContent = t.length + '자';
    el.retryText.textContent = fill(RETRY_TEXT);
  }

  /* ---------- 저장 (이 브라우저만) ---------- */
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ theme: state.theme, motion: state.motion, char: state.char, user: state.user, reply: el.reply.value })); } catch (e) { /* 저장 불가 */ }
  }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (d && typeof d === 'object') {
        if (d.theme) state.theme = themeKey(d.theme);
        if (typeof d.motion === 'boolean') state.motion = d.motion;
        if (typeof d.char === 'string') state.char = d.char.slice(0, 20);
        if (typeof d.user === 'string') state.user = d.user.slice(0, 20);
        if (typeof d.reply === 'string') state.reply = d.reply.slice(0, 8000);
      }
    } catch (e) { /* 깨진 값은 무시 */ }
  }
  function loadArchive() {
    try { var a = JSON.parse(localStorage.getItem(ARCHIVE_KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return x && typeof x.reply === 'string'; }) : []; } catch (e) { return []; }
  }
  function saveArchive(list) { try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(list.slice(0, ARCHIVE_MAX))); } catch (e) { toast('저장 공간이 부족해 진열장에 넣지 못했어요'); } }

  /* ---------- 복사 / 토스트 ---------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  var toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2000);
  }
  function copyFrom(node) {
    copyText(node.textContent).then(function (ok) { toast(ok ? '복사했어요. 채팅창에 붙여넣으세요' : '복사가 막혔어요. 글을 길게 눌러 직접 복사해 주세요'); });
  }

  /* =====================================================================
   * 진열대: 배경 + 피규어
   * ===================================================================== */
  var view = new F.View(el.fig);
  var yawBase = 0.35, yawShown = 0.35, t0 = performance.now(), raf = 0, visible = true, dragging = false;

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) { var s = seed || 1; return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; }; }
  function hexMix(a, b, t) { return P.mixHex(a, b, t); }

  // 진열대 배경: 단색 + 발밑 그림자
  function drawBackground(canvas, theme, w, h, scale) {
    var T = THEMES[themeKey(theme)], ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = T.bg; ctx.fillRect(0, 0, w, h);
    if (photo.img) {
      var iw = photo.img.naturalWidth || photo.img.width, ih = photo.img.naturalHeight || photo.img.height;
      var k = Math.max(w / iw, h / ih) * photo.scale / 100, dw = iw * k, dh = ih * k;
      ctx.save(); ctx.globalAlpha = photo.opacity / 100;
      ctx.drawImage(photo.img, (w - dw) * photo.x / 100, (h - dh) * photo.y / 100, dw, dh);
      ctx.restore();
    }
    var sy = view.project([0, 0, 0], 0, 0)[1] / el.fig.height * h, r = w * 0.25;
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, T.shadow); g.addColorStop(0.6, T.shadow.replace(/[\d.]+\)$/, '0.08)')); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(w / 2, sy); ctx.scale(1, 0.17);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  /* ---------- 배경 사진 (이 브라우저에만) ---------- */
  var BG_KEY = 'ooc-animal-figure:bg:v1';
  var photo = { src: '', img: null, opacity: 60, scale: 100, x: 50, y: 50 };
  var bgEls = { file: $('bgFile'), del: $('bgDel'), ctl: $('bgCtl'), sl: { opacity: $('bgOpacity'), scale: $('bgScale'), x: $('bgX'), y: $('bgY') } };
  function savePhoto() {
    try { if (photo.src) localStorage.setItem(BG_KEY, JSON.stringify({ src: photo.src, opacity: photo.opacity, scale: photo.scale, x: photo.x, y: photo.y })); }
    catch (e) { toast('사진이 커서 이 브라우저에 저장하지 못했어요'); }
  }
  function syncPhotoUi() {
    var on = !!photo.img;
    bgEls.del.hidden = !on; bgEls.ctl.hidden = !on;
    Object.keys(bgEls.sl).forEach(function (k) {
      bgEls.sl[k].value = photo[k];
      $('bg' + k.charAt(0).toUpperCase() + k.slice(1) + 'Out').textContent = photo[k] + (k === 'x' || k === 'y' ? '' : '%');
    });
  }
  function redrawBg() { drawBackground(el.bg, state.theme, cssW, cssH, dpr); }
  function usePhoto(src, done) {
    var im = new Image();
    im.onload = function () { photo.img = im; photo.src = src; syncPhotoUi(); redrawBg(); if (done) done(); };
    im.onerror = function () { toast('사진을 열지 못했어요'); };
    im.src = src;
  }
  function clearPhoto(silent) {
    photo.img = null; photo.src = '';
    try { localStorage.removeItem(BG_KEY); } catch (e) { /* 무시 */ }
    syncPhotoUi(); redrawBg();
    if (!silent) toast('사진을 뺐어요');
  }
  bgEls.file.addEventListener('change', function () {
    var f = bgEls.file.files && bgEls.file.files[0];
    bgEls.file.value = '';
    if (!f || !/^image\//.test(f.type)) return;
    var url = URL.createObjectURL(f), im = new Image();
    im.onload = function () {
      // 저장 공간을 아끼려고 긴 변 1200px JPEG로 줄인다
      var k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      photo.scale = 100; photo.x = 50; photo.y = 50;
      usePhoto(c.toDataURL('image/jpeg', 0.85), function () { savePhoto(); toast('배경 사진을 넣었어요'); });
    };
    im.onerror = function () { URL.revokeObjectURL(url); toast('이 파일은 사진으로 열 수 없어요'); };
    im.src = url;
  });
  bgEls.del.addEventListener('click', function () { clearPhoto(false); });
  Object.keys(bgEls.sl).forEach(function (k) {
    bgEls.sl[k].addEventListener('input', function () { photo[k] = +bgEls.sl[k].value; syncPhotoUi(); redrawBg(); });
    bgEls.sl[k].addEventListener('change', savePhoto);
  });
  function loadPhoto() {
    try {
      var d = JSON.parse(localStorage.getItem(BG_KEY) || 'null');
      if (d && typeof d.src === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(d.src)) {
        ['opacity', 'scale', 'x', 'y'].forEach(function (k) { if (typeof d[k] === 'number' && isFinite(d[k])) photo[k] = d[k]; });
        usePhoto(d.src);
      }
    } catch (e) { /* 깨진 값은 무시 */ }
    syncPhotoUi();
  }

  function polyCircle(ctx, x, y, r, col, n) {
    ctx.fillStyle = col; ctx.beginPath();
    for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
  }

  var cssW = 0, cssH = 0, dpr = 1;
  function resize() {
    var r = el.stage.getBoundingClientRect();
    cssW = Math.max(1, Math.round(r.width)); cssH = Math.max(1, Math.round(r.height));
    dpr = Math.min(window.devicePixelRatio || 1, view.mode === 'webgl' ? 2.5 : 2);
    [el.bg, el.fig].forEach(function (c) { c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr); });
    drawBackground(el.bg, state.theme, cssW, cssH, dpr);
    renderFrame(performance.now());
  }

  function themeParams() {
    var T = THEMES[state.theme];
    return { rim: T.rim, amb: T.amb, base: F.rgb(T.base), baseTop: F.rgb(T.baseTop) };
  }
  function animating() { return state.motion && !reduceMQ.matches && visible && !document.hidden; }

  function renderFrame(now) {
    if (!current) return;
    var t = (now - t0) / 1000, o = themeParams();
    var moving = animating() && !dragging;
    yawShown += (yawBase - yawShown) * (reduceMQ.matches ? 1 : 0.25);
    o.yaw = yawShown + (moving ? Math.sin(t * 0.55) * 0.32 : 0);
    o.bob = moving ? (Math.sin(t * 1.7) * 0.5 + 0.5) * 0.035 : 0;
    view.render(o);
  }
  function loop(now) {
    raf = 0;
    renderFrame(now);
    if (animating() || dragging || Math.abs(yawBase - yawShown) > 0.002) raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }

  /* ---------- 돌리기 ---------- */
  var dragX = 0, dragId = null;
  el.fig.addEventListener('pointerdown', function (e) {
    dragId = e.pointerId; dragX = e.clientX; dragging = true;
    try { el.fig.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
    el.stage.classList.add('dragged');
    kick();
  });
  el.fig.addEventListener('pointermove', function (e) {
    if (!dragging || e.pointerId !== dragId) return;
    var dx = e.clientX - dragX; dragX = e.clientX;
    yawBase += dx * 0.012; yawShown = yawBase;
    kick();
  });
  function endDrag() { dragging = false; dragId = null; kick(); }
  el.fig.addEventListener('pointerup', endDrag);
  el.fig.addEventListener('pointercancel', endDrag);
  el.fig.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); yawBase += e.key === 'ArrowRight' ? 0.35 : -0.35; el.stage.classList.add('dragged'); kick();
    } else if (e.key === 'Home') { e.preventDefault(); yawBase = 0; kick(); }
  });
  el.rotL.addEventListener('click', function () { yawBase -= Math.PI / 4; el.stage.classList.add('dragged'); kick(); });
  el.rotR.addEventListener('click', function () { yawBase += Math.PI / 4; el.stage.classList.add('dragged'); kick(); });

  function renderMotionBtn() {
    var reduced = reduceMQ.matches;
    el.motionBtn.hidden = reduced;
    el.motionBtn.setAttribute('aria-pressed', state.motion ? 'false' : 'true');
    el.motionBtn.setAttribute('data-on', state.motion ? '1' : '0');
    el.motionBtn.querySelector('span').textContent = state.motion ? '멈추기' : '움직이기';
  }
  el.motionBtn.addEventListener('click', function () { state.motion = !state.motion; renderMotionBtn(); save(); kick(); });
  if (reduceMQ.addEventListener) reduceMQ.addEventListener('change', function () { renderMotionBtn(); kick(); });
  document.addEventListener('visibilitychange', kick);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; kick(); }).observe(el.stage);
  }

  function setTheme(t) {
    if (!THEMES[t]) return;
    state.theme = t;
    el.stage.setAttribute('data-theme', t);
    el.themeBtns.forEach(function (b) {
      var on = b.getAttribute('data-theme') === t;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    drawBackground(el.bg, t, cssW, cssH, dpr);
    renderFrame(performance.now());
    save();
  }
  el.themeBtns.forEach(function (b, i) {
    b.addEventListener('click', function () { setTheme(b.getAttribute('data-theme')); });
    b.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var n = el.themeBtns[(i + (e.key === 'ArrowRight' ? 1 : el.themeBtns.length - 1)) % el.themeBtns.length];
      setTheme(n.getAttribute('data-theme')); n.focus();
    });
  });

  /* =====================================================================
   * 피규어 만들기
   * ===================================================================== */
  var FACE_KO = { smile: '미소', laugh: '활짝 웃음', shy: '수줍음', wink: '윙크', surprised: '놀람', sleepy: '졸림', sad: '시무룩', angry: '뿔남', pout: '뾰로통', smirk: '씩 웃음', neutral: '덤덤' };
  var POSE_KO = { stand: '서 있기', hold: '들고 있기', reach: '내밀기', wave: '앞발 흔들기', vsign: '브이', cross: '앞발 모으기', back: '뒷짐', heart: '하트', cheer: '만세', scratch: '머리 긁적', think: '턱 괴기' };

  function figureLabel(spec, values) {
    var bits = [];
    function add(k, label) { if (values[k]) bits.push(label + ' ' + values[k].replace(/\s*\|\s*/g, ' ').replace(/\n/g, ' ')); }
    bits.push(spec.sp.ko + ' 모습');
    add('fur', '털'); add('eyes', '눈'); add('clothes', '옷'); add('prop', '소품');
    bits.push('표정 ' + FACE_KO[spec.face]); bits.push('포즈 ' + POSE_KO[spec.pose]);
    return (spec.name || '이름 없는') + ' 동물 봉제인형. ' + bits.join(', ') + '. 좌우 화살표 키로 돌려 볼 수 있어요.';
  }

  function show(text, opts) {
    opts = opts || {};
    var parsed = P.parse(text);
    if (!parsed.found) return parsed;
    var spec = P.interpret(parsed.values, { charName: cleanName(state.char) });
    var built = F.build(spec, { step: view.mode === 'webgl' ? 0.02 : 0.034 });
    view.setMesh(built.mesh);
    var seed = hashStr(text);
    current = { spec: spec, parsed: parsed, seed: seed, stuffing: built.stuffing, sample: !!opts.sample, id: opts.id || null };
    el.fig.setAttribute('aria-label', figureLabel(spec, parsed.values));
    // 말풍선 · 이름표 (모두 textContent)
    var line = spec.line.replace(/\s*\n\s*/g, ' ');
    el.bubble.hidden = !line;
    el.bubble.textContent = line;
    el.bubble.classList.toggle('long', line.length > 55);
    el.bubble.classList.toggle('xlong', line.length > 110);
    el.plate.textContent = spec.name ? spec.name : '';
    el.badge.hidden = !opts.sample;
    el.sampleActions.hidden = !opts.sample;
    el.afterActions.hidden = !!opts.sample;
    if (opts.sample) el.slip.hidden = true;
    else drawSlip(spec, parsed, seed, current.stuffing, opts.fresh);
    yawBase = opts.sample ? 0.35 : 0.2;
    yawShown = yawBase;
    renderFrame(performance.now());
    kick();
    return parsed;
  }

  /* ---------- 제작 명세서 (영수증) ---------- */
  var SVGNS = 'http://www.w3.org/2000/svg';
  function barList(seed) {
    var r = rng(seed), x = 4, out = [];
    while (x < 196) {
      var w = 0.8 + Math.floor(r() * 4) * 0.8;
      if (x + w > 196) break;
      out.push([x, w]);
      x += w + 0.8 + Math.floor(r() * 3) * 0.8;
    }
    return out;
  }
  function codeDigits(seed) { return String(seed).padStart(10, '0').slice(0, 12).replace(/(\d{4})(?=\d)/g, '$1 '); }
  function today() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function slipRows(spec, values) {
    function v(k) { return values[k] ? values[k].replace(/\s*\|\s*/g, ' · ').replace(/\n/g, ' ') : ''; }
    return [
      { k: '동물', v: v('animal'), note: spec.sp.ko + (values.animal && !spec.speciesKnown ? '' : ''), keepNote: values.animal && !spec.speciesKnown ? '모르는 동물 → ' + spec.sp.ko : '' },
      { k: '털', v: v('fur'), sw: spec.fur.color, sw2: spec.fur.patt },
      { k: '눈', v: v('eyes'), sw: spec.eyes.color },
      { k: '옷', v: v('clothes'), sw: spec.clothes.type === 'none' ? null : spec.clothes.color, note: '맨몸(털)' },
      { k: '소품', v: v('prop') },
      { k: '표정', v: v('face'), note: FACE_KO[spec.face] },
      { k: '포즈', v: v('pose'), note: POSE_KO[spec.pose] }
    ];
  }
  function drawSlip(spec, parsed, seed, polys, fresh) {
    var values = parsed.values;
    el.sTitle.textContent = (spec.name || '이름 없는 아이') + '의 인형';
    el.sDate.textContent = today();
    el.sNo.textContent = 'No.' + String(seed % 10000).padStart(4, '0');
    while (el.sItems.firstChild) el.sItems.removeChild(el.sItems.firstChild);
    slipRows(spec, values).forEach(function (r) {
      var li = document.createElement('li');
      var k = document.createElement('span'); k.className = 'k'; k.textContent = r.k;
      var v = document.createElement('span'); v.className = 'v';
      [r.sw, r.sw2].forEach(function (c) { if (!c) return; var sw = document.createElement('i'); sw.className = 'sw'; sw.style.background = c; sw.setAttribute('aria-hidden', 'true'); v.appendChild(sw); });
      var tx = document.createElement('span');
      if (r.v) tx.textContent = r.v + (r.keepNote ? ' (' + r.keepNote + ')' : '');
      else { tx.textContent = '기록 없음' + (r.note ? ' → ' + r.note : r.sw ? ' → 기본색' : ''); tx.className = 'empty'; }
      v.appendChild(tx);
      li.appendChild(k); li.appendChild(v);
      el.sItems.appendChild(li);
    });
    el.sTotal.textContent = '솜 ' + polys + 'g';
    var rowsN = slipRows(spec, values), got = rowsN.length - rowsN.filter(function (r) { return !r.v; }).length;
    el.sParts.textContent = '읽어 낸 부위 ' + got + ' / ' + rowsN.length;
    el.sMemo.textContent = spec.line ? '“' + spec.line + '”' : '기록 없음';
    el.sMemo.classList.toggle('empty', !spec.line);
    while (el.sBarcode.firstChild) el.sBarcode.removeChild(el.sBarcode.firstChild);
    barList(seed).forEach(function (b) {
      var rect = document.createElementNS(SVGNS, 'rect');
      rect.setAttribute('x', b[0].toFixed(2)); rect.setAttribute('y', '0'); rect.setAttribute('width', b[1].toFixed(2)); rect.setAttribute('height', '48');
      el.sBarcode.appendChild(rect);
    });
    el.sCode.textContent = codeDigits(seed);
    el.slip.hidden = false;
    if (fresh && !reduceMQ.matches) { el.slip.classList.remove('print-in'); void el.slip.offsetWidth; el.slip.classList.add('print-in'); }
  }

  /* ---------- 안내 ---------- */
  var PROBLEM_TEXT = {
    empty: '붙여넣은 내용이 비어 있어요. 캐릭터의 답을 붙여넣어 주세요.',
    'pasted-ooc': 'OOC 문구를 그대로 붙여넣은 것 같아요. 채팅에 보낸 뒤 캐릭터가 한 "답"을 붙여넣어 주세요.',
    roleplay: '캐릭터가 롤플레이(대사·지문)로만 답한 것 같아요. "동물:", "털:" 같은 줄이 없어요.',
    'no-labels': '"동물:", "털:"처럼 줄 앞의 머리말을 찾지 못했어요. 형식이 많이 바뀐 것 같아요.'
  };
  function notice(kind, title, items, retry) {
    el.notice.hidden = false;
    el.notice.classList.toggle('ok', kind === 'ok');
    el.noticeTitle.textContent = title;
    while (el.noticeList.firstChild) el.noticeList.removeChild(el.noticeList.firstChild);
    items.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; el.noticeList.appendChild(li); });
    el.retryBox.hidden = !retry;
  }

  function build() {
    save();
    var text = el.reply.value;
    var parsed = P.parse(text);
    if (!parsed.found) {
      notice('err', '인형을 만들지 못했어요', parsed.problems.map(function (p) { return PROBLEM_TEXT[p] || PROBLEM_TEXT['no-labels']; }).concat(['아래 OOC를 다시 보내서 형식대로 답을 받아 오세요.']), true);
      el.notice.scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'nearest' });
      return;
    }
    var id = Date.now().toString(36);
    show(text, { fresh: true, id: id });
    if (parsed.missing.length) {
      notice('ok', '인형이 완성됐어요. 빠진 부분은 기본 모양으로 채웠어요', ['기록 없음: ' + parsed.missing.join(', ')], parsed.found < 4);
    } else {
      notice('ok', '인형이 완성됐어요', ['모든 항목을 읽었어요. 인형 상자에도 넣어 뒀어요.'], false);
    }
    var list = loadArchive();
    list.unshift({ id: id, t: Date.now(), reply: text.slice(0, 8000), name: current.spec.name, color: current.spec.fur.color, theme: state.theme });
    saveArchive(list);
    renderArchive();
    el.stage.scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'start' });
  }

  /* ---------- 진열장 ---------- */
  function renderArchive() {
    var list = loadArchive();
    while (el.archiveList.firstChild) el.archiveList.removeChild(el.archiveList.firstChild);
    el.archiveEmpty.hidden = list.length > 0;
    el.archiveClear.hidden = !list.length;
    el.archiveCount.textContent = list.length ? list.length + '개' : '';
    list.forEach(function (it) {
      var li = document.createElement('li');
      if (current && current.id === it.id) li.className = 'cur';
      var open = document.createElement('button');
      open.type = 'button'; open.className = 'open';
      var dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = /^#[0-9a-f]{3,6}$/i.test(it.color || '') ? it.color : '#ccc';
      var box = document.createElement('span');
      var nm = document.createElement('span'); nm.textContent = (it.name || '이름 없는 아이') + '의 인형';
      var dt = document.createElement('small'); dt.textContent = new Date(it.t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      box.appendChild(nm); box.appendChild(dt);
      open.appendChild(dot); open.appendChild(box);
      open.addEventListener('click', function () {
        el.reply.value = it.reply;
        if (it.theme) setTheme(themeKey(it.theme));
        show(it.reply, { id: it.id });
        save(); renderArchive();
        el.notice.hidden = true;
        el.stage.scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'start' });
      });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'del'; del.textContent = '✕';
      del.setAttribute('aria-label', (it.name || '이름 없는 아이') + ' 인형 지우기');
      del.addEventListener('click', function () {
        saveArchive(loadArchive().filter(function (x) { return x.id !== it.id; }));
        renderArchive();
        toast('진열장에서 뺐어요');
      });
      li.appendChild(open); li.appendChild(del);
      el.archiveList.appendChild(li);
    });
  }

  /* =====================================================================
   * PNG 저장: 진열대 + 제작 명세서를 캔버스 한 장에 그린다
   * ===================================================================== */
  var MONO = '"D2Coding", "Nanum Gothic Coding", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  var SANS = '"Gowun Dodum", -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  function mfont(px, bold) { return (bold ? '800 ' : '400 ') + px + 'px ' + MONO; }
  function wrap(ctx, text, maxW) {
    var lines = [], line = '';
    String(text).split(/(\s+)/).forEach(function (w) {
      if (ctx.measureText(line + w).width <= maxW) { line += w; return; }
      if (line.trim()) { lines.push(line.trim()); line = ''; }
      w = w.replace(/^\s+/, '');
      while (ctx.measureText(w).width > maxW && w.length > 1) {
        var k = 1;
        while (k < w.length && ctx.measureText(w.slice(0, k + 1)).width <= maxW) k++;
        lines.push(w.slice(0, k)); w = w.slice(k);
      }
      line = w;
    });
    if (line.trim()) lines.push(line.trim());
    return lines.length ? lines : [''];
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function renderPng() {
    var W = 440, SH = 550, SC = 2, M = 16;
    var spec = current.spec, T = THEMES[state.theme];
    // 1) 진열대
    var bg = document.createElement('canvas');
    bg.width = W * SC; bg.height = SH * SC;
    var oldW = el.fig.width, oldH = el.fig.height;
    el.fig.width = W * SC; el.fig.height = SH * SC;
    drawBackground(bg, state.theme, W, SH, SC);
    var o = themeParams(); o.yaw = yawShown; o.bob = 0;
    view.render(o);
    var bctx = bg.getContext('2d');
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.drawImage(el.fig, 0, 0);
    el.fig.width = oldW; el.fig.height = oldH;
    renderFrame(performance.now());

    // 2) 명세서 높이 계산 후 전체 캔버스
    var c = document.createElement('canvas'), ctx = c.getContext('2d');
    var PW = W - M * 2, PAD = 20, IN = PW - PAD * 2, kW = 46;
    var rows = slipRows(spec, current.parsed.values);
    function slipLayout(draw, y0) {
      var y = y0 + 30, x0 = M + PAD, x1 = M + PW - PAD, cx = W / 2;
      function text(t, x, yy, f, col, al) { if (!draw) return; ctx.font = f; ctx.fillStyle = col || '#3d3633'; ctx.textAlign = al || 'left'; ctx.fillText(t, x, yy); }
      function rule(dbl) {
        y += 9;
        if (draw) {
          ctx.strokeStyle = 'rgba(61,54,51,.5)'; ctx.lineWidth = dbl ? 1 : 1.4; ctx.setLineDash(dbl ? [] : [4, 3]);
          ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
          if (dbl) { ctx.beginPath(); ctx.moveTo(x0, y + 3); ctx.lineTo(x1, y + 3); ctx.stroke(); }
          ctx.setLineDash([]);
        }
        y += dbl ? 12 : 9;
      }
      text('✦  ✦  ✦', cx, y, mfont(12), '#d97a8c', 'center'); y += 26;
      ctx.font = mfont(18, true);
      wrap(ctx, (spec.name || '이름 없는 아이') + '의 인형', IN).forEach(function (l) { text(l, cx, y, mfont(18, true), null, 'center'); y += 24; });
      text('봉제인형 제작 명세서', cx, y, mfont(11), 'rgba(61,54,51,.6)', 'center'); y += 22;
      text(today(), x0, y, mfont(12)); text('No.' + String(current.seed % 10000).padStart(4, '0'), x1, y, mfont(12), null, 'right');
      rule(); y += 6;
      rows.forEach(function (r) {
        y += 14;
        text(r.k, x0, y, mfont(13, true));
        var vx = x0 + kW;
        [r.sw, r.sw2].forEach(function (c) { if (!c) return; if (draw) { ctx.fillStyle = c; ctx.fillRect(vx, y - 11, 12, 12); ctx.strokeStyle = 'rgba(61,54,51,.35)'; ctx.lineWidth = 1; ctx.strokeRect(vx + 0.5, y - 10.5, 11, 11); } vx += 16; });
        var val = r.v ? r.v + (r.keepNote ? ' (' + r.keepNote + ')' : '') : ('기록 없음' + (r.note ? ' → ' + r.note : r.sw ? ' → 기본색' : ''));
        ctx.font = mfont(13);
        var ls = wrap(ctx, val, x1 - vx);
        ls.forEach(function (l, i) { text(l, vx, y + i * 19, mfont(13), r.v ? '#3d3633' : 'rgba(61,54,51,.45)'); });
        y += (ls.length - 1) * 19 + 6;
      });
      rule(); y += 16;
      text('합계', x0, y, mfont(16, true)); text('솜 ' + current.stuffing + 'g', x1, y, mfont(16, true), null, 'right');
      y += 4; rule(true); y += 4;
      text('M E M O', x0, y, mfont(12), 'rgba(61,54,51,.6)'); y += 21;
      ctx.font = mfont(13.5);
      wrap(ctx, spec.line ? '“' + spec.line.replace(/\n/g, ' ') + '”' : '기록 없음', IN).forEach(function (l) { text(l, x0, y, mfont(13.5), spec.line ? '#3d3633' : 'rgba(61,54,51,.45)'); y += 20; });
      y += 10;
      if (draw) { ctx.fillStyle = '#3d3633'; var bw = IN / 200; barList(current.seed).forEach(function (b) { ctx.fillRect(x0 + b[0] * bw, y, b[1] * bw, 46); }); }
      y += 46 + 18;
      text(codeDigits(current.seed).split('').join(' '), cx, y, mfont(12), null, 'center'); y += 24;
      text('꼭 안아 주면 솜이 더 말랑해져요', cx, y, mfont(12), 'rgba(61,54,51,.6)', 'center');
      return y + 20;
    }
    var slipTop = SH + 18;
    var slipBottom = slipLayout(false, slipTop);
    var H = slipBottom + 14 + M;
    c.width = W * SC; c.height = H * SC;
    ctx.scale(SC, SC);
    ctx.fillStyle = T.page; ctx.fillRect(0, 0, W, H);
    // 진열대 이미지 (둥근 모서리)
    ctx.save(); roundRect(ctx, 0, 0, W, SH, 0); ctx.clip(); ctx.drawImage(bg, 0, 0, W, SH); ctx.restore();
    // 말풍선
    if (spec.line) {
      var bfs = 15, bl;
      for (;;) {
        ctx.font = '400 ' + bfs + 'px ' + SANS;
        bl = wrap(ctx, spec.line.replace(/\n/g, ' '), W * 0.78);
        if (bl.length <= 3 || bfs <= 12) break;
        bfs -= 1;
      }
      var lh = Math.round(bfs * 1.45), bw2 = Math.max.apply(null, bl.map(function (l) { return ctx.measureText(l).width; })) + 32, bh = bl.length * lh + 20;
      var bx = (W - bw2) / 2, by = SH * 0.04;
      ctx.fillStyle = '#ffffff'; roundRect(ctx, bx, by, bw2, bh, 18); ctx.fill();
      ctx.beginPath(); ctx.moveTo(W / 2 - 8, by + bh - 1); ctx.lineTo(W / 2 + 8, by + bh - 1); ctx.lineTo(W / 2, by + bh + 9); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3b2f2f'; ctx.textAlign = 'center';
      bl.forEach(function (l, i) { ctx.fillText(l, W / 2, by + 10 + lh * 0.78 + i * lh); });
    }
    if (spec.name) {
      ctx.font = '700 13px ' + SANS;
      var nw = ctx.measureText(spec.name).width + 30;
      ctx.fillStyle = 'rgba(59,47,47,.82)'; roundRect(ctx, (W - nw) / 2, SH * 0.974 - 22, nw, 24, 12); ctx.fill();
      ctx.fillStyle = '#fff6ef'; ctx.textAlign = 'center'; ctx.fillText(spec.name, W / 2, SH * 0.974 - 5);
    }
    // 종이 + 지그재그 아래쪽
    ctx.save();
    ctx.shadowColor = 'rgba(110,60,40,.25)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#fffdf6';
    ctx.beginPath(); ctx.moveTo(M, slipTop); ctx.lineTo(M + PW, slipTop); ctx.lineTo(M + PW, slipBottom);
    var tooth = 14, n = Math.ceil(PW / tooth), tw = PW / n;
    for (var i = n; i > 0; i--) { ctx.lineTo(M + (i - 0.5) * tw, slipBottom + 11); ctx.lineTo(M + (i - 1) * tw, slipBottom); }
    ctx.closePath(); ctx.fill();
    ctx.restore();
    slipLayout(true, slipTop);
    return c;
  }

  var pngBlobUrl = null, pngBlob = null, pngName = '', platformDownloads = null;
  function fileName() {
    var t = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return 'animal-plush-' + t.getFullYear() + p(t.getMonth() + 1) + p(t.getDate()) + '-' + p(t.getHours()) + p(t.getMinutes()) + '.png';
  }
  function savePng() {
    if (!current) return;
    var canvas;
    try { canvas = renderPng(); } catch (e) { toast('이미지를 만들지 못했어요'); return; }
    var url = canvas.toDataURL('image/png');
    el.pngImg.src = url; el.pngLink.href = url;
    pngName = fileName(); pngBlob = null;
    el.pngLink.setAttribute('download', pngName);
    if (canvas.toBlob && window.URL && URL.createObjectURL) {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        if (pngBlobUrl) URL.revokeObjectURL(pngBlobUrl);
        pngBlob = blob; pngBlobUrl = URL.createObjectURL(blob); el.pngLink.href = pngBlobUrl;
      }, 'image/png');
    }
    el.pngModal.hidden = false;
    el.pngClose.focus();
  }
  function dataUrlToBytes(url) {
    var bin = atob(url.split(',')[1]), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function getDownloads() {
    if (platformDownloads) return Promise.resolve(platformDownloads);
    if (!(window.claude && typeof window.claude.use === 'function')) return Promise.resolve(null);
    try { return window.claude.use('downloads').then(function (ns) { platformDownloads = ns || null; return platformDownloads; }, function () { return null; }); }
    catch (e) { return Promise.resolve(null); }
  }
  el.pngLink.addEventListener('click', function (e) {
    if (!(window.claude && typeof window.claude.use === 'function')) return; // 일반 브라우저: <a download>
    e.preventDefault();
    getDownloads().then(function (dl) {
      if (!dl) { toast('여기서는 파일 저장이 안 돼요. 이미지를 길게 눌러 저장해 주세요'); return; }
      return dl.save({ filename: pngName, data: pngBlob || dataUrlToBytes(el.pngImg.src) }).then(function () { toast('저장했어요'); }, function (err) {
        var c = err && err.code;
        if (c === 'declined') return;
        if (c === 'rate_limited') { toast('잠시 후 다시 눌러 주세요'); return; }
        toast('저장하지 못했어요. 이미지를 길게 눌러 저장해 주세요');
      });
    });
  });
  setTimeout(getDownloads, 0);
  function closePng() { el.pngModal.hidden = true; el.pngImg.removeAttribute('src'); el.saveBtn.focus(); }
  el.pngClose.addEventListener('click', closePng);
  el.pngModal.addEventListener('click', function (e) { if (e.target === el.pngModal) closePng(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !el.pngModal.hidden) closePng(); });

  /* ---------- 이벤트 ---------- */
  el.copyOoc.addEventListener('click', function () { copyFrom(el.oocText); });
  el.copyRetry.addEventListener('click', function () { copyFrom(el.retryText); });
  el.buildBtn.addEventListener('click', build);
  el.saveBtn.addEventListener('click', savePng);
  el.reply.addEventListener('input', save);
  el.clearBtn.addEventListener('click', function () {
    el.reply.value = ''; save(); el.notice.hidden = true; el.reply.focus(); toast('붙여넣은 답을 지웠어요');
  });
  el.againBtn.addEventListener('click', function () {
    el.reply.value = ''; save(); el.notice.hidden = true;
    show(SAMPLE, { sample: true });
    renderArchive();
    document.getElementById('s1').scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'start' });
  });
  // 한 번 더 눌러야 지운다 (확인 창이 막힌 곳에서도 동작)
  function twoTap(btn, armedLabel, action) {
    var label = btn.textContent, t = null;
    btn.addEventListener('click', function () {
      if (!t) {
        btn.textContent = armedLabel; btn.classList.add('armed');
        t = setTimeout(function () { t = null; btn.textContent = label; btn.classList.remove('armed'); }, 3000);
        return;
      }
      clearTimeout(t); t = null; btn.textContent = label; btn.classList.remove('armed');
      action();
    });
  }
  twoTap(el.archiveClear, '한 번 더 누르면 비워요', function () {
    try { localStorage.removeItem(ARCHIVE_KEY); } catch (e) { /* 무시 */ }
    renderArchive(); toast('보관함을 비웠어요');
  });
  twoTap(el.wipeAll, '한 번 더 누르면 모두 지워요', function () {
    try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(ARCHIVE_KEY); localStorage.removeItem(BG_KEY); } catch (e) { /* 무시 */ }
    clearPhoto(true);
    state.char = state.user = ''; el.reply.value = '';
    renderOoc(); renderArchive(); el.notice.hidden = true;
    show(SAMPLE, { sample: true });
    toast('저장된 내용을 모두 지웠어요');
  });
  window.addEventListener('resize', function () { clearTimeout(resize.t); resize.t = setTimeout(resize, 120); });

  /* ---------- 시작 ---------- */
  load();
  loadPhoto();
  state.char = state.user = ''; el.reply.value = state.reply;
  renderOoc();
  renderMotionBtn();
  el.stage.setAttribute('data-theme', state.theme);
  el.themeBtns.forEach(function (b) { var on = b.getAttribute('data-theme') === state.theme; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
  var restored = state.reply && P.parse(state.reply).found;
  var arch = loadArchive();
  if (restored) show(state.reply, { id: arch.length && arch[0].reply === state.reply ? arch[0].id : null });
  else show(SAMPLE, { sample: true });
  renderArchive();
  resize();
  window.OOC_LOWPOLY_DEBUG = { view: view, get current() { return current; } };
})();
