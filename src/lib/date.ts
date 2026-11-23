// 로컬(설치 지역, 예: KST) 기준 오늘 날짜 'YYYY-MM-DD'.
// new Date().toISOString()은 UTC 기준이라 한국시간 오전 9시 이전엔 하루 전 날짜가 되어,
// 재계산 기준일이 '어제'로 잡히고 일정이 과거 요일에 배정되는 문제가 있었다. 로컬 날짜를 직접 만든다.
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 로컬 기준 현재 시각 'YYYY-MM-DD HH:MM:SS'. SQL의 datetime('now','localtime')은 DB 서버 시간대를 따르므로
// (클라우드 DB(Turso)는 UTC) 사람에게 보이는 시각은 앱 서버(TZ=Asia/Seoul)에서 만들어 넣는다.
export function nowLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${todayLocal()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
