// 백업 파일(JSON) 또는 SQLite 파일 내용으로 대상 DB를 통째로 되돌린다. (대상의 현재 데이터는 지워짐)
// 사용법:
//   node scripts/db-restore.mjs <백업.json | 원본.db> [대상] --yes
//   대상 생략 시 환경변수 TURSO_DATABASE_URL / TURSO_AUTH_TOKEN (클라우드 DB).
//   대상에 SQLite 파일 경로를 주면 그 파일로 복원(복원 연습용).
// 예) 노트북 DB를 클라우드로 이전:  node scripts/db-restore.mjs production.db --yes
import { readFileSync } from 'node:fs';
import { connect, dump, restore, summarize } from './db-backup-lib.mjs';

const args = process.argv.slice(2).filter((a) => a !== '--yes');
const yes = process.argv.includes('--yes');
const [from, toArg] = args;
const to = toArg || process.env.TURSO_DATABASE_URL;
if (!from || !to) {
  console.error('사용법: node scripts/db-restore.mjs <백업.json | 원본.db> [대상 DB] --yes');
  process.exit(1);
}
const backup = from.toLowerCase().endsWith('.json')
  ? JSON.parse(readFileSync(from, 'utf8'))
  : await dump(connect(from));
console.log('복원할 내용:', JSON.stringify(summarize(backup)), '(백업 시각', backup.created_at + ')');
if (!yes) {
  console.error('대상 DB의 현재 데이터가 모두 이 내용으로 바뀝니다. 확인했으면 --yes 를 붙여 다시 실행하세요.');
  process.exit(1);
}
const target = connect(to, toArg ? undefined : process.env.TURSO_AUTH_TOKEN);
await restore(target, backup);
const after = summarize(await dump(target));
const before = summarize(backup);
const mismatch = Object.keys(before).filter((k) => before[k] !== after[k]);
console.log('복원 후:', JSON.stringify(after));
if (mismatch.length) { console.error('건수 불일치:', mismatch.join(', ')); process.exit(2); }
console.log('복원 완료 — 모든 테이블 건수 일치');
