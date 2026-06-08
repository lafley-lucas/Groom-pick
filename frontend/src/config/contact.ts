// 문의 채널 설정. 프로필 '문의하기'가 여기를 연다.
//
// 카카오톡 채널(비즈니스용) 채팅 URL을 넣으면 '문의하기'가 그 채팅으로 연결된다.
// 형식 예: "https://pf.kakao.com/_XXXXX/chat"  (채널 관리자 > 채널 URL/채팅 링크에서 복사)
// 빈 문자열이면 버튼은 '준비중'으로 표시되고 동작하지 않는다(앱은 안 깨짐).
//
// ⚠️ 개인 카카오 계정으로의 1:1 DM 공개 링크는 카카오가 제공하지 않는다(프라이버시).
//    문의 수신은 '카카오톡 채널' 또는 '오픈채팅'으로 받는다. (여기엔 채널 채팅 URL)
export const KAKAO_CHANNEL_CHAT_URL = "https://pf.kakao.com/_jxfxbnX/chat";

/** 문의 링크가 설정돼 있으면 새 탭으로 연다. 없으면 false(호출부가 '준비중' 처리). */
export function openContactChannel(): boolean {
  if (!KAKAO_CHANNEL_CHAT_URL) return false;
  window.open(KAKAO_CHANNEL_CHAT_URL, "_blank", "noopener,noreferrer");
  return true;
}
