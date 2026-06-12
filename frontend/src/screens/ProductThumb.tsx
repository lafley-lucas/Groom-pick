// 제품 미리보기 썸네일(작업 5). image_url 이 있을 때만 렌더 — 없으면 null 을 돌려, 카드는 기존
// 텍스트 전용 레이아웃 그대로(백엔드가 image_url 을 아직 안 보내거나 제품에 이미지가 없을 때 graceful).
// 자가호스팅(/products/*.jpg)·외부 URL 모두 지원. 로드 실패 시 숨겨 깨진 이미지 아이콘을 막는다.
import { useState, type CSSProperties } from "react";

export default function ProductThumb({ src, size = 56 }: { src?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  const style: CSSProperties = {
    width: size,
    height: size,
    flexShrink: 0,
    borderRadius: "var(--nl-radius-sm)",
    objectFit: "cover",
    background: "var(--nl-surface-2)",
    border: "1px solid var(--nl-border)",
  };
  return (
    <img
      src={src}
      alt="" // 장식 — 제품명은 텍스트로 이미 전달
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={style}
    />
  );
}
