// 비포/애프터 사진 (기기에만 저장). 모든 '재촬영 결과' 화면에서 공용으로 쓴다.
// IndexedDB에서 직접 읽고(서버/라우터 state 0, #9), 직전·방금 2장이 다 있을 때만 렌더.
// 톤 비난 0(#4) — 전/후 나란히 보여줄 뿐 우열 안 매김. '기기에만 저장' 고지 + 삭제 버튼 필수.
import { useEffect, useState, type CSSProperties } from "react";
import { getBeforeAfter, clearLocalPhotos } from "../scan/localPhotos";

const fig: CSSProperties = { flex: 1, margin: 0, minWidth: 0 };
const cap: CSSProperties = { fontSize: 11, color: "var(--nl-text-muted)", textAlign: "center", marginTop: 4 };
const im: CSSProperties = {
  width: "100%",
  aspectRatio: "1 / 1",
  objectFit: "cover",
  borderRadius: "var(--nl-radius-sm)",
  border: "1px solid var(--nl-border)",
  display: "block",
};

export default function LocalBeforeAfter({ axisLabel }: { axisLabel?: string }) {
  const [photos, setPhotos] = useState<{ before: string | null; after: string | null }>({
    before: null,
    after: null,
  });
  useEffect(() => {
    getBeforeAfter().then(setPhotos).catch(() => {});
  }, []);

  if (!photos.before || !photos.after) return null;

  async function remove() {
    await clearLocalPhotos();
    setPhotos({ before: null, after: null });
  }

  return (
    <section style={{ marginTop: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
        {axisLabel ? `${axisLabel} 전 / 후` : "전 / 후"}
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <figure style={fig}>
          {/* alt 비움(A5). */}
          <img src={photos.before} alt="" style={im} />
          <figcaption style={cap}>전</figcaption>
        </figure>
        <figure style={fig}>
          <img src={photos.after} alt="" style={im} />
          <figcaption style={cap}>후</figcaption>
        </figure>
      </div>
      <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 8, lineHeight: 1.5 }}>
        이 사진은 <strong>이 기기에만</strong> 저장돼요. 서버엔 올라가지 않아요.{" "}
        <button
          type="button"
          onClick={remove}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--nl-accent)",
            fontSize: 11,
            cursor: "pointer",
            padding: 0,
            textDecoration: "underline",
            fontFamily: "inherit",
          }}
        >
          기기에서 삭제
        </button>
      </div>
    </section>
  );
}
