/* 동물 피규어 공방 — 답장 파서 + 해석기
 * 1) parse(): 캐릭터 채팅 AI의 답을 관대하게 읽어 "라벨: 값" 데이터로 바꾼다.
 * 2) interpret(): 값(한국어 문장)을 동물 피규어 설계도(동물 종류, 털색·무늬, 옷, 소품, 표정, 포즈)로 바꾼다.
 * DOM에 의존하지 않는다. 결과는 문자열/숫자 데이터일 뿐 HTML로 쓰이지 않는다.
 */
(function (root) {
  'use strict';

  /* =====================================================================
   * 1. 라벨 파서
   * ===================================================================== */
  var FIELDS = [
    { key: 'name', name: '이름', re: /^(이름|캐릭터|캐릭터\s*이름|이름표|name)$/i },
    { key: 'animal', name: '동물', re: /^(동물|동물\s*종류|닮은\s*동물|종|종족|모습|animal|species)$/i },
    { key: 'fur', name: '털', re: /^(털|털\s*색|털색|깃털|깃털\s*색|털\s*무늬|무늬|몸\s*색|fur)$/i },
    { key: 'eyes', name: '눈', re: /^(눈|눈동자|눈\s*색|눈동자\s*색|eyes?)$/i },
    { key: 'clothes', name: '옷', re: /^(옷|상의|의상|옷차림|복장|차림|차림새|입은\s*옷|clothes|outfit)$/i },
    { key: 'prop', name: '소품', re: /^(소품|아이템|소지품|들고\s*있는\s*것|액세서리|악세사리|악세서리|장신구|items?)$/i },
    { key: 'face', name: '표정', re: /^(표정|얼굴|face)$/i },
    { key: 'pose', name: '포즈', re: /^(포즈|자세|동작|pose)$/i },
    { key: 'line', name: '한마디', re: /^(한\s*마디|대사|말|한\s*줄|메시지|line)$/i, long: true }
  ];
  var MAIN = FIELDS.map(function (f) { return f.key; });

  // 형식 안내를 그대로 베낀 값은 버린다
  var GUIDES = {};
  ['색 | 무늬', '색', '색 | 종류', '색 | 종류 (안 입었으면 없음)', '닮은 동물 하나', '들고 있거나 걸친 것', '…', '...', '-', '—', '(색)', '종류', '무늬'].forEach(function (g) { GUIDES[g] = 1; });

  var OPEN = '\\[【［「『<〈《(（';
  var CLOSE = '\\]】］」』>〉》)）';
  var RE_COLON = new RegExp('^[' + OPEN + ']?\\s*([^:=' + CLOSE + ']{1,14}?)\\s*[' + CLOSE + ']?\\s*[:=]\\s*(.*)$');
  var RE_BRACKET = new RegExp('^[' + OPEN + ']\\s*([^' + CLOSE + ']{1,14}?)\\s*[' + CLOSE + ']\\s*(.*)$');
  var RE_DASH = /^([^:=|]{1,14}?)\s*[-–—]+\s+(.+)$/;
  var RE_BARE = /^([^:=|]{1,14}?)\s*[-–—:=]*$/;

  function normalizeChars(s) {
    return String(s)
      .replace(/　/g, ' ')
      .replace(/[：﹕꞉]/g, ':')
      .replace(/[｜¦│┃]/g, '|')
      .replace(/／/g, '/')
      .replace(/＝/g, '=')
      .replace(/＃/g, '#')
      .replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); })
      .replace(/[Ａ-Ｚａ-ｚ]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); })
      .replace(/，/g, ',')
      .replace(/[\u200B-\u200D\uFEFF]/g, '');
  }

  function stripDecor(line) {
    var prev;
    do {
      prev = line;
      line = line.replace(/^\s*(?:[>#*\-–—•·▶▷►◆◇■□★☆♡♥❤✦✧+=~]+|\d{1,2}[.)]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]+)\s*/u, '');
    } while (line !== prev);
    return line.replace(/\s+$/, '');
  }

  function fieldOf(label) {
    var n = String(label).replace(/\s+/g, ' ').replace(/[.)\]]+$/, '').trim();
    for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].re.test(n)) return { f: FIELDS[i], label: n };
    return null;
  }

  function matchLabel(line) {
    var m, r;
    // 마크다운 표: | 머리 | 갈색 |
    if (/^\|/.test(line)) {
      var cells = line.replace(/^\|\s*|\s*\|\s*$/g, '').split(/\s*\|\s*/);
      if (cells.length >= 2 && (r = fieldOf(cells[0]))) return { f: r.f, label: r.label, value: cells.slice(1).join(' | ') };
      return null;
    }
    if ((m = line.match(RE_COLON)) && (r = fieldOf(m[1]))) return { f: r.f, label: r.label, value: m[2] };
    if ((m = line.match(RE_BRACKET)) && (r = fieldOf(m[1]))) return { f: r.f, label: r.label, value: m[2].replace(/^[:=\-–—]\s*/, '') };
    if ((m = line.match(RE_DASH)) && (r = fieldOf(m[1]))) return { f: r.f, label: r.label, value: m[2] };
    if ((m = line.match(RE_BARE)) && (r = fieldOf(m[1]))) return { f: r.f, label: r.label, value: '' };
    return null;
  }

  function clean(v) {
    v = String(v || '').trim();
    v = v.replace(/^["“”'‘’「『]+|["“”'‘’」』]+$/g, '').trim();
    v = v.replace(/^\|+\s*|\s*\|+$/g, '').trim();
    var key = v.replace(/\s+/g, ' ');
    if (GUIDES[key]) return '';
    var inner = key.match(/^\((.+)\)$/);
    if (inner && GUIDES[inner[1]]) return '';
    if (/^(색|종류|무늬)(\s*\|\s*(색|종류|무늬))*$/.test(key)) return '';
    return v;
  }

  function parse(text) {
    var values = {};
    FIELDS.forEach(function (f) { values[f.key] = ''; });
    var result = { values: values, found: 0, missing: [], problems: [] };
    var src = normalizeChars(text || '');
    if (!src.trim()) { result.problems.push('empty'); return result; }

    var lines = src.replace(/\r\n?/g, '\n').split('\n');
    var pending = null, longKey = null;

    function put(f, raw) {
      var v = clean(raw);
      if (!v || values[f.key]) return;
      values[f.key] = v.slice(0, 300);
      if (f.long) longKey = f.key;
    }

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/\*\*|__|~~|`/g, '');
      if (!raw.trim()) { longKey = null; continue; }
      if (/^\s*\(?\s*OOC\b/i.test(raw)) continue;                         // 되돌아온 OOC 문구
      if (/^\s*\|?[\s:\-–—|]+\|?\s*$/.test(raw) && /-/.test(raw)) continue; // 표 구분선
      var noActions = stripDecor(raw.replace(/\*[^*\n]*\*/g, ' ').replace(/\s{2,}/g, ' ').trim());
      var noStars = stripDecor(raw.replace(/\*/g, '').trim());
      var lab = matchLabel(noActions) || matchLabel(noStars);
      if (lab) {
        pending = null; longKey = null;
        if (!clean(lab.value)) { pending = lab; continue; }
        put(lab.f, lab.value);
        continue;
      }
      var line = noActions;
      if (!line) continue;
      if (pending) { put(pending.f, line); pending = null; continue; }
      if (longKey) {
        var add = clean(line);
        if (add && values[longKey].length < 300) values[longKey] += '\n' + add;
      }
    }

    MAIN.forEach(function (k) {
      if (values[k]) result.found++;
      else result.missing.push(nameOf(k));
    });
    if (!result.found) {
      if (/형식 외의 말은 하지 마/.test(src)) result.problems.push('pasted-ooc');
      else if (/["“”]/.test(src) || /\*[^*]+\*/.test(src)) result.problems.push('roleplay');
      else result.problems.push('no-labels');
    }
    return result;
  }

  function nameOf(key) {
    for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].key === key) return FIELDS[i].name;
    return key;
  }

  /* =====================================================================
   * 2. 색 읽기
   * ===================================================================== */
  var COLORS = [
    ['흑갈색|흑갈', '#3e2b22'],
    ['칠흑|흑발|흑안|검정|검은|까만|까맣|까망|블랙|흑색|먹색|새까만', '#2a2530'],
    ['차콜|숯색', '#403f48'],
    ['백금발|백금|플래티넘', '#ece0be'],
    ['은발|은안|은색|은빛|실버|은회색', '#cfd4de'],
    ['백발|하얀|하얗|흰|화이트|순백|백색|새하얀|흰색', '#f7f4ee'],
    ['회색|잿빛|그레이|회갈색|쥐색|회색빛', '#8e8d97'],
    ['애쉬', '#a59d97'],
    ['갈발|갈색|브라운|밤색|고동|초콜릿|초코|모카|다갈색|커피색|흙색|갈안|갈빛', '#704a35'],
    ['카라멜|캐러멜|황갈색|밀크티|라떼색', '#b37b4d'],
    ['금발|금안|금색|황금|골드|금빛', '#e7bd58'],
    ['노란|노랑|노랗|옐로|개나리|레몬|병아리', '#f4d24f'],
    ['호박색|앰버|꿀색|꿀빛', '#dc9b30'],
    ['주황|오렌지|귤색|당근색', '#f08b3e'],
    ['코랄|산호', '#f3826e'],
    ['살구|피치|복숭아', '#f7b596'],
    ['적발|적안|빨강|빨간|빨갛|붉은|레드|다홍|진홍|새빨간|홍색|선홍|핏빛', '#d73e45'],
    ['와인|버건디|자주|검붉은|팥색|마룬|자줏', '#7d2639'],
    ['분홍|핑크|벚꽃|장밋빛|로즈|분홍빛', '#f2a2b8'],
    ['연분홍|연핑크|베이비\\s*핑크', '#f9d0dc'],
    ['보라|퍼플|바이올렛|자색|자안|보랏빛|자수정', '#8a5bc5'],
    ['연보라|라벤더|라일락', '#bca7e7'],
    ['남색|네이비|곤색|감색|검푸른|군청', '#28355f'],
    ['벽안|청안|파랑|파란|파랗|푸른|블루|청색|코발트|사파이어|파랑색', '#3d70d3'],
    ['하늘|스카이|소라색|물색', '#8fc9ef'],
    ['청록|에메랄드|터키|틸|비취|옥색|청록빛', '#26a39b'],
    ['민트', '#a0dfca'],
    ['녹안|초록|녹색|그린|풀색|숲색|녹발|초록빛', '#40995a'],
    ['연두|라임', '#a9d66b'],
    ['카키|올리브|국방색|군복색', '#7a7b47'],
    ['베이지|모래색|샌드', '#e2cdab'],
    ['아이보리|크림|미색|오트밀|우윳빛', '#f5ecd6'],
    ['연청', '#8eabd2'],
    ['흑청', '#2f3b54'],
    ['데님|청바지|청자켓|청재킷|청치마', '#4c6d9e']
  ].map(function (c) { return { re: new RegExp(c[0], 'g'), hex: c[1] }; });

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function hexToRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.split('').map(function (x) { return x + x; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  function rgbToHex(c) {
    return '#' + c.map(function (x) { var v = Math.round(clamp01(x) * 255).toString(16); return v.length < 2 ? '0' + v : v; }).join('');
  }
  function tone(hex, k) { // k>0 밝게, k<0 어둡게
    var c = hexToRgb(hex);
    return rgbToHex(c.map(function (x) { return k >= 0 ? x + (1 - x) * k : x * (1 + k); }));
  }
  function mixHex(a, b, t) {
    var x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; }));
  }

  // 글 속의 모든 색 단어를 찾는다: [{i, end, hex}]
  function findColors(text) {
    text = String(text || '');
    var hits = [];
    var hm, hre = /#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z])/gi;
    while ((hm = hre.exec(text))) hits.push({ i: hm.index, end: hm.index + hm[0].length, hex: '#' + hm[1].toLowerCase(), exact: true });
    COLORS.forEach(function (c) {
      c.re.lastIndex = 0;
      var m;
      while ((m = c.re.exec(text))) hits.push({ i: m.index, end: m.index + m[0].length, hex: c.hex });
    });
    hits.sort(function (a, b) { return a.i - b.i || (b.end - b.i) - (a.end - a.i); });
    var out = [], lastEnd = -1;
    hits.forEach(function (h) { if (h.i >= lastEnd) { out.push(h); lastEnd = h.end; } });
    out.forEach(function (h) {
      if (h.exact) return;
      var before = text.slice(Math.max(0, h.i - 5), h.i);
      if (/(짙은|진한|어두운|딥|다크|짙|진)\s*$/.test(before)) h.hex = tone(h.hex, -0.32);
      else if (/(연한|옅은|밝은|파스텔|라이트|연|옅)\s*$/.test(before)) h.hex = tone(h.hex, 0.38);
      else if (/(빛바랜|탁한|물빠진|스모키)\s*$/.test(before)) h.hex = mixHex(h.hex, '#9a948f', 0.35);
    });
    return out;
  }
  function firstColor(text, fallback) {
    var c = findColors(text);
    return c.length ? c[0].hex : fallback;
  }
  // 어떤 단어(예: "가디건")에 가장 가까운 색: 앞쪽 우선, 없으면 뒤쪽
  function colorNear(text, idx, fallback) {
    var cs = findColors(text), best = null, bd = 1e9;
    cs.forEach(function (c) {
      var d = c.end <= idx ? idx - c.end : (c.i - idx) + 20; // 뒤에 오는 색은 덜 선호
      if (d < bd) { bd = d; best = c; }
    });
    return best ? best.hex : fallback;
  }
  // idx가 들어 있는 덩어리("흰 셔츠에 남색 가디건" → "흰 셔츠" / "남색 가디건") 안의 색
  function colorInChunk(text, idx) {
    var re = /\s*(?:,|\/|위에|안에|속에|에\s|와\s|과\s|랑\s|하고\s|그리고)\s*/g, start = 0, m, end = text.length;
    while ((m = re.exec(text))) {
      if (m.index + m[0].length <= idx) start = m.index + m[0].length;
      else if (m.index >= idx) { end = m.index; break; }
    }
    var cs = findColors(text.slice(start, end));
    return cs.length ? cs[cs.length - 1].hex : null;
  }
  function chunkColor(chunks, re, fallback) {
    for (var i = 0; i < chunks.length; i++) {
      var m = chunks[i].match(re);
      if (m) return colorNear(chunks[i], m.index, null) || fallback;
    }
    return fallback;
  }

  /* =====================================================================
   * 3. 해석: 값 → 동물 피규어 설계도
   * ===================================================================== */
  // 동물마다: 귀, 주둥이, 꼬리, 기본 무늬, 기본 색(털·포인트·무늬)
  var SPECIES = {
    cat: { ko: '고양이', ears: 'point', snout: 'cat', tail: 'thin', whisk: true, fur: '#f3c98f', point: '#fff6ea', patt: '#a8683c' },
    tiger: { ko: '호랑이', ears: 'round', snout: 'cat', tail: 'thin', whisk: true, fur: '#f1953b', point: '#fff6ea', patt: '#2b2226', stripes: true },
    lion: { ko: '사자', ears: 'round', snout: 'bear', tail: 'tuft', whisk: true, fur: '#e7b75f', point: '#fbe9c6', patt: '#b0682a', mane: true },
    dog: { ko: '강아지', ears: 'flop', snout: 'dog', tail: 'wag', fur: '#dba468', point: '#fff4e2', patt: '#8b5a35' },
    shiba: { ko: '강아지', ears: 'point', snout: 'dog', tail: 'curl', fur: '#e39a52', point: '#fff4e2', patt: '#8b5a35' },
    fox: { ko: '여우', ears: 'bigpoint', snout: 'fox', tail: 'bushy', whisk: true, fur: '#ea843b', point: '#fff6ea', patt: '#3a2a26', tips: true },
    wolf: { ko: '늑대', ears: 'point', snout: 'fox', tail: 'bushy', fur: '#8f95a2', point: '#ebe9e5', patt: '#4a4d57' },
    rabbit: { ko: '토끼', ears: 'long', snout: 'cat', tail: 'pom', whisk: true, fur: '#f6f1ea', point: '#fff', patt: '#c9a284', inner: '#f6b4c2' },
    bear: { ko: '곰', ears: 'round', snout: 'bear', tail: 'pom', fur: '#8b5c3d', point: '#dcb68c', patt: '#4c3122' },
    panda: { ko: '판다', ears: 'round', snout: 'bear', tail: 'pom', fur: '#f6f4ef', point: '#f6f4ef', patt: '#2b2830', panda: true },
    raccoon: { ko: '너구리', ears: 'point', snout: 'fox', tail: 'ring', whisk: true, fur: '#9c9692', point: '#ece8e3', patt: '#3a3537', mask: true },
    hamster: { ko: '햄스터', ears: 'small', snout: 'cat', tail: 'none', whisk: true, fur: '#e9b57c', point: '#fff6ea', patt: '#a8683c', cheeks: true },
    squirrel: { ko: '다람쥐', ears: 'point', snout: 'cat', tail: 'squirrel', whisk: true, fur: '#bb6f3b', point: '#f8e8d2', patt: '#6a3b1e' },
    mouse: { ko: '쥐', ears: 'mouse', snout: 'mouse', tail: 'long', whisk: true, fur: '#b8b3b0', point: '#f1ece8', patt: '#6c6764', inner: '#f3b7c3' },
    deer: { ko: '사슴', ears: 'side', snout: 'dog', tail: 'pom', fur: '#bb7b4b', point: '#f6e7d3', patt: '#f8f1e4', antler: true, spots: true },
    sheep: { ko: '양', ears: 'side', snout: 'bear', tail: 'pom', fur: '#f8f3ea', point: '#f1d8c3', patt: '#d8cfc2', wool: true },
    pig: { ko: '돼지', ears: 'point', snout: 'pig', tail: 'curl', fur: '#f6bdc5', point: '#f9d3d8', patt: '#e48d9b' },
    otter: { ko: '수달', ears: 'small', snout: 'bear', tail: 'thick', whisk: true, fur: '#8c6548', point: '#dcbc9c', patt: '#5a3e2b' },
    chick: { ko: '병아리', ears: 'none', snout: 'beak', tail: 'none', fur: '#f8d64e', point: '#fff1b0', patt: '#e0a92c', tuft: true },
    duck: { ko: '오리', ears: 'none', snout: 'bill', tail: 'none', fur: '#f8f5ee', point: '#ffffff', patt: '#e8dfcf' },
    penguin: { ko: '펭귄', ears: 'none', snout: 'beak', tail: 'none', fur: '#2f3442', point: '#fbfaf6', patt: '#2f3442', penguin: true },
    hedgehog: { ko: '고슴도치', fur: '#efdcc2', point: '#fff4e4', patt: '#8a6a55' },
    bird: { ko: '새', fur: '#a6d4f0', point: '#fbf6ea', patt: '#5c8fb8' },
    monkey: { ko: '원숭이', fur: '#a5856c', point: '#f3dcc6', patt: '#6e5240' },
    elephant: { ko: '코끼리', fur: '#aecbe3', point: '#dce9f4', patt: '#7f9bb5', inner: '#f2c2cf' },
    cow: { ko: '소', fur: '#fbf8f2', point: '#f6c6cf', patt: '#3a3436', spots: true },
    koala: { ko: '코알라', fur: '#b0b1b7', point: '#f0f0f2', patt: '#4a4a52' },
    frog: { ko: '개구리', ears: 'none', snout: 'none', tail: 'none', fur: '#7cc36a', point: '#e9f5c9', patt: '#4c8f43', frog: true }
  };
  var SPECIES_RE = [
    ['panda', /판다|팬더/],
    ['hedgehog', /고슴도치|hedgehog/i],
    ['koala', /코알라|koala/i],
    ['elephant', /코끼리|elephant/i],
    ['monkey', /원숭이|몽키|침팬지|고릴라|monkey/i],
    ['cow', /젖소|송아지|황소|얼룩소|(^|\s)소(?![가-힣])|cow/i],
    ['raccoon', /너구리|라쿤|레서/],
    ['frog', /개구리|두꺼비|frog/i],
    ['tiger', /호랑이|범|tiger|표범|치타/i],
    ['lion', /사자|lion/i],
    ['cat', /고양이|냥|캣|cat|삵|살쾡이/i],
    ['fox', /여우|fox/i],
    ['wolf', /늑대|wolf|허스키/i],
    ['shiba', /시바|진돗개|풍산개|코기|웰시/],
    ['dog', /강아지|댕|멍멍|개(?!구리)|리트리버|푸들|말티즈|비숑|포메|dog|puppy/i],
    ['rabbit', /토끼|rabbit|bunny/i],
    ['squirrel', /다람쥐|청설모|squirrel/i],
    ['hamster', /햄스터|햄찌|기니피그|hamster/i],
    ['mouse', /생쥐|쥐|mouse/i],
    ['otter', /수달|해달|otter/i],
    ['deer', /사슴|순록|고라니|노루|deer/i],
    ['sheep', /(^|[^고태])양(?!이)|알파카|sheep|alpaca/i],
    ['pig', /돼지|pig/i],
    ['penguin', /펭귄|penguin/i],
    ['duck', /오리|백조|거위|duck/i],
    ['chick', /병아리|chick/i],
    ['bird', /(^|\s)새(?![하까빨파노끼])|참새|부엉이|올빼미|앵무|문조|비둘기|까치|bird/i],
    ['bear', /곰|bear/i]
  ];

  function pick(list, text, dflt) {
    for (var i = 0; i < list.length; i++) if (list[i][1].test(text)) return list[i][0];
    return dflt;
  }

  var FACES = [
    ['wink', /윙크/],
    ['shy', /수줍|부끄|쑥스|홍조|발그레|빨개|두근|민망|붉어|볼이\s*붉/],
    ['laugh', /활짝|크게\s*웃|깔깔|환하게|신남|신난|들뜬|해맑|\^\^|함박/],
    ['surprised', /놀람|놀란|놀라|당황|화들짝|어리둥절|동그랗게/],
    ['sleepy', /졸|나른|피곤|하품|노곤|잠이/],
    ['sad', /슬|울먹|울컥|우는|눈물|시무룩|우울|서운|글썽|침울/],
    ['angry', /화난|화가|화남|짜증|분노|찡그|노려|째려|인상/],
    ['pout', /삐|뾰로통|토라|투정|심통|불만|퉁명|입을\s*내민/],
    ['smirk', /입꼬리|씩|능글|장난|여유|피식|비웃|자신만만|도도|느긋/],
    ['neutral', /무표정|덤덤|담담|무심|차분|시크|평온|침착|멍|무뚝뚝|조용/],
    ['smile', /웃|미소|행복|기쁨|설렘|설레|좋아|다정|상냥|싱글|방긋|생글|부드러/]
  ];
  var POSES = [
    ['heart', /하트/],
    ['vsign', /브이|v\s*자|\bv\b|피스|✌/i],
    ['wave', /흔들|인사|안녕|손짓|앞발을\s*들|손을\s*들|한\s*손을\s*든|하이파이브/],
    ['cheer', /만세|두\s*팔을|양팔을|두\s*앞발|점프|신나서|파이팅|화이팅/],
    ['cross', /팔짱|앞발을\s*모은|손을\s*모은|모으고/],
    ['back', /뒷짐|뒤로\s*(숨|감|깍지|모은)|등\s*뒤/],
    ['scratch', /긁|뒷머리|머리를\s*만지|귀를\s*만지/],
    ['think', /턱|고민|생각/],
    ['reach', /내밀|건네|내민|뻗|주는|건넨/],
    ['stand', /서\s*있|차렷|똑바로|기본|가만히|앉/]
  ];
  var HAND_PROPS = [
    ['umbrella', /우산|양산/],
    ['acorn', /도토리|밤톨|해바라기씨|씨앗/],
    ['bouquet', /꽃다발|부케|다발/],
    ['flower', /꽃|장미|튤립|해바라기|안개꽃|데이지|백합|코스모스|프리지아|클로버/],
    ['balloon', /풍선/],
    ['icecream', /아이스크림|소프트콘|젤라또|콘아이스/],
    ['candy', /사탕|롤리팝|막대\s*사탕/],
    ['fish', /생선|물고기|붕어빵|멸치/],
    ['carrot', /당근/],
    ['bone', /뼈다귀|개껌|뼈/],
    ['cup', /커피|컵|음료|라떼|텀블러|주스|우유|밀크티|버블티|코코아|핫초코|아메리카노|음료수|차\s*한\s*잔/],
    ['book', /책|노트|다이어리|일기장|교과서|소설|시집|공책|스케치북|악보/],
    ['phone', /폰|휴대폰|핸드폰|스마트폰|전화기/],
    ['letter', /편지|쪽지|러브레터|카드|엽서|봉투/],
    ['plush', /인형|곰돌이|테디/],
    ['gift', /선물|상자|박스|포장/],
    ['camera', /카메라|필름/],
    ['heart', /하트/]
  ];
  var WEAR_PROPS = [
    ['glasses', /안경|선글라스|고글/],
    ['scarf', /목도리|머플러|스카프|손수건/],
    ['headphones', /헤드폰|헤드셋/],
    ['backpack', /백팩|책가방|배낭|가방/],
    ['hat', /모자|캡|비니|베레|밀짚|버킷햇|털모자/],
    ['bow', /머리핀|헤어핀|실핀|머리끈|곱창|리본/],
    ['bell', /방울|목줄|목걸이|펜던트|초커|이름표/],
    ['bandaid', /반창고|밴드/]
  ];
  var CLOTHES = [
    ['none', /^(없음|없어|없다|안\s*입|맨몸|털뿐|아무것도|x|-|none)/i],
    ['dress', /원피스|드레스|치마|스커트/],
    ['overalls', /멜빵|오버롤|작업복/],
    ['hoodie', /후드|후디/],
    ['apron', /앞치마|에이프런/],
    ['uniform', /교복|세일러|블레이저/],
    ['jacket', /재킷|자켓|점퍼|잠바|코트|야상|패딩|가디건|카디건|바람막이|집업|블루종/],
    ['shirt', /셔츠|블라우스|남방/],
    ['sweater', /니트|스웨터|맨투맨|조끼|베스트|터틀넥/],
    ['tee', /티셔츠|반팔|나시|민소매|(^|\s)티(?![가-힣])/]
  ];

  function interpret(values, opts) {
    opts = opts || {};
    var v = values || {};
    var S = { given: {} };
    MAIN.forEach(function (k) { S.given[k] = !!v[k]; });

    S.name = (v.name || opts.charName || '').split('\n')[0].replace(/\s*[(（].*$/, '').trim().slice(0, 20);
    S.line = String(v.line || '').trim();

    /* 동물 */
    var a = String(v.animal || '');
    S.species = pick(SPECIES_RE, a, null) || pick(SPECIES_RE, String(v.fur || ''), null) || 'bear';
    S.speciesKnown = !!pick(SPECIES_RE, a, null);
    var SP = SPECIES[S.species];
    S.sp = SP;

    /* 털: 주색 | 포인트(배·주둥이) | 무늬 */
    var fur = String(v.fur || '');
    var fcs = findColors(fur);
    var animalColor = firstColor(a, null);  // "검은 고양이"처럼 동물 칸에만 색을 쓴 경우
    S.fur = { color: fcs.length ? fcs[0].hex : (animalColor || SP.fur), point: SP.point, patt: null, text: fur };
    var pm = fur.match(/배|가슴|주둥이|입가|턱|얼굴|코\s*주변/);
    // 무늬
    var P = { stripes: !!SP.stripes, spots: !!SP.spots, ears: false, tail: !!SP.tips, paws: !!SP.tips, mask: !!SP.mask, back: false, panda: !!SP.panda, belly: true };
    if (/줄무늬|줄\b|줄이/.test(fur)) P.stripes = true;
    if (/얼룩|점박이|반점|점무늬|삼색|땡땡|점이/.test(fur)) P.spots = true;
    if (/귀/.test(fur)) P.ears = true;
    if (/꼬리/.test(fur)) P.tail = true;
    if (/발|양말|장갑/.test(fur)) P.paws = true;
    if (/눈가|눈\s*주위|마스크|가면/.test(fur)) P.mask = true;
    if (/등/.test(fur) && !/줄|얼룩|점/.test(fur)) P.back = true;
    if (/팔다리|팔과\s*다리|다리/.test(fur)) P.limbs = true;
    if (/단색|무늬\s*없|무늬는\s*없/.test(fur)) { P.stripes = P.spots = P.ears = P.tail = P.paws = P.mask = P.back = false; P.belly = !/배까지|온몸/.test(fur) ? true : false; }
    // 부위별 색: "배와 꼬리 끝은 흰색, 발은 검정" → 꼬리 끝 흰색, 발 검정
    function partColor(re) {
      var m = fur.match(re);
      if (!m) return null;
      var segs = fur.split(/[,，|\n]|그리고/), pos = 0, seg = '', segStart = 0;
      for (var i = 0; i < segs.length; i++) { var e = pos + segs[i].length; if (m.index >= pos && m.index <= e) { seg = segs[i]; segStart = pos; break; } pos = e + 1; }
      var cs2 = findColors(seg), rel = m.index - segStart;
      var after = cs2.filter(function (c) { return c.i >= rel; })[0];
      return after ? after.hex : (cs2.length ? cs2[cs2.length - 1].hex : null);
    }
    var pc = partColor(/줄무늬|줄|얼룩|점박이|반점|점무늬|무늬|눈가|마스크/);
    if (pc === S.fur.color) pc = null;
    if (!pc) { var other = fcs.filter(function (c) { return c.hex !== S.fur.color && c.hex !== S.fur.point; })[0]; pc = other ? other.hex : null; }
    S.fur.patt = pc || (S.fur.color === SP.fur ? SP.patt : tone(S.fur.color, -0.38));
    if (S.fur.patt === S.fur.color) S.fur.patt = tone(S.fur.color, -0.38);
    S.parts = {
      ears: P.ears ? (partColor(/귀/) || S.fur.patt) : null,
      tail: P.tail ? (partColor(/꼬리/) || (SP.tips ? S.fur.point : S.fur.patt)) : null,
      paws: P.paws ? (partColor(/발|양말|장갑/) || S.fur.patt) : null,
      back: P.back ? (partColor(/등/) || S.fur.patt) : null,
      limbs: P.limbs ? (partColor(/팔다리|팔과\s*다리|다리/) || S.fur.patt) : null
    };
    if (pm) S.fur.point = partColor(/배|가슴|주둥이|입가|턱|얼굴|코\s*주변/) || S.fur.point;
    S.pattern = P;

    /* 눈 */
    S.eyes = { color: firstColor(v.eyes, '#2b2228') };

    /* 옷 */
    var c = String(v.clothes || '');
    var onlyWear = c && pick(CLOTHES, c.trim(), null) === null && WEAR_PROPS.some(function (w) { return w[1].test(c); });
    S.clothes = { type: c && !onlyWear ? pick(CLOTHES, c.trim(), 'tee') : 'none', color: '#f3eee4', neck: null, text: c };
    if (S.clothes.type !== 'none') {
      var tm = null;
      for (var i = 1; i < CLOTHES.length && !tm; i++) tm = c.match(CLOTHES[i][1]);
      S.clothes.color = (tm ? colorInChunk(c, tm.index) : null) || firstColor(c, S.clothes.type === 'uniform' ? '#2f3a5c' : '#f3eee4');
      if (S.clothes.type === 'uniform' || /넥타이/.test(c)) S.clothes.neck = 'tie';
      if (/리본|세일러/.test(c)) S.clothes.neck = 'ribbon';
      if (S.clothes.neck) {
        var nm = c.match(/넥타이|타이|리본/);
        S.clothes.neckColor = (nm && colorInChunk(c, nm.index)) || '#c9424f';
        if (S.clothes.neckColor === S.clothes.color) S.clothes.neckColor = '#c9424f';
      }
      if (/셔츠|블라우스|교복|남방/.test(c)) S.clothes.collar = true;
      S.clothes.sleeve = /반팔|반소매|민소매|나시|티셔츠|조끼|베스트|앞치마|멜빵/.test(c) && !/긴팔/.test(c) ? 'short' : 'long';
      if (S.clothes.type === 'overalls' || S.clothes.type === 'apron') S.clothes.sleeve = 'none';
    }

    /* 소품 (옷 칸의 리본·목도리 같은 것도 함께 본다) */
    var p = String(v.prop || '');
    S.props = { hand: [], wear: [], text: p };
    function scan(text, handOk) {
      if (!text || /^(없음|없어|없다|딱히|x|-|none)\b/i.test(text.trim())) return;
      text.split(/\s*(?:,|\/|·|그리고|및|\+|와\s|과\s|랑\s|하고\s|에\s)\s*/).filter(Boolean).forEach(function (chunk) {
        var kind = null, list = null, m = null;
        for (var i = 0; i < WEAR_PROPS.length && !kind; i++) if ((m = chunk.match(WEAR_PROPS[i][1]))) { kind = WEAR_PROPS[i][0]; list = S.props.wear; }
        if (kind === 'bow' && !handOk && !/머리|귀|핀/.test(chunk)) kind = null; // 옷 칸의 리본은 목 리본
        for (var j = 0; j < HAND_PROPS.length && !kind && handOk; j++) if ((m = chunk.match(HAND_PROPS[j][1]))) { kind = HAND_PROPS[j][0]; list = S.props.hand; }
        if (kind === 'backpack' && /꽃|인형|선물/.test(chunk)) kind = null;
        if (!kind) {
          if (!handOk || /없|딱히|아무것도/.test(chunk)) return;
          kind = 'gift'; list = S.props.hand; m = { index: 0 };
        }
        var item = { kind: kind, color: colorNear(chunk, m.index, null), text: chunk };
        if (kind === 'hat') item.sub = /밀짚|챙\s*넓|썬\s*햇|버킷/.test(chunk) ? 'straw' : /비니|털모자/.test(chunk) ? 'beanie' : /베레/.test(chunk) ? 'beret' : 'cap';
        if (kind === 'backpack') item.sub = /에코백|숄더|크로스|토트/.test(chunk) ? 'side' : 'back';
        if (kind === 'glasses') item.sub = /선글라스/.test(chunk) ? 'sun' : 'clear';
        if (kind === 'bell') item.sub = /방울/.test(chunk) ? 'bell' : /이름표/.test(chunk) ? 'tag' : 'pendant';
        if (list.length < 2 && !list.some(function (x) { return x.kind === kind; })) list.push(item);
      });
    }
    scan(p, true);
    scan(c, false);

    /* 표정 / 포즈 */
    S.face = pick(FACES, v.face || '', 'smile');
    S.pose = pick(POSES, v.pose || '', S.props.hand.length ? 'hold' : 'stand');
    return S;
  }

  var api = {
    parse: parse, interpret: interpret, findColors: findColors, tone: tone, mixHex: mixHex,
    hexToRgb: hexToRgb, rgbToHex: rgbToHex, FIELDS: FIELDS, MAIN: MAIN, nameOf: nameOf, SPECIES: SPECIES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FigureParser = api;
})(this);
