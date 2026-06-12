// 카피 다이어트 유틸(핸드오프 A0.1/A2). 추천 카드·관찰문에서 "첫 문장만" 노출하기 위한 분리기.
// 카드는 '뭘 살지', 가이드는 '어떻게 쓸지' — 둘을 분리한다(A0). 나머지는 호출부에서 토글로 숨긴다.

// 첫 문장과 나머지를 분리한다. 문장 종결부호(. ! ? 。 …) 또는 줄바꿈을 경계로 본다.
// 종결부호가 전혀 없으면(한 덩어리 문장) 전체를 first로 돌려준다 → 토글이 안 생긴다(graceful).
// 단, 숫자 사이의 마침표(소수점: "pH 6.5", "SPF 4.5")는 문장 끝이 아니다 — 그걸 경계로 보면
// 한줄소개가 "약산성(pH 6." 처럼 짤린다(클렌징 버그). '.'는 뒤에 숫자가 없을 때만 종결로 본다.
export function splitFirstSentence(text: string | null | undefined): { first: string; rest: string } {
  const t = (text ?? "").trim();
  if (!t) return { first: "", rest: "" };
  // 첫 줄바꿈 또는 첫 종결부호(연속 부호 포함)까지를 첫 문장으로. 마침표는 소수점 제외.
  const m = t.match(/^[\s\S]*?(?:[!?。…]+|\.+(?![0-9])|\n)/);
  if (!m) return { first: t, rest: "" };
  const first = m[0].replace(/\n+$/, "").trim();
  const rest = t.slice(m[0].length).trim();
  // 첫 문장만 있고 나머지가 부호 한 점뿐이면 rest 없음 처리.
  return { first, rest };
}
