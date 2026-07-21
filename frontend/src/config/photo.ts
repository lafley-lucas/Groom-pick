// 사진 트랙 스위치(리커트 전환 핸드오프 F-6). 삭제 아님 — 코드 보존, 진입만 차단.
// VITE_PHOTO_ENABLED=true 일 때만 켜짐(기본 OFF — 미설정 배포에서 카메라·Gemini 경로 0).
// 백엔드 PHOTO_ENABLED와 짝: 켤 땐 양쪽을 같이 올려야 /api/scan 503이 안 난다.
export const PHOTO_ENABLED = import.meta.env.VITE_PHOTO_ENABLED === "true";
