// 화면 즉시 렌더용 로컬 캐시(stale-while-revalidate). 마지막으로 받은 데이터를 localStorage에
// 담아, 다음 방문 때 네트워크 응답을 기다리지 않고 바로 그린다(딜레이 0). 그 사이 화면은
// 백그라운드로 최신 데이터를 받아 조용히 갱신한다. 한국↔미국 레이턴시를 사용자가 안 느끼게 하는 핵심.
//
// #9/A5: 캐시되는 건 점수/이미지가 아니라 화면이 이미 받은 표시용 데이터(레벨·퀘스트·픽업 등)뿐이다.
// 스토리지가 막혔거나(사파리 프라이빗 등) 값이 깨졌으면 안전하게 null → 평소처럼 네트워크 폴백.
const PREFIX = "gp_cache_";

export function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // 스토리지 가득참/비활성 — 캐시는 베스트에포트라 무시(다음에 네트워크로 그린다).
  }
}
