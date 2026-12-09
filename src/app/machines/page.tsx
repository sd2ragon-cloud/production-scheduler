"use client";

import { useEffect, useState } from "react";
import { PROCESS_LINES, roleCanEditLine } from "@/lib/factory-config";
import { SHIFT_NAMES, parseDayShifts, parseDateShifts, isShiftMarker } from "@/lib/shifts";
import { todayLocal } from "@/lib/date";
import { useAuth } from "../components/AuthContext";
import { DEFAULT_DAYS_BASIS, normalizeDaysBasis, type DaysBasis } from "@/lib/days-basis";

interface Machine {
  id: number;
  name: string;
  is_active: number;
  work_start_hour: number;
  work_end_hour: number;
  off_days: string; // 휴무 요일 JSON 배열 (0=일~6=토)
  day_hours: string; // 요일별 근무시간 오버라이드 JSON (예: {"6":[8,18]})
  day_shifts: string; // 요일별 근무체제 JSON (예: {"1":["정상(주)","정상(야)"]})
  date_shifts: string; // 일자별 예외 근무체제 JSON (예: {"2026-07-10":["정상(주)"], "2026-08-15":[]})
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];
// 달력 셀에 짧게 표기할 근무체제 약칭
const SHIFT_ABBR: Record<string, string> = { "정상(주)": "주", "정상(야)": "야", "정시(주)": "정주", "정시(야)": "정야", "단부정시": "단부", "야업(20시)": "20시", "야업(21시)": "21시", "야업(22시)": "22시", "야업(23시)": "23시", "야업(24시)": "24시", "휴무": "휴무", "완료": "완료" };
const abbrShifts = (names: string[]): string => (names.length ? names.map((n) => SHIFT_ABBR[n] ?? n).join("+") : "휴무");
function parseOff(json: string | undefined): number[] {
  try { const a = JSON.parse(json || "[]"); return Array.isArray(a) ? a.map(Number).filter((n) => n >= 0 && n <= 6) : []; } catch { return []; }
}
function parseDayHoursUI(json: string | undefined): Record<number, [number, number]> {
  const out: Record<number, [number, number]> = {};
  try {
    const o = JSON.parse(json || "");
    if (o && typeof o === "object") {
      for (const k of Object.keys(o)) {
        const d = Number(k); const v = (o as Record<string, unknown>)[k];
        if (d >= 0 && d <= 6 && Array.isArray(v) && v.length === 2) out[d] = [Number(v[0]), Number(v[1])];
      }
    }
  } catch { /* 오버라이드 없음 */ }
  return out;
}
const pad2 = (n: number) => String(n).padStart(2, "0");
// 시각값(시 단위, 30분=0.5)을 "HH:MM"으로. 시작=종료(또는 종료<시작)면 24시간 가동. (구버전 시간 요약용)
const fmtHM = (v: number) => `${pad2(Math.floor(v))}:${pad2(Math.round((v - Math.floor(v)) * 60))}`;
const fmtHours = (s: number, e: number) => (e <= s ? "24시간" : `${fmtHM(s)}~${fmtHM(e)}`);
// 근무일들의 근무시간을 요약. 전부 같으면 "08~24시", 다르면 "월·화·수·목·금 08~24시 · 토 08~18시".
function hoursSummary(m: Machine): string {
  const off = new Set(parseOff(m.off_days));
  const dh = parseDayHoursUI(m.day_hours);
  const working = [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.has(d));
  if (working.length === 0) return "";
  const hoursOf = (d: number): [number, number] => dh[d] ?? [Number(m.work_start_hour), Number(m.work_end_hour)];
  const groups: { key: string; days: number[] }[] = [];
  for (const d of working) {
    const [s, e] = hoursOf(d); const key = fmtHours(s, e);
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, days: [] }; groups.push(g); }
    g.days.push(d);
  }
  if (groups.length === 1) return groups[0].key;
  return groups.map((g) => `${g.days.map((d) => DAY_LABELS[d]).join("·")} ${g.key}`).join(" · ");
}

// 근무체제 기반 요약(설정이 있으면). 같은 체제끼리 요일을 묶어 "월·화·수 정상(주) · 토 정시(주)"처럼.
// 요일 근무체제는 없고 달력(날짜별)만 쓰는 설비: 지정 안 한 날은 휴무로 계산된다(lib/calc.ts와 동일 규칙).
function calendarOnly(m: Machine): boolean {
  return Object.keys(parseDayShifts(m.day_shifts)).length === 0 && Object.keys(parseDateShifts(m.date_shifts)).length > 0;
}

function shiftSummary(m: Machine): string {
  const ds = parseDayShifts(m.day_shifts);
  if (calendarOnly(m)) return "달력 지정일만 근무";
  if (Object.keys(ds).length === 0) return hoursSummary(m); // 구버전 → 시간 요약
  const order = [1, 2, 3, 4, 5, 6, 0];
  const groups: { key: string; days: number[] }[] = [];
  for (const d of order) {
    if (!ds[d]?.length) continue;
    const key = ds[d].join("+");
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, days: [] }; groups.push(g); }
    g.days.push(d);
  }
  return groups.map((g) => `${g.days.map((d) => DAY_LABELS[d]).join("·")} ${g.key}`).join(" · ");
}
// 휴무 요일(근무체제 설정이 있으면 체제 없는 요일, 없으면 off_days)
function offDaysOfMachine(m: Machine): number[] {
  const ds = parseDayShifts(m.day_shifts);
  if (calendarOnly(m)) return []; // 요약에 '달력 지정일만 근무'로 표시
  if (Object.keys(ds).length === 0) return parseOff(m.off_days);
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => !(ds[d]?.length));
}

// 공정 라인 하나의 설비 목록 열. 추가/수정/삭제/드래그 순서변경을 모두 이 라인 안에서 처리한다.
// 배정 대기 '일수' 환산 기준(라인별): 일수 = 총 배정시간 ÷ (조 수 × 하루 근무시간).
// 대시보드의 스케줄 출력·엑셀 '배정 대기' 옆 일수에 쓰인다. 그 라인 관리자만 변경.
function DaysBasisBox({ processLine, isAdmin }: { processLine: string; isAdmin: boolean }) {
  const [saved, setSaved] = useState<DaysBasis>(DEFAULT_DAYS_BASIS);
  const [crews, setCrews] = useState(String(DEFAULT_DAYS_BASIS.crews));
  const [hours, setHours] = useState(String(DEFAULT_DAYS_BASIS.hours));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(`/api/days-basis?process_line=${encodeURIComponent(processLine)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        const b = normalizeDaysBasis(d);
        setSaved(b);
        setCrews(String(b.crews));
        setHours(String(b.hours));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [processLine]);

  const c = Number(crews);
  const h = Number(hours);
  const valid = c > 0 && c <= 1000 && h > 0 && h <= 24;
  const changed = valid && (c !== saved.crews || h !== saved.hours);
  const perDay = (b: DaysBasis) => Math.round(b.crews * b.hours * 10) / 10;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/days-basis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ process_line: processLine, crews: c, hours: h }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { alert(d.error || "저장 실패"); return; }
    const b = normalizeDaysBasis(d);
    setSaved(b);
    setCrews(String(b.crews));
    setHours(String(b.hours));
    setMsg("저장됨");
    setTimeout(() => setMsg(""), 1500);
  };

  return (
    <div className="mb-3 border bg-white px-3 py-2 text-sm">
      <div className="flex items-center justify-between mb-1">
        <span className="font-medium text-gray-700">배정 대기 일수 기준</span>
        <span className="text-xs text-gray-400">하루 {perDay(saved)}시간</span>
      </div>
      {isAdmin ? (
        <div className="flex items-center gap-1 flex-wrap">
          {/* 화살표 증감은 min을 기준점으로 step 단위에 맞춘다. min이 0.1이면 10→9.6처럼 어긋나므로 step과 같은 배수로 둔다. */}
          <input type="number" min={1} step={1} value={crews} onChange={(e) => setCrews(e.target.value)}
            className="w-16 border px-2 py-1 text-right" aria-label="조 수" />
          <span className="text-gray-600">개조 ×</span>
          <input type="number" min={0.5} max={24} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)}
            className="w-16 border px-2 py-1 text-right" aria-label="하루 근무시간" />
          <span className="text-gray-600">시간</span>
          <button onClick={save} disabled={busy || !changed}
            className="ml-auto px-3 py-1 bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap">
            저장
          </button>
          {msg && <span className="text-xs text-green-600">{msg}</span>}
        </div>
      ) : (
        <div className="text-gray-600">{saved.crews}개조 × {saved.hours}시간</div>
      )}
      <p className="mt-1 text-xs text-gray-400">일수 = 총 배정시간 ÷ (조 수 × 하루 근무시간). 스케줄 출력·엑셀의 배정 대기에 표시됩니다.</p>
    </div>
  );
}

function MachineColumn({ processLine, isAdmin }: { processLine: string; isAdmin: boolean }) {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  // 요일별(0=일~6=토) 근무체제. 편집 UI는 없애고 달력의 '기본 근무'(상속) 표시에만 사용.
  const [editShifts, setEditShifts] = useState<string[][]>([]);
  // 날짜별 근무체제 지정(요일 기본값과 다른 날만 저장). shifts 빈 배열 = 그 날 휴무.
  const [editDateEx, setEditDateEx] = useState<{ date: string; shifts: string[] }[]>([]);
  // 달력에서 보고 있는 연/월(0=1월) + 선택한 날짜('YYYY-MM-DD')
  const [calYM, setCalYM] = useState<{ y: number; m: number }>(() => { const t = new Date(); return { y: t.getFullYear(), m: t.getMonth() }; });
  const [selDate, setSelDate] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  // 삽입 슬롯: 0=맨 위, n=맨 아래 (행 i 앞 = i)
  const [overSlot, setOverSlot] = useState<number | null>(null);

  const fetchMachines = async () => {
    const res = await fetch(`/api/machines?process_line=${encodeURIComponent(processLine)}`);
    setMachines(await res.json());
  };

  useEffect(() => {
    fetchMachines();
  }, [processLine]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setLoading(true);
    await fetch("/api/machines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed, process_line: processLine }),
    });
    setName("");
    await fetchMachines();
    setLoading(false);
  };

  // 설비 저장값 → 요일별 근무체제 편집 상태(편집 시작·복사 공용).
  const shiftsFromMachine = (m: Machine): string[][] => {
    const ds = parseDayShifts(m.day_shifts);
    return DAY_LABELS.map((_, d) => (ds[d] ? [...ds[d]] : []));
  };

  // 설비 저장값 → 일자별 예외 편집 상태(지난 날짜 포함 — 수정 가능). 날짜 오름차순.
  const dateExFromMachine = (m: Machine): { date: string; shifts: string[] }[] => {
    const ds = parseDateShifts(m.date_shifts);
    return Object.keys(ds)
      .sort()
      .map((date) => ({ date, shifts: [...ds[date]] }));
  };

  const startEdit = (m: Machine) => {
    setEditingId(m.id);
    setEditName(m.name);
    setEditShifts(shiftsFromMachine(m));
    setEditDateEx(dateExFromMachine(m));
    const t = new Date();
    setCalYM({ y: t.getFullYear(), m: t.getMonth() });
    setSelDate(null);
  };

  // ── 날짜별 근무체제(달력) 헬퍼 ──
  // 그 날짜에 직접 지정한 값이 있으면 그것, 없으면 요일 기본값(editShifts)을 따른다.
  const overrideOf = (date: string) => editDateEx.find((x) => x.date === date);
  const effShiftsOf = (date: string, weekday: number): string[] => {
    const o = overrideOf(date);
    return o ? o.shifts : (editShifts[weekday] || []);
  };
  // 그 날짜의 근무체제를 직접 지정(요일 기본값과 달라짐).
  const setDateShiftsFor = (date: string, shifts: string[]) =>
    setEditDateEx((prev) => [...prev.filter((x) => x.date !== date), { date, shifts }].sort((a, b) => a.date.localeCompare(b.date)));
  // 선택한 날짜에서 근무체제 칩 토글(요일 기본값에서 출발해도 그 날짜 지정으로 전환).
  const toggleDateShift = (date: string, weekday: number, name: string) => {
    const cur = effShiftsOf(date, weekday);
    // 마커(휴무/완료)는 배타 선택(그 마커만). 실제 근무 선택 시엔 마커를 제거하고 추가.
    const next = cur.includes(name)
      ? cur.filter((s) => s !== name)
      : isShiftMarker(name)
        ? [name]
        : [...cur.filter((s) => !isShiftMarker(s)), name];
    setDateShiftsFor(date, next);
  };
  // 이 날짜 지정 지우기(직접 지정 삭제 → 기본 근무로 복귀).
  const resetDateToDefault = (date: string) => setEditDateEx((prev) => prev.filter((x) => x.date !== date));
  const changeMonth = (delta: number) => setCalYM(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  // 이번 달의 여러 날에 같은 근무체제를 한 번에 지정. scope: all=전체, weekday=평일, weekend=주말.
  // 지난 날짜는 건너뛴다(오늘부터만).
  const applyToMonth = (shifts: string[], scope: "all" | "weekday" | "weekend") => {
    const { y, m } = calYM;
    const dim = new Date(y, m + 1, 0).getDate();
    setEditDateEx((prev) => {
      const map = new Map(prev.map((x) => [x.date, x.shifts]));
      for (let d = 1; d <= dim; d++) {
        const ds = `${y}-${pad2(m + 1)}-${pad2(d)}`;
        const wd = new Date(y, m, d).getDay();
        const inScope = scope === "all" || (scope === "weekday" && wd >= 1 && wd <= 5) || (scope === "weekend" && (wd === 0 || wd === 6));
        if (inScope) map.set(ds, [...shifts]);
      }
      return [...map.entries()].map(([date, sh]) => ({ date, shifts: sh })).sort((a, b) => a.date.localeCompare(b.date));
    });
  };

  // 이 설비의 날짜별 근무(달력)를 같은 라인의 모든 설비에 그대로 복사한다.
  const applyToAllMachines = async () => {
    if (!window.confirm(`이 달력(날짜별 근무)을 ${processLine} 라인의 모든 설비(${machines.length}대)에 똑같이 적용할까요?\n각 설비의 기존 날짜별 설정은 덮어써집니다.`)) return;
    const date_shifts: Record<string, string[]> = {};
    editDateEx.forEach((x) => { date_shifts[x.date] = x.shifts; });
    setLoading(true);
    for (const mm of machines) {
      await fetch(`/api/machines/${mm.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date_shifts }),
      });
    }
    cancelEdit();
    await fetchMachines();
    setLoading(false);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
  };

  const saveEdit = async (m: Machine) => {
    const trimmed = editName.trim();
    if (!trimmed) { cancelEdit(); return; }
    // 이름 + 날짜별 근무(달력)만 저장한다. 요일 근무(day_shifts)·휴무요일은 이 화면에서 건드리지 않는다.
    // (빈 배열=그 날 휴무도 유지. 서버가 과거 날짜는 정리한다.)
    const date_shifts: Record<string, string[]> = {};
    editDateEx.forEach((x) => { date_shifts[x.date] = x.shifts; });
    setLoading(true);
    await fetch(`/api/machines/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed, date_shifts }),
    });
    cancelEdit();
    await fetchMachines();
    setLoading(false);
  };

  // 드래그한 설비(from)를 삽입 슬롯(slot: 0~n)으로 옮기고 순서를 저장 (이 라인 안에서만)
  const reorderTo = async (from: number, slot: number) => {
    if (from == null || slot == null) return;
    const reordered = [...machines];
    const [moved] = reordered.splice(from, 1);
    const adj = slot > from ? slot - 1 : slot; // 제거로 인덱스가 당겨진 만큼 보정
    reordered.splice(adj, 0, moved);
    // 순서 변화가 없으면 아무것도 안 함
    if (reordered.every((m, i) => m.id === machines[i].id)) return;
    setMachines(reordered); // 즉시 반영
    setLoading(true);
    await fetch("/api/machines/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: reordered.map((m) => m.id) }),
    });
    await fetchMachines();
    setLoading(false);
  };

  const handleDelete = async (m: Machine) => {
    if (!window.confirm(`'${m.name}' 설비를 삭제하시겠습니까?\n이 설비에 배정된 작업도 함께 삭제됩니다.`)) return;
    setLoading(true);
    await fetch(`/api/machines/${m.id}`, { method: "DELETE" });
    await fetchMachines();
    setLoading(false);
  };

  return (
    <div className="flex-1 min-w-[280px]">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-bold text-gray-900">
          {processLine} 라인{!isAdmin && <span className="ml-1 text-xs font-normal text-gray-400">(보기 전용)</span>}
        </h3>
        <span className="text-xs text-gray-400">{machines.length}대</span>
      </div>

      {processLine !== "제책" && <DaysBasisBox processLine={processLine} isAdmin={isAdmin} />}

      {isAdmin && (
        <form onSubmit={handleAdd} className="flex gap-2 mb-3">
          <input
            type="text"
            placeholder={`${processLine} 설비명 입력`}
            className="flex-1 min-w-0 border px-3 py-2 text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            disabled={loading || !name.trim()}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            추가
          </button>
        </form>
      )}

      <div className="bg-white border shadow-sm divide-y">
        {machines.length === 0 ? (
          <div className="px-4 py-6 text-center text-gray-400 text-sm">등록된 설비가 없습니다.</div>
        ) : (
          machines.map((m, index) => (
            <div
              key={m.id}
              draggable={isAdmin && editingId === null}
              onDragStart={(e) => {
                if (!isAdmin || editingId !== null) return;
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                // 커서가 행의 위/아래 절반 중 어디인지로 삽입 슬롯 결정
                const rect = e.currentTarget.getBoundingClientRect();
                const slot = e.clientY > rect.top + rect.height / 2 ? index + 1 : index;
                if (overSlot !== slot) setOverSlot(slot);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dragIndex !== null && overSlot !== null) reorderTo(dragIndex, overSlot);
                setDragIndex(null);
                setOverSlot(null);
              }}
              onDragEnd={() => { setDragIndex(null); setOverSlot(null); }}
              className={`flex items-center justify-between px-4 py-2.5 gap-2 ${
                isAdmin && editingId === null ? "cursor-grab active:cursor-grabbing" : ""
              } ${dragIndex === index ? "opacity-40" : ""} ${
                overSlot === index ? "border-t-2 border-t-blue-500" : ""
              } ${
                index === machines.length - 1 && overSlot === machines.length ? "border-b-2 border-b-blue-500" : ""
              }`}
            >
              {isAdmin && <span className="text-gray-300 shrink-0 select-none" title="드래그하여 순서 변경">⠿</span>}
              {editingId === m.id ? (
                <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    className="w-full border px-2 py-1 text-sm"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveEdit(m);
                      if (e.key === "Escape") cancelEdit();
                    }}
                  />
                  {/* 근무 달력: 날짜를 눌러 그 날의 근무체제를 고른다. 안 바꾼 날은 기본 근무 그대로. */}
                  <div className="flex items-center justify-between mt-0.5">
                    <span className="text-[11px] text-gray-600 font-medium">근무 달력 <span className="text-gray-400 font-normal">· 바꿀 날짜를 누르세요</span></span>
                    <button type="button" onClick={applyToAllMachines} disabled={loading}
                      className="h-7 px-2 text-[11px] border bg-white text-blue-700 border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                      title={`이 달력을 ${processLine} 라인 모든 설비에 똑같이 적용`}>📋 모든 설비에 적용</button>
                  </div>
                  {(() => {
                    const today = todayLocal();
                    const { y, m } = calYM;
                    const daysInMonth = new Date(y, m + 1, 0).getDate();
                    const startWd = new Date(y, m, 1).getDay();
                    const cells: (number | null)[] = [];
                    for (let i = 0; i < startWd; i++) cells.push(null);
                    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
                    const dstr = (d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
                    return (
                      <div className="border bg-white">
                        {/* 월 이동 */}
                        <div className="flex items-center justify-between px-2 py-1 bg-gray-50 border-b">
                          <button type="button" onClick={() => changeMonth(-1)} className="h-7 w-7 border bg-white hover:bg-gray-100 text-sm">◀</button>
                          <span className="text-sm font-bold text-gray-800">{y}년 {m + 1}월</span>
                          <button type="button" onClick={() => changeMonth(1)} className="h-7 w-7 border bg-white hover:bg-gray-100 text-sm">▶</button>
                        </div>
                        {/* 요일 헤더 */}
                        <div className="grid grid-cols-7 text-center text-[10px] text-gray-400 border-b">
                          {DAY_LABELS.map((d, i) => <div key={i} className={`py-0.5 ${i === 0 ? "text-red-400" : ""}`}>{d}</div>)}
                        </div>
                        {/* 날짜 셀 */}
                        <div className="grid grid-cols-7">
                          {cells.map((d, idx) => {
                            if (d === null) return <div key={idx} className="border-r border-b bg-gray-50/40" />;
                            const ds = dstr(d);
                            const wd = new Date(y, m, d).getDay();
                            const past = ds < today;
                            const eff = effShiftsOf(ds, wd);
                            const custom = !!overrideOf(ds);
                            const off = eff.length === 0;
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setSelDate(ds)}
                                title={past ? `${ds} (지난 날짜 · 수정 가능)` : ds}
                                className={`h-12 border-r border-b p-0.5 flex flex-col items-center justify-start text-center leading-tight
                                  ${off ? "bg-gray-50 hover:bg-gray-100" : "bg-white hover:bg-blue-50"}
                                  ${past ? "opacity-70" : ""}
                                  ${selDate === ds ? "ring-2 ring-blue-500 ring-inset" : ""}
                                  ${ds === today ? "outline outline-1 outline-blue-300" : ""}`}
                              >
                                <span className={`text-[11px] ${wd === 0 ? "text-red-400" : "text-gray-500"} ${custom ? "font-bold" : ""}`}>{d}{custom ? " •" : ""}</span>
                                <span className={`text-[10px] mt-0.5 ${off ? "text-gray-400" : "text-blue-700 font-medium"}`}>{abbrShifts(eff)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                  {/* 선택한 날짜의 근무체제 편집 */}
                  {selDate && (() => {
                    const wd = new Date(selDate + "T00:00:00").getDay();
                    const eff = effShiftsOf(selDate, wd);
                    const custom = !!overrideOf(selDate);
                    return (
                      <div className="border bg-blue-50/60 p-2 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-800">{selDate} ({DAY_LABELS[wd]}) 근무체제</span>
                          <button type="button" onClick={() => setSelDate(null)} className="text-gray-400 hover:text-gray-700 text-sm px-1">✕</button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {SHIFT_NAMES.map((s) => (
                            <button key={s} type="button" onClick={() => toggleDateShift(selDate, wd, s)}
                              className={`h-8 px-2 text-xs border ${eff.includes(s) ? "bg-blue-600 text-white border-blue-600 font-medium" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{s}</button>
                          ))}
                          {eff.length === 0 && <span className="text-xs text-red-500 ml-0.5 font-medium">휴무</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 border-t pt-1.5">
                          <span className="text-[10px] text-gray-500">이 근무를 한 번에:</span>
                          <button type="button" onClick={() => applyToMonth(eff, "weekday")} className="h-7 px-1.5 text-[11px] border bg-white text-gray-700 hover:bg-gray-100">이번 달 평일 전체</button>
                          <button type="button" onClick={() => applyToMonth(eff, "weekend")} className="h-7 px-1.5 text-[11px] border bg-white text-gray-700 hover:bg-gray-100">주말 전체</button>
                          <button type="button" onClick={() => applyToMonth(eff, "all")} className="h-7 px-1.5 text-[11px] border bg-white text-gray-700 hover:bg-gray-100">이번 달 전체</button>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-gray-500">{custom ? "이 날짜는 직접 지정됨" : "기본 근무 그대로"}</span>
                          {custom && (
                            <button type="button" onClick={() => resetDateToDefault(selDate)} className="text-[11px] text-blue-600 hover:text-blue-800 underline">이 날짜 지정 지우기</button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <span className={`flex-1 min-w-0 text-sm font-medium ${m.is_active ? "text-gray-900" : "text-gray-400"}`}>
                  {m.name}
                  {shiftSummary(m) && <span className="ml-2 text-[11px] font-normal text-gray-400">{shiftSummary(m)}</span>}
                  {(() => {
                    const off = offDaysOfMachine(m);
                    return off.length >= 7 ? (
                      <span className="ml-1 text-[11px] font-normal text-red-500">· 전체 휴무</span>
                    ) : off.length > 0 ? (
                      <span className="ml-1 text-[11px] font-normal text-orange-500">· 휴무 {off.map((i) => DAY_LABELS[i]).join("·")}</span>
                    ) : null;
                  })()}
                  {(() => {
                    const n = Object.keys(parseDateShifts(m.date_shifts)).length;
                    return n > 0 ? <span className="ml-1 text-[11px] font-normal text-purple-600">· 날짜지정 {n}일</span> : null;
                  })()}
                </span>
              )}
              {isAdmin && (
              <div className="flex items-center gap-3 shrink-0">
                {editingId === m.id ? (
                  <>
                    <button
                      onClick={() => saveEdit(m)}
                      disabled={loading}
                      className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                    >
                      저장
                    </button>
                    <button
                      onClick={cancelEdit}
                      disabled={loading}
                      className="text-gray-400 hover:text-gray-600 text-sm"
                    >
                      취소
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => startEdit(m)}
                      disabled={loading}
                      className="text-gray-400 hover:text-blue-600 text-sm"
                      title="이름 수정"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => handleDelete(m)}
                      disabled={loading}
                      className="text-red-400 hover:text-red-600 text-sm"
                      title="삭제"
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function MachinesPage() {
  const { role } = useAuth(); // 담당 라인만 편집 가능 (열별로 권한 적용).

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-900 mb-1">설비 관리</h2>
      <p className="text-sm text-gray-500 mb-6">공정 라인별로 설비를 추가·관리합니다. 담당 라인만 편집할 수 있고, 같은 라인 안에서 드래그하여 순서를 바꿀 수 있습니다.</p>

      {/* 공정 라인(매엽·윤전·무선)을 나란히 열로 배치 — 담당 라인만 편집, 그 외는 보기 전용. */}
      <div className="flex gap-6 items-start overflow-x-auto pb-2">
        {PROCESS_LINES.map((line) => (
          <MachineColumn key={line} processLine={line} isAdmin={roleCanEditLine(role, line)} />
        ))}
      </div>
    </div>
  );
}
