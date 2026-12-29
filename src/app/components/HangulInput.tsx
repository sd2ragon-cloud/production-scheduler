"use client";

import { useRef, useState } from "react";
import { compose, jamoOf } from "@/lib/hangul";

// 항상 한글로 시작하고, 한/영 키(또는 오른쪽 [한] 표시)를 한 번 누르면 반드시 바뀌는 입력칸.
// 크롬·엣지는 웹페이지가 키보드의 한/영 상태를 바꿀 수 없어서, '쓰려는 글자(want)'를 따로 기억하고
// 키보드 상태가 그와 다르면 친 글쇠를 여기서 바꿔 넣는다.
//   한글 원함 + 키보드 영문 → 한글로 조합 / 영문 원함 + 키보드 한글 → 영문으로 바꿔 넣기 / 같으면 그대로 둔다
// 칸에 새로 들어오면 한글부터 시작한다.

type Lang = "ko" | "en";
const flip = (l: Lang): Lang => (l === "ko" ? "en" : "ko");

export function HangulInput({ value, onChange, placeholder, required, className = "", wrapClassName = "", rows }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  wrapClassName?: string;
  rows?: number; // 주면 여러 줄 입력칸
}) {
  const [want, setWantState] = useState<Lang>("ko"); // 표시용. 글쇠 처리는 바로 반영되는 wantRef를 본다
  const wantRef = useRef<Lang>("ko");
  const setWant = (l: Lang) => { wantRef.current = l; setWantState(l); };
  // 마지막 글자를 칠 때 확인된 키보드 상태와 그때의 want. 그 뒤 키보드 상태가 바뀌었으면 한/영을 누른 것이다.
  const seen = useRef<{ os: Lang | null; want: Lang }>({ os: null, want: "ko" });
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const composing = useRef<{ start: number; text: string; jamos: string[] } | null>(null);
  // 영문으로 바꿔 넣는 중인 '맞는 내용'. 윈도우 입력기가 한글을 넣으면 이 내용으로 되돌린다.
  const latin = useRef<{ text: string; pos: number; pending: boolean } | null>(null);
  const windowLeft = useRef(false);
  const toggledOnDown = useRef(false);

  // 한/영 키: 키보드·브라우저에 따라 신호가 달라 알려진 값을 모두 본다(노트북은 오른쪽 Alt가 한/영)
  const isToggle = (e: React.KeyboardEvent) =>
    e.key === "HangulMode" || e.keyCode === 21 || e.code === "Lang1" || e.code === "AltRight";
  const onToggle = () => { composing.current = null; setWant(flip(wantRef.current)); };
  // 글자를 칠 때마다 실제 키보드 상태로 확인: 한/영 신호가 안 왔거나 두 번 온 키보드에서도 어긋나지 않는다
  const observe = (os: Lang) => {
    const { os: before, want: then } = seen.current;
    if (before) { const w = os === before ? then : flip(then); if (w !== wantRef.current) setWant(w); }
    seen.current = { os, want: wantRef.current };
  };

  // 칸의 내용을 '맞는 영문 내용'으로 맞춘다(윈도우 입력기의 한글 조합은 이때 취소된다)
  const applyLatin = (el: HTMLInputElement | HTMLTextAreaElement) => {
    const g = latin.current;
    if (!g) return;
    g.pending = false;
    if (el.value !== g.text) el.value = g.text;
    el.setSelectionRange(g.pos, g.pos);
    onChange(g.text);
  };

  // start~커서를 text로 바꾼다. execCommand라야 Ctrl+Z와 onChange가 평소처럼 동작한다.
  const replace = (el: HTMLInputElement | HTMLTextAreaElement, start: number, end: number, text: string) => {
    el.setSelectionRange(start, end);
    if (text) document.execCommand("insertText", false, text);
    else document.execCommand("delete");
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (isToggle(e)) {
      if (!e.repeat) { toggledOnDown.current = true; onToggle(); }
      return;
    }
    if (e.key === "Shift" || e.key === "CapsLock") return;
    const el = e.currentTarget;
    const letter = /^Key[A-Z]$/.test(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey;
    // 윈도우 입력기가 글쇠를 가져갔다 = 키보드가 한글 상태
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      composing.current = null;
      if (letter) observe("ko");
      if (wantRef.current === "ko") { latin.current = null; return; }
      if (!letter && e.code !== "Backspace") return;
      // 영문을 원하는데 키보드가 한글: 들어갈 영문을 미리 정해 두고, 입력기가 넣은 한글을 곧바로 이것으로 바꾼다
      const g = latin.current;
      const text = g?.pending ? g.text : el.value;
      const a = g?.pending ? g.pos : el.selectionStart ?? text.length;
      const b = g?.pending ? g.pos : el.selectionEnd ?? a;
      if (letter) {
        const ch = e.shiftKey !== e.getModifierState("CapsLock") ? e.code[3] : e.code[3].toLowerCase();
        latin.current = { text: text.slice(0, a) + ch + text.slice(b), pos: a + 1, pending: true };
      } else {
        const start = a === b ? Math.max(0, a - 1) : a;
        latin.current = { text: text.slice(0, start) + text.slice(b), pos: start, pending: true };
      }
      return;
    }
    if (latin.current?.pending) applyLatin(el);
    latin.current = null;
    const from = el.selectionStart ?? el.value.length;
    const to = el.selectionEnd ?? from;
    let cur = composing.current;
    // 커서를 옮겼거나 내용이 바뀌었으면 조합을 새로 시작
    if (cur && (from !== to || to !== cur.start + cur.text.length || el.value.slice(cur.start, to) !== cur.text)) cur = null;
    composing.current = null;
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    if (e.key === "Backspace" && cur) {
      e.preventDefault();
      const left = compose(cur.jamos.slice(0, -1));
      const text = left.map((s) => s.text).join("");
      replace(el, cur.start, to, text);
      if (left.length) composing.current = { start: cur.start, text, jamos: cur.jamos.slice(0, -1) };
      return;
    }
    if (!/^[a-zA-Z]$/.test(e.key)) return;
    observe("en");
    const jamo = wantRef.current === "ko" ? jamoOf(e.code, e.shiftKey) : null;
    if (!jamo) return;
    e.preventDefault();
    const start = cur ? cur.start : from;
    const made = compose([...(cur?.jamos ?? []), jamo]);
    const last = made[made.length - 1];
    const text = made.map((s) => s.text).join("");
    replace(el, start, to, text);
    composing.current = { start: start + text.length - last.text.length, text: last.text, jamos: last.jamos };
  };

  const hangul = want === "ko";
  const shared = {
    ref: fieldRef, value, placeholder, required, onKeyDown,
    className: `${className} w-full pr-8`,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const g = latin.current;
      if (!g) { onChange(e.target.value); return; }
      const { inputType, data } = e.nativeEvent as InputEvent;
      if (inputType === "insertText" && data && !/[ㄱ-ㅣ가-힣]/.test(data)) {
        // 띄어쓰기·숫자처럼 그대로 들어온 글자는 살린다
        latin.current = { text: g.text.slice(0, g.pos) + data + g.text.slice(g.pos), pos: g.pos + data.length, pending: false };
      } else if (inputType !== "insertText" && !/Composition/.test(inputType ?? "")) {
        latin.current = null; // 붙여넣기·지우기·되돌리기 등은 그대로 둔다
        onChange(e.target.value);
        return;
      }
      applyLatin(e.target);
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (latin.current?.pending) applyLatin(e.currentTarget); // 입력기가 아무것도 넣지 않은 경우
      if (!isToggle(e)) return;
      if (!toggledOnDown.current) onToggle(); // 누를 때 신호가 안 온 경우
      toggledOnDown.current = false;
    },
    onMouseDown: () => { composing.current = null; latin.current = null; },
    onBlur: (e: React.FocusEvent) => { composing.current = null; latin.current = null; windowLeft.current = document.activeElement === e.currentTarget; },
    onFocus: () => {
      // 다른 창에 다녀온 것이면 쓰던 상태 유지, 칸에 새로 들어온 것이면 한글부터
      if (!windowLeft.current) { setWant("ko"); toggledOnDown.current = false; }
      seen.current = { os: null, want: wantRef.current };
      windowLeft.current = false;
    },
  };

  return (
    <div className={`relative ${wrapClassName}`}>
      {rows ? <textarea {...shared} rows={rows} /> : <input {...shared} type="text" />}
      <button
        type="button" tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          composing.current = null;
          latin.current = null;
          fieldRef.current?.focus(); // 먼저 들어가야(한글부터 시작) 아래에서 바꾼 상태가 남는다
          setWant(hangul ? "en" : "ko");
          seen.current.want = wantRef.current;
        }}
        className={`absolute right-1 top-1.5 w-6 h-5 text-[10px] font-bold border ${hangul ? "bg-blue-50 border-blue-300 text-blue-700" : "bg-gray-100 border-gray-400 text-gray-700"}`}
        title={hangul ? "한글 입력 중 — 영문은 한/영 키를 누르거나 여기를 누르세요" : "영문 입력 중 — 한글은 한/영 키를 누르거나 여기를 누르세요"}
      >
        {hangul ? "한" : "영"}
      </button>
    </div>
  );
}
