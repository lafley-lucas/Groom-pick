// 비포/애프터용 '기기에만' 사진 보관소 (mj 결정: 사진 비교 ON).
//
// ⚠️ 개인정보 원칙(#9)과의 관계:
//   - 셀카는 여전히 서버에 절대 저장되지 않는다(분석 즉시 폐기). 여기 저장되는 건 오직
//     '유저 본인 기기의 브라우저(IndexedDB)' — 서버로 한 바이트도 안 나간다.
//   - router state / sessionStorage 에는 절대 안 넣는다(직렬화·유출 위험). IndexedDB는
//     유저가 명시적으로 '기기에서 삭제' 가능하고, 결과 화면에 그 고지를 띄운다.
//   - 슬롯은 단 2장(직전=before, 방금=after)만 유지. 새 스캔이 들어오면 회전한다.
//
// 모든 함수는 best-effort: IndexedDB가 없거나(테스트/구형) 실패해도 throw하지 않고 빈 값을
// 돌려준다 — 사진 비교는 보너스이지 스캔 파이프라인을 막는 게이트가 아니다.

const DB_NAME = "groompick-photos";
const STORE = "ba";
const KEY = "slots";

interface Slots {
  before: string | null; // data URL
  after: string | null; // data URL
}

const EMPTY: Slots = { before: null, after: null };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readSlots(): Promise<Slots> {
  try {
    const db = await openDb();
    return await new Promise<Slots>((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const g = tx.objectStore(STORE).get(KEY);
      g.onsuccess = () => resolve((g.result as Slots) ?? EMPTY);
      g.onerror = () => resolve(EMPTY);
    });
  } catch {
    return EMPTY;
  }
}

/** 방금 찍은 사진을 'after'로, 기존 'after'를 'before'로 회전 저장(기기에만). 성공 스캔에서만 호출. */
export async function rememberPhoto(dataUrl: string): Promise<void> {
  try {
    const cur = await readSlots();
    const next: Slots = { before: cur.after, after: dataUrl };
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(next, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* best-effort: 로컬 저장 실패는 스캔에 영향 없음 */
  }
}

/** 비포/애프터 두 장(없으면 null). 결과 화면이 읽어서 나란히 보여준다. */
export function getBeforeAfter(): Promise<Slots> {
  return readSlots();
}

/** 기기에서 사진 삭제(유저 요청 / 로그아웃 등). */
export async function clearLocalPhotos(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* no-op */
  }
}
