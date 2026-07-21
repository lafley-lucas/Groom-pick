// /guide/:axis — a SPECIFIC axis's usage guide (눈썹/피부), fetched BY AXIS so it never shows
// the wrong axis. Unlike /quest (which renders the single current open quest, M5), this reads
// the canonical first-party guide for the requested axis. Reached from:
//   - the result '가이드 보기' link (always the eyebrow guide — #3 bug fix), and
//   - the pickup '응, 왔어' flow (the received product's axis guide — #4).
// No score anywhere (M5/§6.3). After reading the steps the user continues to 재촬영(전/후 기록).
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Screen, Head, Body, Kicker, PrimaryButton, LinkButton } from "../ui";
import { getAxisGuide, type AxisGuideResponse } from "../api";
import { PHOTO_ENABLED } from "../config/photo";

const AXIS_LABEL: Record<string, string> = { eyebrow: "눈썹", skin: "피부" };

export default function GuideView() {
  const nav = useNavigate();
  const { axis = "" } = useParams();
  const [guide, setGuide] = useState<AxisGuideResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    getAxisGuide(axis)
      .then((g) => live && setGuide(g))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [axis]);

  // 가이드를 못 불러와도 막다른 길 ❌ — 바로 오늘 할 관리(재촬영)로 이어갈 수 있게 한다(§9-A).
  if (failed) {
    return (
      <Screen>
        <Head>가이드를 잠깐 못 불러왔어요</Head>
        <Body>바로 오늘 할 관리로 이어가도 괜찮아요.</Body>
        <PrimaryButton
          onClick={() =>
            PHOTO_ENABLED ? nav("/capture", { state: { checkAxis: axis } }) : nav("/routine")
          }
        >
          오늘 할 관리로
        </PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (!guide) {
    return (
      <Screen>
        <Body>가이드를 불러오는 중이에요…</Body>
      </Screen>
    );
  }

  return (
    <Screen>
      <Kicker>{AXIS_LABEL[axis] ? `${AXIS_LABEL[axis]} 사용법` : "사용법"}</Kicker>
      <Head>{guide.title}</Head>
      <Body>받은 제품, 이 순서대로 써보면 돼.</Body>

      <ol style={{ margin: "20px 0 0", paddingLeft: 20 }}>
        {guide.guide_steps.map((st) => (
          <li key={st.step_no} style={{ marginBottom: 14 }}>
            <div style={{ fontWeight: 600 }}>{st.title}</div>
            <div style={{ fontSize: 14, color: "var(--nl-text-secondary)", marginTop: 2 }}>
              {st.body}
            </div>
          </li>
        ))}
      </ol>

      {/* 사용법을 본 뒤 → 관리 전/후 기록(재촬영). checkAxis로 결과화면이 그 축 비포/애프터를 띄운다(#3).
          사진 off(F-6): 재촬영 대신 루틴으로 잇는다(막다른 길 방지). */}
      <PrimaryButton
        onClick={() =>
          PHOTO_ENABLED ? nav("/capture", { state: { checkAxis: axis } }) : nav("/routine")
        }
      >
        오늘 할 관리로
      </PrimaryButton>
      <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
    </Screen>
  );
}
