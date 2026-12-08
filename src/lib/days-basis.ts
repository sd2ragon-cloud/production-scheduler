// 배정 대기 '일수' 환산 기준(라인별): 일수 = 총 배정시간 ÷ (조 수 × 하루 근무시간).
// settings 테이블에 key='days_basis:{라인}', value=JSON {crews, hours} 로 저장. 설비 관리 화면에서 변경.
// 기본값 10개조 × 10시간(= 하루 100시간) — 2026-07 최초 도입 때의 고정 기준과 같다.

export interface DaysBasis {
  crews: number; // 조(팀) 수
  hours: number; // 조당 하루 근무시간
}

export const DEFAULT_DAYS_BASIS: DaysBasis = { crews: 10, hours: 10 };

export function daysBasisKey(line: string): string {
  return `days_basis:${line || '매엽'}`;
}

// 저장값/입력값을 안전한 숫자로 정리. 이상한 값이면 기본값.
export function normalizeDaysBasis(v: unknown): DaysBasis {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const crews = Number(o.crews);
  const hours = Number(o.hours);
  return {
    crews: Number.isFinite(crews) && crews > 0 && crews <= 1000 ? Math.round(crews * 10) / 10 : DEFAULT_DAYS_BASIS.crews,
    hours: Number.isFinite(hours) && hours > 0 && hours <= 24 ? Math.round(hours * 10) / 10 : DEFAULT_DAYS_BASIS.hours,
  };
}

// 분 → 일수(소수점 1자리)
export function minutesToDays(min: number, basis: DaysBasis): number {
  const perDayMin = basis.crews * basis.hours * 60;
  return perDayMin > 0 ? Math.round((min / perDayMin) * 10) / 10 : 0;
}
