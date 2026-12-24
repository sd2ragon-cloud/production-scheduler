"use client";

import { useEffect, useState } from "react";

// 매엽·윤전: 끌지 않고 '번호'로 작업 순서를 옮기는 기능(드래그 방식은 그대로 유지).
//  · MoveDialog  : 줄의 [이동] 버튼 → 한 건을 N번 자리로
//  · MoveBar     : 줄 앞 네모칸으로 여러 건을 고르면 뜨는 막대 → 고른 순서대로 N번 자리부터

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

export function MoveDialog({ machineName, label, current, total, busy, onMove, onClose }: {
  machineName: string;
  label: string;
  current: number;
  total: number;
  busy: boolean;
  onMove: (pos: number) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const n = Number(value);
  const ok = Number.isInteger(n) && n >= 1 && n <= total && n !== current;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <form
        className="bg-white w-full max-w-sm shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onMove(n); }}
      >
        <div className="bg-gray-800 text-white px-4 py-2 flex items-center justify-between">
          <span className="font-bold">{machineName} 순서 이동</span>
          <button type="button" onClick={onClose} className="text-gray-300 hover:text-white text-lg leading-none" title="닫기">✕</button>
        </div>
        <div className="p-4 space-y-3">
          <div className="text-sm text-gray-800 break-all"><b>{label}</b></div>
          <div className="flex items-center gap-2 text-sm">
            <span className="whitespace-nowrap">지금 <b>{current}</b>번 →</span>
            <input
              type="number" min={1} max={total} step={1} autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-20 border-2 border-blue-500 px-2 py-1 text-lg text-center font-bold outline-none"
              aria-label="이동할 번호"
            />
            <span className="whitespace-nowrap">번 자리로 <span className="text-gray-400">(1~{total})</span></span>
          </div>
          <button type="submit" disabled={!ok || busy} className="w-full py-2 bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:bg-gray-300">
            {busy ? "옮기는 중…" : "이동"}
          </button>
          <div className="flex gap-2">
            <button type="button" disabled={busy || current === 1} onClick={() => onMove(1)} className="flex-1 py-1.5 text-sm border border-gray-300 hover:bg-gray-100 disabled:opacity-40">⤒ 맨 위로</button>
            <button type="button" disabled={busy || current === total} onClick={() => onMove(LAST)} className="flex-1 py-1.5 text-sm border border-gray-300 hover:bg-gray-100 disabled:opacity-40">⤓ 맨 아래로</button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function MoveBar({ machineName, count, total, busy, onMove, onClear }: {
  machineName: string;
  count: number;
  total: number;
  busy: boolean;
  onMove: (pos: number) => void;
  onClear: () => void;
}) {
  const [value, setValue] = useState("");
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
