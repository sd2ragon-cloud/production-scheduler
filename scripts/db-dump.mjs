// DB 전체를 백업 파일(JSON)로 저장한다.
// 사용법:
//   node scripts/db-dump.mjs <저장할 파일.json> [원본]
//   원본 생략 시 환경변수 TURSO_DATABASE_URL / TURSO_AUTH_TOKEN (클라우드 DB) 사용.
//   원본에 SQLite 파일 경로를 주면 그 파일을 백업 (예: data/production.db)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { connect, dump, summarize } from './db-backup-lib.mjs';

const out = process.argv[2];
const src = process.argv[3] || process.env.TURSO_DATABASE_URL;
if (!out || !src) {
  console.error('사용법: node scripts/db-dump.mjs <저장할 파일.json> [원본 DB(파일 경로 또는 libsql://...)]');
  process.exit(1);
}
const db = connect(src, process.argv[3] ? undefined : process.env.TURSO_AUTH_TOKEN);
const backup = await dump(db);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(backup));
console.log('백업 완료:', out, JSON.stringify(summarize(backup)));
