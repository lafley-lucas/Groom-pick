// Capture (§9-A.1 step 2-A) + F1 in-app camera. Two entry paths — camera (default) and album
// (file) — converge on ONE analysis pipeline.
//
// Flow (both paths): get base64 -> B4 client guard (single image, media-type, decode,
// min-resolution, downscale) -> (camera path) client liveness pre-check (0/2+ faces -> retake)
// -> navigate /analyzing -> postScan -> navigate /result with the server's branch. The SERVER
// is authoritative on the result branch (§9.1); this screen never inspects scores to decide one.
//
// #9 / A5: the base64 (from file OR camera) is passed to postScan only; it is never
// console.log'd, never retained in state, and the caught error never carries the image.
// #10: face-only copy is shown; nothing below the neck is requested or analyzed.
// B4 liveness is a FAST UX cutoff — the engine's is_face_visible is the real defense, so we
// do not over-claim. If the detector isn't ready we skip it and let the server judge.
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { classifyError, postScan, type ScanErrorKind, type TroubleLevel } from "../api";
import { useFaceLandmarker } from "../camera/useFaceLandmarker";
import { copy } from "../copy";
import { processSelfieBase64, processSelfieFile } from "../imageGuard";
import { setCapturedImage } from "../scan/capturedImage";
import { rememberPhoto } from "../scan/localPhotos";
import { Body, ChoiceCard, Head, Kicker, Notice, Screen } from "../ui";
import CameraCapture, { type CameraErrorKind } from "./CameraCapture";
import TurnstileWidget, { turnstileEnabled } from "./TurnstileWidget";

type Mode = "choose" | "camera";

export default function Capture() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("choose");
  const [busy, setBusy] = useState(false);
  // G3: Turnstile 토큰(정식 오픈). 위젯이 발급하면 채워진다. 비활성(개발/noop)이면 항상 null이고
  // 스캔 body에 captcha_token이 안 실린다 → 백엔드 noop이 통과. 활성일 때만 캡처 게이팅에 쓴다.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [errKey, setErrKey] = useState<keyof typeof copy.guardReject | null>(null);
  const [livenessKey, setLivenessKey] = useState<keyof typeof copy.liveness | null>(null);
  // 카메라가 안 열려 앨범으로 폴백한 '이유'를 사용자에게 보여준다(이전엔 조용히 폴백해 '안 열림'처럼 보였음).
  const [camNotice, setCamNotice] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  // F4: the intake path forwards its intake id here via router state. The selfie-only path
  // arrives with no state -> intakeId stays undefined and the scan routes the default (eyebrow)
  // first quest, exactly as before. Read once; it's stable for this screen.
  const navState = location.state as
    | { intakeId?: string; troubleSelfReport?: TroubleLevel; checkAxis?: string }
    | null;
  const intakeId = navState?.intakeId;
  // v2.1 §5.5: 피부 트랙이면 직전 /trouble 화면이 자가보고를 state로 넘긴다(이미지 아님 → #9 안전).
  const troubleSelfReport = navState?.troubleSelfReport;
  // #3: 퀘스트 완료 직후 '관리한 축 확인' 재촬영이면 그 축 코드가 넘어온다. 결과화면이 이 축에서만
  // before/after를 띄운다(관리 안 한 축엔 안 뜸). 그 외 경로(첫 스캔/일반 재촬영)는 undefined.
  const checkAxis = navState?.checkAxis;
  const { status: detectorStatus, countFaces } = useFaceLandmarker();

  function resetNotices() {
    setErrKey(null);
    setLivenessKey(null);
    setCamNotice(null);
  }

  // Shared tail for BOTH paths: guarded base64 -> analyze -> route on the server's branch.
  //
  // F2: the engine call is wrapped with an AbortController. An 8s timer flips the analyzing
  // screen into its "taking a bit longer" slow state (re-navigate with state.slow=true); a 20s
  // timer aborts the request -> timeout error. On any failure we route to /scan-error with the
  // CLASSIFIED kind (network / engine / timeout) — never a dead end (§9-A), recovery is a fresh
  // capture (#9: the image is already discarded, so we can't retry the same bytes).
  //
  // #9/A5: `base64` is passed ONLY into postScan's request body. It is never logged, never put
  // on router state, and the caught error never carries it — we classify by abort/HttpError
  // shape and pass only the resulting kind string forward.
  async function analyze(base64: string, mediaType: string) {
    // F3.4: stash the captured bytes in pure RAM (NOT router state/storage — #9) so the opt-in
    // FaceMarkerOverlay can draw region markers on this exact photo later. This is a side-effect
    // only — it never feeds the analysis call, and if it were skipped the scan is unaffected. The
    // overlay reads it once (and nulls it) and clears on unmount; A5: the value is never logged.
    setCapturedImage(base64);

    // §9.3: show the staged "analyzing" interstitial while the engine reads.
    navigate("/analyzing", { state: { slow: false } });

    const controller = new AbortController();
    // 8s: nudge the analyzing screen into its calm "taking longer" state (no error yet).
    const slowTimer = setTimeout(() => {
      navigate("/analyzing", { state: { slow: true }, replace: true });
    }, 8000);
    // 20s: give up and abort the in-flight request -> classified as a timeout below.
    const killTimer = setTimeout(() => controller.abort(), 20000);

    try {
      // F4: pass the (optional) intakeId so the server routes the first quest to the stated
      // concern. Both the camera and album paths reach this one tail, so both forward it.
      const scan = await postScan(base64, mediaType, {
        signal: controller.signal,
        ...(intakeId ? { intakeId } : {}),
        ...(troubleSelfReport ? { troubleSelfReport } : {}),
        // G3: 토큰이 있으면 함께 보낸다(활성일 때만 존재). 없으면 키 자체가 빠진다.
        ...(captchaToken ? { captchaToken } : {}),
      });
      // 비포/애프터용으로 '기기에만' 사진 보관(성공 스캔에서만 회전). 서버 전송 0, router state 0(#9).
      // 실패해도 무시 — 사진 비교는 보너스. 결과 화면이 IndexedDB에서 직접 읽는다.
      await rememberPhoto(`data:${mediaType};base64,${base64}`);
      // The SERVER's branch is authoritative; /result renders whichever screen it names.
      // #3: checkAxis를 함께 전달 — 결과화면이 '관리한 축'에서만 before/after를 띄우게.
      navigate("/result", { state: { scan, checkAxis } });
    } catch (e) {
      // A5: classify WITHOUT touching the image. An aborted signal => our 20s timeout; an
      // HttpError => the backend answered non-2xx (engine/server); anything else => network.
      const kind: ScanErrorKind = controller.signal.aborted ? "timeout" : classifyError(e);
      navigate("/scan-error", { state: { kind }, replace: true });
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(killTimer);
      setBusy(false);
      // base64 falls out of scope here; it is never retained in component state (#9/A5).
    }
  }

  // ALBUM path: <input type=file> -> file guard -> analyze.
  async function onFiles(files: FileList | null) {
    resetNotices();
    setBusy(true);

    const processed = await processSelfieFile(files);
    if (!processed.ok) {
      setErrKey(processed.reason);
      setBusy(false);
      return;
    }
    await analyze(processed.base64, processed.mediaType);
  }

  // CAMERA path: captured base64 -> SAME guard as the file path -> liveness pre-check -> analyze.
  async function onCameraCapture(base64: string, mediaType: "image/jpeg") {
    resetNotices();
    setMode("choose"); // CameraCapture already stopped its stream before calling us.
    setBusy(true);

    const processed = await processSelfieBase64(base64, mediaType);
    if (!processed.ok) {
      setErrKey(processed.reason);
      setBusy(false);
      return;
    }

    // B4 liveness pre-check — only when the detector is actually ready (graceful otherwise: the
    // server's is_face_visible is the real defense). This is a quick UX cutoff, not a verdict.
    if (detectorStatus === "ready") {
      const faces = await countFacesFromBase64(processed.base64, processed.mediaType, countFaces);
      if (faces === 0) {
        setLivenessKey("noFace");
        setBusy(false);
        return;
      }
      if (faces >= 2) {
        setLivenessKey("multiFace");
        setBusy(false);
        return;
      }
    }

    await analyze(processed.base64, processed.mediaType);
  }

  function onCameraError(kind: CameraErrorKind) {
    // A5: we surface only fixed, non-image copy (never the raw error). The fallback (file path)
    // is wired separately; here we tell the user WHY the camera couldn't open so the auto-switch
    // to album isn't a silent, confusing "카메라가 안 열림".
    setLivenessKey(null);
    setErrKey(null);
    const msg =
      kind === "insecure_context"
        ? copy.camera.insecure
        : kind === "no_device"
          ? copy.camera.noDevice
          : copy.camera.permissionDenied; // permission_denied / unknown
    setCamNotice(msg);
  }

  function fallbackToFile() {
    setMode("choose");
    inputRef.current?.click();
  }

  return (
    <Screen>
      <Kicker>셀카</Kicker>
      {/* 카메라 모드에선 헤드라인·소개문구를 접는다 — 라이브 카메라+촬영 버튼이 스크롤 없이 한 화면에
          들어오도록 위쪽 chrome 을 최소화(선택 화면에서만 노출). */}
      {mode === "choose" && (
        <>
          <Head>{copy.capture.head}</Head>
          <Body>{copy.capture.reassure}</Body>
        </>
      )}

      {/* 눈썹 정확도 팁: 앞머리 올리고 이마/눈썹 노출. 카메라 모드에선 이 팁 바로 아래에서 라이브
          카메라가 켜진다(아래 mode === "camera" 분기). #10 face-only 하드라인은 라이브 카메라
          화면(CameraCapture)에 그대로 노출되므로 선택 화면에서는 생략한다. */}
      <Notice>{copy.capture.foreheadTip}</Notice>

      {/* Hidden file input shared by the album choice and the camera fallback.
          NOTE: capture 속성을 두지 않는다 — capture="user"가 있으면 모바일이 '앨범에서 고르기'에서
          파일 선택창 대신 (전면)카메라를 강제로 띄운다. 없으면 네이티브 선택창(사진 보관함 + 사진 찍기)이
          떠 앨범 선택이 정상 작동하고, 카메라 폴백도 그 선택창에서 촬영할 수 있다. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: "none" }}
        onChange={(e) => onFiles(e.target.files)}
      />

      {errKey && <Notice tone="warn">{copy.guardReject[errKey]}</Notice>}
      {livenessKey && <Notice tone="warn">{copy.liveness[livenessKey]}</Notice>}
      {camNotice && <Notice tone="warn">{camNotice}</Notice>}

      {/* G3: Turnstile 위젯. 사이트키 없으면 아무것도 안 그린다(개발 no-op). 토큰을 받으면 게이팅 해제.
          카메라 모드에선 hidden — 토큰은 이미 받은 뒤라(입구에서 게이팅) 위젯 박스가 촬영 버튼만
          밀어낸다. display:none 으로 공간만 회수하고 위젯은 살려 둔다(토큰 자동 갱신 유지). */}
      <TurnstileWidget onToken={setCaptchaToken} hidden={mode === "camera"} />
      {/* 활성인데 아직 토큰 전이면 잠깐 안내(보통 1초 내). 버튼은 아래에서 비활성화된다. */}
      {turnstileEnabled && !captchaToken && mode === "choose" && (
        <Notice>잠깐, 보안 확인 중이에요…</Notice>
      )}

      {mode === "camera" ? (
        <CameraCapture
          onCapture={onCameraCapture}
          onError={onCameraError}
          onFallbackToFile={fallbackToFile}
        />
      ) : (
        <>
          {/* Camera is the default (primary); album is the secondary path. */}
          {/* G3: 캡차 활성일 때 토큰이 올 때까지 입구를 잠가 403(캡차 미통과) 막다른 길을 예방한다. */}
          <ChoiceCard
            title={copy.captureChoice.cameraTitle}
            sub={copy.captureChoice.cameraSub}
            emphasis
            disabled={busy || (turnstileEnabled && !captchaToken)}
            onClick={() => {
              resetNotices();
              setMode("camera");
            }}
          />
          <ChoiceCard
            title={copy.captureChoice.albumTitle}
            sub={copy.captureChoice.albumSub}
            disabled={busy || (turnstileEnabled && !captchaToken)}
            onClick={() => {
              resetNotices();
              inputRef.current?.click();
            }}
          />
        </>
      )}
    </Screen>
  );
}

// Decode a guarded base64 into an <img> and run the shared MediaPipe countFaces on it. Returns
// a face count (0 / 1 / 2+). On any decode hiccup we return 1 ("let it through") so a decode
// quirk never blocks a real selfie — the server's is_face_visible remains the real defense.
// #9/A5: the <img> is function-scoped and never logged/stored.
async function countFacesFromBase64(
  base64: string,
  mediaType: string,
  countFaces: (img: HTMLImageElement) => number,
): Promise<number> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode_failed"));
      el.src = `data:${mediaType};base64,${base64}`;
    });
    return countFaces(img);
  } catch {
    return 1; // graceful: don't block on a decode quirk; let the server judge.
  }
}
