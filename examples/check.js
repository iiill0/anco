// 사용법: node examples/check.js  — 예시 답 두 개가 파싱되는지 확인한다
const path = require('path'), fs = require('fs');
const P = require(path.join(__dirname, '..', 'parser.js'));
let ok = true;
for (const f of ['good.txt', 'messy.txt']) {
  const r = P.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));
  const s = P.interpret(r.values, {});
  console.log(`[${f}] 읽은 항목 ${r.found}/${P.MAIN.length}  빠짐: ${r.missing.join(', ') || '없음'}  문제: ${r.problems.join(', ') || '없음'}`);
  for (const k of P.MAIN) console.log(`  ${P.nameOf(k)}: ${JSON.stringify(r.values[k])}`);
  console.log(`  → 동물 ${s.sp.ko} | 털 ${s.fur.color} 배 ${s.fur.point} 부위 ${JSON.stringify(s.parts)} | 옷 ${s.clothes.type} ${s.clothes.type !== 'none' ? s.clothes.color : ''} | 소품 ${s.props.hand.concat(s.props.wear).map(x => x.kind).join(', ')} | 표정 ${s.face} | 포즈 ${s.pose}`);
  if (r.found < P.MAIN.length) ok = false;
}
process.exitCode = ok ? 0 : 1;
