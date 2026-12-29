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
  // 마지막으로 확인된 키보드 상태(null=모름). 한글을 조합하는 중이 아니면 한/영 키 신호가 아예 오지 않아 이것으로 알아챈다.
  const seenOs = useRef<Lang | null>(null);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const composing = useRef<{ start: number; text: string; jamos: string[] } | null>(null);
  // 영문을 원할 때 칸에 있어야 할 '맞는 내용'. strict=방금 글자를 쳤다: 그 뒤 입력기가 한글을 넣거나
  // 앞 글자를 지워도(크롬+윈도우 한글 입력기에서 실제로 온다) 모두 이 내용으로 되돌린다.
  const latin = useRef<{ text: string; pos: number; pending: boolean; strict: boolean } | null>(null);
  const windowLeft = useRef(false);
  const toggledOnDown = useRef(false);
  const toggledAt = useRef(-1000);
  const letterAt = useRef(-1000);

  // 한/영 키: 키보드·브라우저에 따라 신호가 달라 알려진 값을 모두 본다(노트북은 오른쪽 Alt가 한/영)
  const isToggle = (e: React.KeyboardEvent) =>
    e.key === "HangulMode" || e.keyCode === 21 || e.code === "Lang1" || e.code === "AltRight";
  const onToggle = (el: HTMLInputElement | HTMLTextAreaElement, at: number, midSyllable: boolean) => {
    if (at - toggledAt.current < 80) return; // 한 번 눌렀는데 신호가 두 번 오는 키보드
    toggledAt.current = at;
    composing.current = null;
    if (latin.current?.pending) applyLatin(el);
    // 영문으로 바꿔 넣던 중이면, 입력기가 들고 있던 한글을 뒤늦게 넣어도 다음 글쇠 전까지 되돌린다
    latin.current = wantRef.current === "en" ? { ...snapshot(el), strict: true } : null;
    seenOs.current = midSyllable ? "en" : seenOs.current && flip(seenOs.current);
    setWant(flip(wantRef.current));
  };
  const observe = (os: Lang, at: number) => {
    const gap = at - letterAt.current;
    letterAt.current = at;
    // 영문으로 바꿔 넣는 중에는 연달아 친 글자 사이의 신호 변화를 믿지 않는다(그 사이에 한/영을 누를 수는 없다)
    if (seenOs.current === "ko" && wantRef.current === "en" && os === "en" && gap < 120) return;
    if (seenOs.current && seenOs.current !== os) setWant(flip(wantRef.current));
    seenOs.current = os;
  };

  const snapshot = (el: HTMLInputElement | HTMLTextAreaElement) => ({ text: el.value, pos: el.selectionStart ?? el.value.length, pending: false, strict: false });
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
      if (!e.repeat) { toggledOnDown.current = true; onToggle(e.currentTarget, e.timeStamp, e.nativeEvent.isComposing); }
      return;
    }
    if (e.key === "Shift" || e.key === "CapsLock") return;
    const el = e.currentTarget;
    const letter = /^Key[A-Z]$/.test(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey;
    // 윈도우 입력기가 글쇠를 가져갔다 = 키보드가 한글 상태
    const byIme = e.nativeEvent.isComposing || e.keyCode === 229;
    if (letter) observe(byIme ? "ko" : "en", e.timeStamp);
    if (wantRef.current === "en") {
      // 영문을 원할 때: 들어갈 영문을 미리 정해 두고, 입력기가 한글을 넣으면 곧바로 이것으로 바꾼다.
      // 키보드가 영문 상태면 저절로 같은 내용이 되므로 손대지 않는 것과 같다.
      composing.current = null;
      if (latin.current?.pending) applyLatin(el);
      const a = el.selectionStart ?? el.value.length;
      const b = el.selectionEnd ?? a;
      if (letter) {
        const ch = e.shiftKey !== e.getModifierState("CapsLock") ? e.code[3] : e.code[3].toLowerCase();
        latin.current = { text: el.value.slice(0, a) + ch + el.value.slice(b), pos: a + 1, pending: true, strict: true };
      } else if (byIme && e.code === "Backspace") {
        const start = a === b ? Math.max(0, a - 1) : a;
        latin.current = { text: el.value.slice(0, start) + el.value.slice(b), pos: start, pending: true, strict: true };
      } else {
        latin.current = snapshot(el);
      }
      return;
    }
    latin.current = null;
    if (byIme) { composing.current = null; return; }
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
    const jamo = jamoOf(e.code, e.shiftKey);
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
      const { inputType, data } = e.nativeEvent as InputEvent;
      const g = latin.current;
      const byIme = /Composition/.test(inputType ?? "") || (inputType === "insertText" && /[ㄱ-ㅣ가-힣]/.test(data ?? ""));
      if (g && (g.strict || byIme)) { applyLatin(e.target); return; }
      if (g) latin.current = snapshot(e.target); // 띄어쓰기·숫자·지우기·붙여넣기는 그대로 둔다
      onChange(e.target.value);
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (latin.current?.pending) applyLatin(e.currentTarget); // 입력기가 아무것도 넣지 않은 경우
      if (!isToggle(e)) return;
      if (!toggledOnDown.current) onToggle(e.currentTarget, e.timeStamp, false); // 누를 때 신호가 안 온 경우
      toggledOnDown.current = false;
    },
    onMouseDown: () => { composing.current = null; latin.current = null; },
    onBlur: (e: React.FocusEvent) => { composing.current = null; latin.current = null; windowLeft.current = document.activeElement === e.currentTarget; },
    onFocus: () => {
      // 다른 창에 다녀온 것이면 쓰던 상태 유지, 칸에 새로 들어온 것이면 한글부터
      if (!windowLeft.current) { setWant("ko"); toggledOnDown.current = false; }
      seenOs.current = null;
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
        }}
        className={`absolute right-1 top-1.5 w-6 h-5 text-[10px] font-bold border ${hangul ? "bg-blue-50 border-blue-300 text-blue-700" : "bg-gray-100 border-gray-400 text-gray-700"}`}
        title={hangul ? "한글 입력 중 — 영문은 한/영 키를 누르거나 여기를 누르세요" : "영문 입력 중 — 한글은 한/영 키를 누르거나 여기를 누르세요"}
      >
        {hangul ? "한" : "영"}
      </button>
    </div>
  );
}
