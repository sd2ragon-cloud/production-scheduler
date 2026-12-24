"use client";

import { useRef, useState } from "react";
import { compose, jamoOf } from "@/lib/hangul";

// 항상 한글로 시작하는 입력칸. 크롬·엣지는 웹페이지가 키보드의 한/영 상태를 바꿀 수 없어서,
// 키보드가 영문 상태면 친 글쇠를 여기서 한글로 조합해 넣는다(한글 상태면 윈도우 입력기에 그대로 맡긴다).
// 한/영 키나 오른쪽 [한] 표시를 누르면 자동 변환을 끄고 키보드 상태를 따른다. 칸에 다시 들어오면 한글부터 시작.

type Os = "ko" | "en" | null; // 마지막으로 확인된 키보드 상태(null=모름)

export function HangulInput({ value, onChange, placeholder, required, className = "", wrapClassName = "", rows }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  wrapClassName?: string;
  rows?: number; // 주면 여러 줄 입력칸
}) {
  const [auto, setAuto] = useState(true);
  const [os, setOs] = useState<Os>(null);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const composing = useRef<{ start: number; text: string; jamos: string[] } | null>(null);
  const windowLeft = useRef(false);
  const toggledOnDown = useRef(false);

  // 한/영 키: 키보드·브라우저에 따라 신호가 달라 알려진 값을 모두 본다(노트북은 오른쪽 Alt가 한/영)
  const isToggle = (e: React.KeyboardEvent) =>
    e.key === "HangulMode" || e.keyCode === 21 || e.code === "Lang1" || e.code === "AltRight";
  const onToggle = () => {
    composing.current = null;
    setAuto(false);
    setOs((p) => (p === "ko" ? "en" : p === "en" ? "ko" : null));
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
    // 윈도우 입력기가 한글을 조합하는 중이면 손대지 않는다
    if (e.nativeEvent.isComposing || e.keyCode === 229) { composing.current = null; return; }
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
    setOs("en");
    const jamo = auto ? jamoOf(e.code, e.shiftKey) : null;
    if (!jamo) return;
    e.preventDefault();
    const start = cur ? cur.start : from;
    const made = compose([...(cur?.jamos ?? []), jamo]);
    const last = made[made.length - 1];
    const text = made.map((s) => s.text).join("");
    replace(el, start, to, text);
    composing.current = { start: start + text.length - last.text.length, text: last.text, jamos: last.jamos };
  };

  const hangul = auto || os === "ko";
  const shared = {
    ref: fieldRef, value, placeholder, required, onKeyDown,
    className: `${className} w-full pr-8`,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    onKeyUp: (e: React.KeyboardEvent) => {
      if (!isToggle(e)) return;
      if (!toggledOnDown.current) onToggle(); // 누를 때 신호가 안 온 경우
      toggledOnDown.current = false;
    },
    // 윈도우 입력기로 한글이 들어온다 = 키보드가 한글 상태 → 이후 영문이 오면 사용자가 바꾼 것이므로 변환하지 않는다
    onCompositionStart: () => { composing.current = null; setAuto(false); setOs("ko"); },
    onMouseDown: () => { composing.current = null; },
    onBlur: (e: React.FocusEvent) => { composing.current = null; windowLeft.current = document.activeElement === e.currentTarget; },
    onFocus: () => {
      // 다른 창에 다녀온 것이면 쓰던 상태 유지, 칸에 새로 들어온 것이면 한글부터
      if (!windowLeft.current) { setAuto(true); toggledOnDown.current = false; }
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
          setAuto(!hangul);
          if (hangul) setOs("en");
          fieldRef.current?.focus();
        }}
        className={`absolute right-1 top-1.5 w-6 h-5 text-[10px] font-bold border ${hangul ? "bg-blue-50 border-blue-300 text-blue-700" : "bg-gray-100 border-gray-400 text-gray-700"}`}
        title={hangul ? "한글 입력 중 — 영문은 한/영 키를 누르거나 여기를 누르세요" : "영문 입력 중 — 한글은 한/영 키를 누르거나 여기를 누르세요"}
      >
        {hangul ? "한" : "영"}
      </button>
    </div>
  );
}
