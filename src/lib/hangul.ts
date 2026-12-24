// 두벌식 한글 조합. 키보드가 영문 상태일 때 친 글쇠를 한글로 바꿔 넣는 데 쓴다(HangulInput).

const KEY: Record<string, string> = {
  KeyQ: "ㅂ", KeyW: "ㅈ", KeyE: "ㄷ", KeyR: "ㄱ", KeyT: "ㅅ", KeyY: "ㅛ", KeyU: "ㅕ", KeyI: "ㅑ", KeyO: "ㅐ", KeyP: "ㅔ",
  KeyA: "ㅁ", KeyS: "ㄴ", KeyD: "ㅇ", KeyF: "ㄹ", KeyG: "ㅎ", KeyH: "ㅗ", KeyJ: "ㅓ", KeyK: "ㅏ", KeyL: "ㅣ",
  KeyZ: "ㅋ", KeyX: "ㅌ", KeyC: "ㅊ", KeyV: "ㅍ", KeyB: "ㅠ", KeyN: "ㅜ", KeyM: "ㅡ",
};
const SHIFT: Record<string, string> = { KeyQ: "ㅃ", KeyW: "ㅉ", KeyE: "ㄸ", KeyR: "ㄲ", KeyT: "ㅆ", KeyO: "ㅒ", KeyP: "ㅖ" };

const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const JONG = " ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";
const V2: Record<string, string> = { ㅗㅏ: "ㅘ", ㅗㅐ: "ㅙ", ㅗㅣ: "ㅚ", ㅜㅓ: "ㅝ", ㅜㅔ: "ㅞ", ㅜㅣ: "ㅟ", ㅡㅣ: "ㅢ" };
const T2: Record<string, string> = {
  ㄱㅅ: "ㄳ", ㄴㅈ: "ㄵ", ㄴㅎ: "ㄶ", ㄹㄱ: "ㄺ", ㄹㅁ: "ㄻ", ㄹㅂ: "ㄼ", ㄹㅅ: "ㄽ", ㄹㅌ: "ㄾ", ㄹㅍ: "ㄿ", ㄹㅎ: "ㅀ", ㅂㅅ: "ㅄ",
};

// 글쇠(event.code)에 해당하는 자모. 글자 글쇠가 아니면 null
export const jamoOf = (code: string, shift: boolean): string | null => (shift && SHIFT[code]) || KEY[code] || null;

const isV = (j: string | undefined) => j !== undefined && JUNG.includes(j);
const isC = (j: string | undefined) => j !== undefined && CHO.includes(j);

export interface Syllable { text: string; jamos: string[] }

// 친 자모들을 글자 단위로 묶는다. 마지막 글자가 '조합 중'인 글자.
export function compose(js: string[]): Syllable[] {
  const out: Syllable[] = [];
  let i = 0;
  while (i < js.length) {
    const from = i;
    let text: string;
    const lead = isC(js[i]) && isV(js[i + 1]) ? js[i++] : null;
    if (lead === null && isC(js[i])) {
      text = js[i++];
    } else {
      let v = js[i++];
      if (V2[v + js[i]]) v = V2[v + js[i++]];
      let t = " ";
      // 받침: 바로 뒤에 모음이 오면 다음 글자의 첫소리이므로 받침으로 쓰지 않는다
      if (lead !== null && isC(js[i]) && JONG.includes(js[i]) && !isV(js[i + 1])) {
        t = js[i++];
        if (T2[t + js[i]] && !isV(js[i + 1])) t = T2[t + js[i++]];
      }
      text = lead === null ? v : String.fromCharCode(0xac00 + (CHO.indexOf(lead) * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(t));
    }
    out.push({ text, jamos: js.slice(from, i) });
  }
  return out;
}
