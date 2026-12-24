"use client";

import { useEffect, useRef, useState } from "react";

// 매엽·윤전: 배정 대기·1차 배정 카드의 [배정] 버튼 → 끌지 않고 설비와 넣을 자리를 골라 배정하는 창.
// 저장은 page.tsx의 handleAssignAt이 한다. 드래그 배정은 그대로 유지.

export interface AssignRow { id: number; label: string; eta: string; sameOrder: boolean }
export interface AssignMachine { id: number; name: string; lastEta: string; rows: AssignRow[] }
export interface AssignChoice {
  machineId: number;
  parts: string[];               // 배정할 구성(구성 없는 주문이면 [])
  beforeEntryId: number | null;  // 이 작업 앞에 넣기(null=맨 아래)
  mergeEntryId: number | null;   // 같은 제품의 이 줄에 묶기
}

export function AssignDialog({ title, parts, machines, busy, onAssign, onClose }: {
  title: string;
  parts: { name: string; hint: string }[];
  machines: AssignMachine[];
  busy: boolean;
  onAssign: (c: AssignChoice) => void;
  onClose: () => void;
}) {
  const [machineId, setMachineId] = useState<number | null>(null);
  const [off, setOff] = useState<string[]>([]); // 배정에서 뺀 구성
  const [before, setBefore] = useState<number | null>(null);
  const [merge, setMerge] = useState<number | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const machine = machines.find((m) => m.id === machineId) ?? null;
  const rows = machine?.rows ?? [];
  // 창을 연 사이 고른 작업이 없어졌으면 맨 아래로 되돌린다(화면에 보이는 자리 = 실제 들어갈 자리)
  const beforeIdx = before === null ? -1 : rows.findIndex((r) => r.id === before);
  const at = beforeIdx >= 0 ? beforeIdx : rows.length;
  const mergeRow = merge === null ? null : rows.find((r) => r.id === merge) ?? null;
  const chosen = parts.map((p) => p.name).filter((p) => !off.includes(p));
  const ready = machine !== null && (parts.length === 0 || chosen.length > 0) && !busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => { previewRef.current?.scrollIntoView({ block: "nearest" }); }, [machineId, at, merge]);

  const pick = (id: number | null) => { setBefore(id); setMerge(null); };
  const preview = (
    <div ref={previewRef} key="preview" className="scroll-my-24 flex items-center gap-2 px-2 py-1.5 my-0.5 bg-blue-600 text-white text-xs font-bold">
      <span className="w-7 text-right shrink-0">{at + 1}</span>
      <span className="truncate flex-1">{title}{chosen.length ? ` (${chosen.join(", ")})` : ""}</span>
      <span className="shrink-0 font-normal">여기에 들어갑니다</span>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => { if (!busy) onClose(); }}>
      <div role="dialog" aria-label="설비에 배정" className="bg-white shadow-xl w-[820px] max-w-full h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="bg-gray-800 text-white px-4 py-2.5 flex items-center gap-3">
          <span className="text-xs text-gray-300 shrink-0">설비에 배정</span>
          <span className="font-bold text-sm flex-1 break-all">{title}</span>
          <button type="button" onClick={onClose} disabled={busy} className="text-gray-300 hover:text-white text-lg leading-none" title="닫기">✕</button>
        </div>

        {parts.length > 0 && (
          <div className="px-4 py-2 border-b flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-gray-500 mr-1">배정할 구성</span>
            {parts.map((p) => {
              const on = !off.includes(p.name);
              return (
                <button
                  key={p.name} type="button" aria-pressed={on} disabled={busy || parts.length === 1}
                  onClick={() => setOff((prev) => (on ? [...prev, p.name] : prev.filter((x) => x !== p.name)))}
                  className={`px-2 py-1 border font-medium ${on ? "bg-blue-50 border-blue-500 text-blue-700" : "bg-white border-gray-300 text-gray-400 line-through"}`}
                >
                  {on ? "✓ " : ""}{p.name}{p.hint ? ` ${p.hint}` : ""}
                </button>
              );
            })}
            {parts.length > 1 && <span className="text-gray-400">누르면 빼고 넣을 수 있습니다</span>}
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          {/* ① 설비 */}
          <div className="w-52 shrink-0 border-r overflow-y-auto p-2 space-y-1 bg-gray-50">
            <div className="text-xs font-bold text-gray-600 px-1 pb-1">① 설비 고르기</div>
            {machines.map((m) => (
              <button
                key={m.id} type="button" disabled={busy}
                onClick={() => { setMachineId(m.id); pick(null); }}
                className={`w-full text-left px-3 py-2 border ${m.id === machineId ? "bg-blue-600 border-blue-700 text-white" : "bg-white border-gray-300 hover:border-blue-500"}`}
              >
                <span className="block text-sm font-bold">{m.name}</span>
                <span className={`block text-[11px] ${m.id === machineId ? "text-blue-100" : "text-gray-500"}`}>
                  {m.rows.length ? `${m.rows.length}건 · 끝 ${m.lastEta}` : "비어 있음"}
                </span>
              </button>
            ))}
          </div>

          {/* ② 자리 */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="px-3 py-2 border-b flex items-center gap-2">
              <span className="text-xs font-bold text-gray-600 flex-1">② 넣을 자리 고르기 <span className="font-normal text-gray-500">— 작업을 누르면 그 작업 바로 앞에 들어갑니다</span></span>
              <button type="button" disabled={!machine || busy || rows.length === 0} onClick={() => pick(rows[0].id)} className="px-2.5 py-1 text-xs border border-gray-300 hover:bg-gray-100 disabled:opacity-40">맨 위</button>
              <button type="button" disabled={!machine || busy} onClick={() => pick(null)} className="px-2.5 py-1 text-xs border border-gray-300 hover:bg-gray-100 disabled:opacity-40">맨 아래</button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {!machine ? (
                <div className="text-center text-gray-400 text-sm py-16">왼쪽에서 설비를 먼저 골라주세요</div>
              ) : (<>
                {rows.map((r, i) => {
                  const merging = mergeRow?.id === r.id;
                  return (
                    <div key={r.id}>
                      {!mergeRow && i === at && preview}
                      <div className={`flex items-center gap-2 border-b border-gray-100 text-xs ${merging ? "bg-green-100 ring-2 ring-inset ring-green-500" : r.sameOrder ? "bg-green-50" : ""}`}>
                        <button type="button" disabled={busy} onClick={() => pick(r.id)} className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left hover:bg-blue-50" title="이 작업 앞에 넣기">
                          <span className="w-7 text-right text-gray-400 shrink-0">{!mergeRow && i >= at ? i + 2 : i + 1}</span>
                          <span className="flex-1 truncate" title={r.label}>{r.label}</span>
                          <span className="font-mono text-gray-500 shrink-0">{r.eta}</span>
                        </button>
                        {r.sameOrder && chosen.length > 0 && (
                          <button
                            type="button" disabled={busy} onClick={() => setMerge(merging ? null : r.id)}
                            className={`shrink-0 mr-1 px-2 py-0.5 border text-[11px] ${merging ? "bg-green-600 border-green-700 text-white" : "bg-white border-green-500 text-green-700 hover:bg-green-100"}`}
                            title="같은 제품입니다. 새 줄을 만들지 않고 이 줄에 합칩니다"
                          >
                            {merging ? "✓ 여기에 묶기" : "같은 제품 · 묶기"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!mergeRow && at === rows.length && preview}
              </>)}
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 border-t flex items-center gap-2">
          <span className="flex-1 text-sm text-gray-700">
            {!machine ? "" : mergeRow
              ? <><b>{machine.name}</b>의 같은 제품 줄에 묶습니다</>
              : <><b>{machine.name}</b> <b>{at + 1}번</b> 자리{at === rows.length ? " (맨 아래)" : ""}에 넣습니다</>}
          </span>
          <button type="button" onClick={onClose} disabled={busy} className="px-4 py-2 text-sm border border-gray-300 hover:bg-gray-100">취소</button>
          <button
            type="button" disabled={!ready}
            onClick={() => machine && onAssign({
              machineId: machine.id, parts: chosen,
              beforeEntryId: mergeRow || at === rows.length ? null : rows[at].id,
              mergeEntryId: mergeRow?.id ?? null,
            })}
            className="px-6 py-2 text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-300"
          >
            {busy ? "배정하는 중…" : "배정"}
          </button>
        </div>
      </div>
    </div>
  );
}
