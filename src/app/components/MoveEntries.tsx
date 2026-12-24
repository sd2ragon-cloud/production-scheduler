"use client";

import { useEffect, useRef, useState } from "react";

// 매엽·윤전: 끌지 않고 '번호'로 작업 순서를 옮기는 기능(드래그 방식은 그대로 유지).
// 줄 앞 네모칸으로 한 건 또는 여러 건을 고르면 위쪽에 막대(MoveBar)가 뜨고, 고른 순서대로 N번 자리부터 놓는다.

/**
 * ids(고른 순서)를 pos번 자리(1부터)로 옮긴 새 순서를 만든다. 옮긴 첫 작업이 정확히 pos번이 된다.
 * viewed = 사용자가 화면에서 보고 있던 순서, latest = 서버의 최신 순서.
 * 그 사이 다른 사람이 순서를 바꿨어도 '화면에서 본 그 작업 앞'에 들어가도록 기준 작업을 화면 순서에서 찾는다.
 */
export function moveToPosition(viewed: number[], latest: number[], ids: number[], pos: number): number[] {
  const moving = ids.filter((id) => latest.includes(id));
  const set = new Set(moving);
  const rest = latest.filter((id) => !set.has(id));
  const idx = Math.max(0, Math.min(Math.floor(pos) - 1, rest.length));
  const viewedRest = viewed.filter((id) => !ids.includes(id));
  // 기준 작업이 그 사이 없어졌으면 그 다음 작업을 기준으로 삼는다
  const anchor = viewedRest.slice(idx).find((id) => rest.includes(id));
  const at = anchor !== undefined ? rest.indexOf(anchor) : idx >= viewedRest.length ? rest.length : idx;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

const LAST = Number.MAX_SAFE_INTEGER;

export function MoveBar({ machineName, count, total, busy, onMove, onClear }: {
  machineName: string;
  count: number;
  total: number;
  busy: boolean;
  onMove: (pos: number) => void;
  onClear: () => void;
}) {
  const [value, setValue] = useState("");
  // 네모칸을 누를 때마다 번호 칸에 커서를 둔다 → 바로 번호를 치고 엔터
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, [count]);
  const n = Number(value);
  const max = total - count + 1; // 마지막 묶음이 끝에 닿는 자리
  const ok = Number.isInteger(n) && n >= 1 && n <= max;
  const btn = "px-2.5 py-1 text-xs border border-white/50 hover:bg-white/20 disabled:opacity-40 whitespace-nowrap";
  return (
    <form
      className="absolute inset-0 bg-blue-700 text-white px-3 flex items-center gap-2 text-sm z-20"
      onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onMove(n); }}
    >
      <b className="whitespace-nowrap">{machineName} · {count}건 선택</b>
      <span className="text-xs text-blue-100 whitespace-nowrap">고른 순서대로</span>
      <input
        ref={inputRef}
        type="number" min={1} max={max} step={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="w-16 px-1.5 py-0.5 text-center font-bold text-gray-900 bg-white outline-none"
        placeholder="번호"
        title={`1~${max}`}
        aria-label="이동할 번호"
      />
      <span className="whitespace-nowrap">번 자리부터</span>
      <button type="submit" disabled={!ok || busy} className="px-3 py-1 text-xs font-bold bg-white text-blue-700 hover:bg-blue-50 disabled:opacity-40 whitespace-nowrap">{busy ? "옮기는 중…" : "이동"}</button>
      <button type="button" disabled={busy} onClick={() => onMove(1)} className={btn}>⤒ 맨 위로</button>
      <button type="button" disabled={busy} onClick={() => onMove(LAST)} className={btn}>⤓ 맨 아래로</button>
      <button type="button" disabled={busy} onClick={onClear} className={`${btn} ml-auto`}>✕ 선택 해제</button>
    </form>
  );
}
