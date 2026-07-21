// Thin API client. Base URL is empty in dev (Vite proxies /api to the backend).
// No secrets ever live in frontend code (A4): the vision key stays server-side.
//
// #9 / A5: image base64 is sent only in the scan request body. It is NEVER console.log'd
// or placed in a thrown error message here.

import { getDeviceId } from "./device";

export interface HealthResponse {
  status: string;
}

export type EntryMode = "unsure" | "browse";
export type EntryPath = "selfie" | "intake";

export interface SessionResponse {
  entry_mode: EntryMode | null;
  entry_path: EntryPath | null;
}

export interface IntakeAnswers {
  q1_concern: "skin" | "eyebrow" | "sideburn_shave" | "unsure";
  q2_routine: "none" | "basic" | "some";
  q3_time: "1_2min" | "5min" | "10min_plus";
}

export interface IntakeResponse {
  id: string;
  inferred_axis: string;
  converted_to_selfie: boolean;
  bridge_copy_key: string;
  // 축-먼저 퍼널의 입구 (method|products|selfie). 레거시 q-경로면 null.
  entry_choice?: string | null;
}

// 축-먼저 퍼널(핸드오프 §3): 결과 축은 검증된 두 축만. 잠긴 축은 프론트에서 '준비중'이라 전송 안 됨.
export type Axis = "eyebrow" | "skin";
export type EntryChoice = "method" | "products" | "selfie";

// §9.1 branch identifiers — the server is authoritative; the client only renders.
export type ScanBranch =
  | "S-Reject"
  | "S-LowConf"
  | "S-First"
  | "S-Rescan-Valid"
  | "S-Rescan-Hold";

export type BandKey = "start" | "ongoing" | "well_groomed";

export interface AxisView {
  axis: string;
  score: number;
  band_label_key: BandKey;
  observations: string;
  quest: string;
}

// ⑥ before/after (C2). BAND LABELS + a coarse direction ONLY — there is deliberately no
// raw score field here (M5/§6.3: scores live only on /progress). A "down"/"same" direction
// is a neutral fact the UI reframes as "유지/보류" (#4 — never blamed).
export type Direction = "up" | "same" | "down";

export interface AxisDelta {
  axis: string;
  band_before: BandKey | null;
  band_after: BandKey | null;
  direction: Direction;
  improvement: boolean;
  // 재촬영 '관리 완료' 판정(애프터 관대/상대 기준: eyebrow>=65 / skin>=before-5). 변화 체감용.
  managed?: boolean;
}

export interface BeforeAfter {
  // C2: false => lighting/occlusion differed; do NOT claim a true before/after.
  comparable: boolean;
  any_improvement: boolean;
  any_managed?: boolean;
  axes: AxisDelta[];
}

export interface ScanResponse {
  branch: ScanBranch;
  // M5: when true the result screen must NOT headline the absolute score.
  suppress_score: boolean;
  prompt_version: string;
  model: string;
  is_face_visible: boolean;
  // null on S-Reject (#9: nothing was read).
  overall_score: number | null;
  overall_band_label_key: BandKey | null;
  overall_note: string;
  axes: AxisView[];
  // ⑥: present ONLY on S-Rescan-Valid; other branches omit the key (hence optional).
  before_after?: BeforeAfter;
  // ⑧: the opaque scan id, used only to anchor the (opt-in) share-card mint. No PII.
  scan_id: string;
  // 첫 스캔 여부 — 비로그인 첫 스캔이면 결과 전 로그인 게이트(분기 무관). 구 응답엔 부재(optional).
  is_first_scan?: boolean;
  // Phase 3 (피부 B-full §5/§7): face-visible 스캔에만 존재. 절대점수 없음(M5) — band 라벨 + 단계만.
  skin?: SkinPlan;
  // 눈썹 추천 제품(피부와 대칭): 매 face-visible 스캔에 동봉. 카탈로그 비면 빈 배열.
  eyebrow_products?: ProductCard[];
  // 눈썹 대안(T2/T3) — /picks '다른 추천템'에서만 노출. 비-face/구 응답이면 부재(optional).
  eyebrow_alternatives?: ProductCard[];
  // 퀘스트를 완료(done)한 축 코드들. 결과화면은 이 축엔 제품 대신 비포/애프터·관리상태만 보인다
  // (완료 안 한 축만 화장품 노출). 매 스캔에 동봉(빈 배열 가능).
  completed_axes?: string[];
}

// 피부 5단계 플랜 (핸드오프 §7). product는 카탈로그 투입(Phase 4) 전엔 null/[] (UI가 '추천 준비중'으로 처리).
export type SkinStepState = "recommend" | "owned" | "medical";

export interface SkinStep {
  category: string; // cleansing|toner|moisture|suncream|spot_bha
  order: number; // 1..N (루틴 순서)
  state: SkinStepState;
  time_of_day: "both" | "am" | "pm"; // 아침/저녁 칩
  product_primary: ProductCard | null;
  product_alt: ProductCard | null;
  rest: ProductCard[];
}

export interface SkinPlan {
  band: string; // "관리 필요" | "관리 됨"
  observations: string; // 엔진이 본 것 — 표시 전용(매핑 로직 미사용, §5.1). 절대점수 없음(M5).
  medical_routing: boolean;
  steps: SkinStep[];
}

// 트러블 자가보고(§5.5) — 진단 아님, 유저 본인 선택.
export type TroubleLevel = "none" | "mild" | "severe";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

function deviceHeaders(): Record<string, string> {
  return { "X-Device-Id": getDeviceId() };
}

// F2: a thrown scan failure that DID get an HTTP response carries the status so the caller
// can classify it (network vs engine). A5: the status + path only — never the request body.
export class HttpError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`request failed: ${path} ${status}`);
    this.name = "HttpError";
  }
}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...deviceHeaders() },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    // A5: surface only the HTTP status + path. Never include the request body (which may
    // be image base64 for the scan call) in the thrown message.
    throw new HttpError(path, res.status);
  }
  return (await res.json()) as T;
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch(`${BASE_URL}/api/health`);
  if (!res.ok) {
    throw new Error(`health check failed: ${res.status}`);
  }
  return (await res.json()) as HealthResponse;
}

export function postSession(
  entryMode: EntryMode,
  entryPath?: EntryPath,
): Promise<SessionResponse> {
  return postJson<SessionResponse>("/api/session", {
    entry_mode: entryMode,
    ...(entryPath ? { entry_path: entryPath } : {}),
  });
}

export function postIntake(answers: IntakeAnswers): Promise<IntakeResponse> {
  return postJson<IntakeResponse>("/api/intake", answers);
}

// 축-먼저 퍼널: 유저가 축(눈썹/피부)과 입구(방법/제품/셀피)를 직접 고른다. 잠긴 축은 전송하지 않는다.
export function postIntakeAxis(axis: Axis, entryChoice: EntryChoice): Promise<IntakeResponse> {
  return postJson<IntakeResponse>("/api/intake", { axis, entry_choice: entryChoice });
}

// 루틴 머지(§5.4): '이미 쓰는' 피부 단계 조회/저장. owned는 피부 카테고리 부분집합.
export function getSkinRoutine(): Promise<{ owned: string[] }> {
  return getJson<{ owned: string[] }>("/api/skin-routine");
}
export function postSkinRoutine(owned: string[]): Promise<{ owned: string[] }> {
  return postJson<{ owned: string[] }>("/api/skin-routine", { owned });
}

// --- 피부타입 자가 설문 (핸드오프 copy_skintype PART B) ----------------------

// 판정은 서버 권위(B3 결정론, 2차 LLM 금지 B2): 클라는 보기 코드 3개만 보내고 재계산하지 않는다.
// 진단 아님(#8) — 결과 카피는 "~에 가까워"가 계약.
export type SkinTypeCode = "dry" | "oily" | "combination" | "normal";
export type SensitiveFlag = "none" | "mild" | "strong";

export interface SkinTypeAnswers {
  q1: "A" | "B" | "C" | "D"; // 유분 baseline (무도포 30분)
  q2: "A" | "B" | "C"; // 당김·각질 (건성 강도)
  q3: "A" | "B" | "C"; // 민감 (별도 flag)
}

// 무사진 루틴 단계(CP-SKIN-4) — 스캔 skin.steps와 같은 카드 모양, 스팟 제외 4단계.
// 제품 정렬은 타입 가중(B5) 반영본. 카탈로그가 빈 카테고리는 product_* null(준비중 처리).
export interface SkinTypeStep {
  category: string; // cleansing|toner|moisture|suncream
  time_of_day: "both" | "am" | "pm";
  product_primary: ProductCard | null;
  product_alt: ProductCard | null;
  rest: ProductCard[];
}

// skin_type null = 설문 전(GET 전용 상태). POST 응답은 항상 non-null.
export interface SkinTypeResponse {
  skin_type: SkinTypeCode | null;
  sensitive_flag: SensitiveFlag | null;
  steps: SkinTypeStep[];
}

// --- 바우만 빠른 진단 (2026-06-16 spec) ---
// 보기 코드는 백엔드 BaumannRequest와 1:1 닫힌 집합. q1~q12만 서버로(그루밍은 sessionStorage).
export interface BaumannAnswers {
  q1: "whole_oily" | "tzone_only" | "neutral" | "dry";
  q2: "yes" | "no" | "unsure";
  q3: "often" | "some" | "none";
  q4: "often" | "some" | "none";
  q5: "often" | "some" | "none";
  q6: "yes" | "some" | "none";
  q7: "long" | "some" | "short";
  q8: "yes" | "mid" | "indoor";
  q9: "u20" | "30s" | "40s" | "50p";
  q10: "none" | "mild" | "severe";
  q11: "electric" | "wet" | "none";
  q12: "no_sticky" | "any" | "rich";
}

export interface ConcernBand {
  dim: string;
  label: string;
  level: "good" | "normal" | "watch";
  score: number;
}

export interface RoutineStep {
  slot_id: string;
  category: string;          // 표시 라벨: 클렌징/토너/보습/선크림/수분세럼
  time_of_day: "both" | "am" | "pm";
  product_primary: ProductCard | null;
  product_alt: ProductCard | null;
  rest: ProductCard[];
}

export interface SkinReport {
  baumann_type: string; // "OSPW"
  type_name: string;
  axes: Record<string, { pole: string; score: number; confidence: string }>;
  flags: { combination: boolean; dehydration: boolean };
  safety_gate: "none" | "mild" | "severe";
  concern_bands: ConcernBand[];
  effect_tags: string[];
  routine: { base: string[]; addons: string[]; steps: RoutineStep[] };
  confidence: "low" | "med" | "high";
}

export function postSkinReport(answers: BaumannAnswers): Promise<SkinReport> {
  return postJson<SkinReport>("/api/skin-report", answers);
}

export function getSkinReportType(): Promise<{ baumann_type: string | null }> {
  return getJson<{ baumann_type: string | null }>("/api/skin-report");
}

// --- 64문항 정밀 피부 유형 (2026-06-19 spec §3) + v2 리커트 확장(2026-07-22) ---
export interface InstrumentOption { id: string; label: string; }
export interface InstrumentQuestion {
  id: string;
  // v2: 게이트/프로필 문항은 axis가 없다(null).
  axis: string | string[] | null;
  order: number;
  text: string;
  options: InstrumentOption[];
  // v2 리커트 확장(F-3: 3요소 전부 렌더). v1 문항엔 없음.
  format?: "likert5" | "categorical";
  context?: string;
  statement?: string;
  anchors?: Record<string, string>;
}
export interface InstrumentAxisLabel { name: string; first_label: string; second_label: string; }
export interface Instrument {
  id: string;
  title: string;
  axes: Record<string, InstrumentAxisLabel>;
  questions: InstrumentQuestion[];
  scale_labels?: Record<string, string>;
}

export interface AxisResult {
  axis_name: string; first_label: string; second_label: string;
  pole: string; sum: number; strength_band: string; strength_label: string;
}
export interface ResultCopy {
  headline: string;
  tips: string[];
}
export interface SkinReportFull {
  instrument_id: string;
  type_code: string;
  nickname: string;
  result_copy: ResultCopy;
  axes: Record<string, AxisResult>;
  routing: { base: string; addons: string[] };
  effect_tags: string[];
  care_directions: string[];
  products: ProductCard[];
  disclaimer: string;
  confidence: string;
  safety_gate: string;
  // v2: 12문항 트랙이면 true — "간단 체크 기반 추정" 배지(F-4).
  estimate?: boolean;
}

export function getInstrument(id: string): Promise<Instrument> {
  return getJson<Instrument>(`/api/instrument/${id}`);
}
// 채점은 서버 권위 — 클라는 {question_id, option_id}만 보낸다.
export function postSkinReportFull(
  answers: { question_id: string; option_id: string }[],
): Promise<SkinReportFull> {
  return postJson<SkinReportFull>("/api/skin-report-full", {
    instrument_id: "baumann_male_64",
    answers,
  });
}

// --- v2 리커트 제출(투트랙 공통, 핸드오프 §5) --------------------------------
// 리커트는 raw value(1~5)만, 선지형은 option_id만 — 역채점 반전 금지(F-2), 서버가 전부.
export type V2InstrumentId = "quick_male_12_v2" | "baumann_male_64_v2";
export interface V2Answer { question_id: string; value?: number; option_id?: string; }

export function postSkinReportV2(
  instrumentId: V2InstrumentId,
  answers: V2Answer[],
  durationSec?: number,
): Promise<SkinReportFull> {
  return postJson<SkinReportFull>("/api/skin-report-full", {
    instrument_id: instrumentId,
    answers,
    ...(durationSec != null ? { meta: { duration_sec: Math.round(durationSec) } } : {}),
  });
}

// 타입 리포트 마이크로 피드백(§B-3-9) — bool + instrument_id만(자유 텍스트 0).
export function postReportFeedback(instrumentId: string, helpful: boolean): Promise<{ ok: boolean }> {
  return postJson<{ ok: boolean }>("/api/report-feedback", {
    instrument_id: instrumentId,
    helpful,
  });
}

export function postSkinType(answers: SkinTypeAnswers): Promise<SkinTypeResponse> {
  return postJson<SkinTypeResponse>("/api/skin-type", answers);
}

// 저장된 타입 재조회(결과 재진입·MBTI 모먼트). read-only — 유저 행을 만들지 않는다.
export function getSkinType(): Promise<SkinTypeResponse> {
  return getJson<SkinTypeResponse>("/api/skin-type");
}

export function postConvert(intakeId: string): Promise<{ id: string; converted_to_selfie: boolean }> {
  return postJson(`/api/intake/${intakeId}/convert`, {});
}

// F2: optional opts.signal lets the caller abort the in-flight scan (20s timeout). The
// existing two-arg call sites stay unchanged (opts is optional, no signal = no abort).
export function postScan(
  base64: string,
  mediaType: string,
  opts?: {
    intakeId?: string;
    troubleSelfReport?: TroubleLevel;
    signal?: AbortSignal;
    captchaToken?: string;
  },
): Promise<ScanResponse> {
  // #9/A5: the base64 lives in the request body only; it is never logged here, and the
  // thrown error in postJson carries only the HTTP status + path (never the body).
  // trouble_self_report(§5.5)는 자가보고 — 엔진엔 안 가고 서버 map_skin_steps 입력으로만 쓰임.
  // G3: captcha_token은 Cloudflare Turnstile 토큰(정식 오픈). 백엔드 verify_captcha가 body의
  // captcha_token을 읽어 siteverify로 검증한다. dev(noop)에선 토큰 없이도 통과 — 그래서 optional.
  return postJson<ScanResponse>(
    "/api/scan",
    {
      image: base64,
      media_type: mediaType,
      ...(opts?.intakeId ? { intake_id: opts.intakeId } : {}),
      ...(opts?.troubleSelfReport ? { trouble_self_report: opts.troubleSelfReport } : {}),
      ...(opts?.captchaToken ? { captcha_token: opts.captchaToken } : {}),
    },
    opts?.signal,
  );
}

// F2.4 error taxonomy. is_face_visible:false is NOT here — the server returns it as the
// S-Reject branch (a 200), so it never throws and is handled by /result -> Reject.tsx.
// The three things that actually throw out of a scan:
//   - timeout : our 20s AbortController fired (handled by the caller, before classifyError)
//   - network : fetch itself rejected (no HTTP response — offline, DNS, CORS, connection drop)
//   - engine  : the backend answered with a non-2xx status. The engine hard failures
//               (VisionCallError/ResponseParseError/SchemaValidationError) all map to 502 in
//               backend/app/main.py; size/media/guard rejects (400/403/413/429/503) also land
//               here. All are "the server couldn't give us a result" -> retake.
// 원인별 분기(F2.4 확장). 같은 "다시 찍기"로 뭉뚱그리면 한도 초과 사용자가 재시도 악순환에 빠져
// 이탈하므로, HTTP 상태로 원인을 구분해 다른 안내/CTA를 준다.
//   rate_limited(429) = 하루 한도 초과 → 홈으로(재시도 무의미)
//   overloaded(503)   = 일시 과부하/비용캡 → 잠시 후 재시도
//   too_big(413/400)  = 사진 크기/형식 → 다른 사진
//   engine(502 등)    = 분석 실패 → 다시 찍기 / network / timeout
export type ScanErrorKind =
  | "network"
  | "engine"
  | "timeout"
  | "rate_limited"
  | "overloaded"
  | "too_big";

// Classify a thrown scan error WITHOUT ever touching the request body (A5). An HttpError carries
// the server status so we can tell "한도 초과"(429) from "과부하"(503) from a real engine fail.
// Anything that isn't an HttpError is a fetch reject (network). The caller resolves the timeout
// case from the abort signal BEFORE calling this.
export function classifyError(e: unknown): ScanErrorKind {
  if (e instanceof HttpError) {
    if (e.status === 429) return "rate_limited";
    if (e.status === 503) return "overloaded";
    if (e.status === 413 || e.status === 400) return "too_big";
    return "engine";
  }
  return "network";
}

// --- Quest (⑤) -------------------------------------------------------------

export interface GuideStep {
  step_no: number;
  title: string;
  body: string;
}

export interface ProductCard {
  id: string;
  name: string;
  category: string;
  // v2.1: display price ("₩900"). nullable when a product has no listed price.
  price_band: string | null;
  source_url: string | null;
  vendor?: string | null; // 판매처 표시용
  edu_note: string | null;
  is_starter: boolean;
  // 제품 미리보기 썸네일(자가호스팅 /products/*.jpg 또는 외부 URL). 백엔드가 보내기 전/없는 제품은
  // undefined → 카드가 썸네일 없이 기존 텍스트 레이아웃으로 그려진다(graceful).
  image_url?: string | null;
  brand?: string | null;
  ingredients?: string | null;
}

export interface Quest {
  id: string;
  type: string;
  status: string;
  axis: string | null;
  // M5/§6.3: no score on the quest screen; band_label_key is always null here.
  band_label_key: string | null;
  guide_steps: GuideStep[];
  products: ProductCard[];
}

export interface LockedAxis {
  axis: string;
  display_name: string;
  // true면 이미 완료한 축 — UI는 🔒(잠금) 대신 '완료 ✓'로 표시한다.
  completed?: boolean;
}

export interface CurrentQuestResponse {
  quest: Quest | null;
  locked_axes: LockedAxis[];
  // 눈썹·피부를 모두 완료하면 다음 출시예정(잠금) 축을 '오늘의 퀘스트'(출시 알림 받기)로 띄운다.
  // 활성 퀘스트가 있으면 null. v0의 다음 축은 털정리(shave).
  next_locked?: { axis: string; display_name: string } | null;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, { headers: deviceHeaders() });
  if (!res.ok) {
    throw new Error(`request failed: ${path} ${res.status}`);
  }
  return (await res.json()) as T;
}

export function getCurrentQuest(): Promise<CurrentQuestResponse> {
  return getJson<CurrentQuestResponse>("/api/quest/current");
}

// A specific axis's canonical how-to guide — independent of the user's single open quest.
// Used by the result '가이드 보기' link and the pickup '응, 왔어' flow so an eyebrow guide is
// always the eyebrow guide (never the current quest's axis). No score (M5).
export interface AxisGuideResponse {
  axis: string;
  title: string;
  guide_steps: GuideStep[];
}

export function getAxisGuide(axis: string): Promise<AxisGuideResponse> {
  return getJson<AxisGuideResponse>(`/api/guide?axis=${encodeURIComponent(axis)}`);
}

// F4.4: register interest in a LOCKED axis's launch (the "출시되면 알림 받기" demand signal).
// `axis` must be a notifiable (unvalidated) axis — shave/sideburn — else the server 400s. The
// device header is the only identity; idempotent per (device, axis), so a re-tap just returns
// already_requested=true. A5: the body is empty — only the opaque device id (header) is sent.
export type NotifiableAxis = "shave" | "sideburn";

export function postAxisNotify(
  axis: NotifiableAxis,
): Promise<{ axis: string; already_requested: boolean }> {
  return postJson<{ axis: string; already_requested: boolean }>(
    `/api/axis/${axis}/notify`,
    {},
  );
}

export interface CompleteQuestResponse {
  quest_id: string;
  status: string;
  // ⑦ XP 토스트용: 실제 완료 전환에만 +50, 재완료는 0.
  xp_awarded: number;
  total_xp: number;
  // ⑦ level-up surfacing (§6.2 진급 의식). leveled_up gates the positive 진급 card.
  level: number;
  level_name: string;
  leveled_up: boolean;
}

export function completeQuest(questId: string): Promise<CompleteQuestResponse> {
  return postJson<CompleteQuestResponse>(`/api/quest/${questId}/complete`, {});
}

// --- 구매->재방문 픽업 루프 (핸드오프 v2.1 §6, CP-9) ------------------------

// 닫힌 집합(서버가 authoritative). link_clicked는 '구매하러 가기' 클릭 시 fire-and-forget,
// purchase/delivery_confirmed는 픽업 카드에서, skipped는 조용한 이탈.
export type ProductActionKind =
  | "link_clicked"
  | "purchase_confirmed"
  | "delivery_confirmed"
  | "skipped";

export type PickupStage = "purchase" | "delivery";

// 홈 상단 재방문 픽업 카드(§6.2). 카피는 stage로 프론트에서 조립 — 서버는 최소 정보만.
export interface PickupCard {
  product_id: string;
  product_name: string;
  axis: string; // eyebrow | skin
  stage: PickupStage; // purchase("주문했어?") | delivery("배송 왔어?")
  confirm_action: "purchase_confirmed" | "delivery_confirmed";
}

// 구매 루프 한 이벤트 적재 결과. 구매/배송 확인이 '신규'면 xp_awarded>0 (XP 토스트용, 핸드오프 §8).
export interface ProductActionResponse {
  recorded: string;
  product_id: string;
  xp_awarded: number;
  total_xp: number;
  level: number;
  level_name: string;
  leveled_up: boolean;
}

// 구매 루프 한 이벤트 적재(멱등). A5: 이미지/점수/PII 0 — 불투명 id + 닫힌 집합 문자열만.
export function postProductAction(input: {
  productId: string;
  action: ProductActionKind;
  axis: string;
  scanId?: string;
  // 설문 결과 화면발 클릭 귀속(CP-8: 12 vs 64 전환 분리 측정).
  instrumentId?: string;
}): Promise<ProductActionResponse> {
  return postJson("/api/product-action", {
    product_id: input.productId,
    action: input.action,
    axis: input.axis,
    ...(input.scanId ? { scan_id: input.scanId } : {}),
    ...(input.instrumentId ? { instrument_id: input.instrumentId } : {}),
  });
}

// 홈 진입 시 픽업 카드 1개(없으면 null). 읽기 전용(유저 행 생성 안 함).
export function getHomePickup(): Promise<{ card: PickupCard | null }> {
  return getJson<{ card: PickupCard | null }>("/api/home-pickup");
}

// --- ⑦ Fun mechanics (§6.2/§6.3, M3) ---------------------------------------

// CHECKIN_TYPES mirror of the server's closed set (the server is authoritative; this is just
// for the UI buttons). NO score/appearance data flows through this route.
export type CheckinType = "wash" | "toner" | "moisturizer" | "sunscreen" | "trim";
export const CHECKIN_TYPES: CheckinType[] = [
  "wash",
  "toner",
  "moisturizer",
  "sunscreen",
  "trim",
];

// #9/A5: a card is an opaque code + timestamp — never an image or PII.
export interface CollectionCard {
  code: string;
  earned_at: string;
}

// D4: period_key is a deterministic bucket (e.g. "streak:7"), never an RNG value.
export interface RewardEntry {
  kind: string;
  period_key: string;
  awarded_at: string;
}

export interface CheckinResponse {
  xp_awarded: number;
  total_xp: number;
  streak_days: number;
  level: number;
  level_name: string;
  leveled_up: boolean;
  // a same-day repeat of a type -> true (success, not an error; 0 XP).
  already_done_today: boolean;
  new_cards: CollectionCard[];
  new_rewards: RewardEntry[];
}

export interface ProgressResponse {
  level: number;
  level_name: string;
  total_xp: number;
  // XP 바(핸드오프 §8): 현재 레벨 내 진척 / 레벨 폭.
  xp_into_level: number;
  xp_per_level: number;
  // §6.3: the absolute groomed-state score — present ONLY on this surface.
  total_score: number;
  streak_days: number;
  collection: CollectionCard[];
  rewards: RewardEntry[];
  all_card_codes: string[];
}

export function postCheckin(type: CheckinType): Promise<CheckinResponse> {
  return postJson<CheckinResponse>("/api/checkin", { type });
}

export function getProgress(): Promise<ProgressResponse> {
  return getJson<ProgressResponse>("/api/progress");
}

// --- ⑧ Share card (§6.3/§10 step 8, B5) ------------------------------------

// The verified card payload. M5/§6.3: band-label deltas + level + date ONLY — there is
// deliberately NO score field on this type. The server signs it (B5); a tampered/forged
// token is rejected server-side (the GET below 404s), so the client only ever sees a
// verified card. #6: this is the user's OWN improvement, never a comparison to anyone else.
export interface ShareAxisDelta {
  axis: string;
  band_before: BandKey | null;
  band_after: BandKey | null;
  direction: Direction;
  improvement: boolean;
}

export interface ShareCardPayload {
  kind: "before_after";
  issued_at: string; // ISO date
  level: number;
  level_name: string;
  comparable: boolean;
  axes: ShareAxisDelta[];
}

export interface ShareCardResponse {
  token: string;
  card: ShareCardPayload;
}

// Mint a card from a scan the caller owns. 422 no_improvement_to_share when there is no real
// comparable improvement (개선 자랑만) — the caller treats a thrown error as "nothing to share".
export function createShareCard(scanId: string): Promise<ShareCardResponse> {
  return postJson<ShareCardResponse>("/api/share", { scan_id: scanId });
}

// Public read (no device header needed — a shared card is viewed by others). The server
// re-verifies the HMAC (B5); a forged/tampered token 404s, surfaced here as a thrown error.
export function getShareCard(token: string): Promise<{ card: ShareCardPayload }> {
  return getJson<{ card: ShareCardPayload }>(`/api/share/${encodeURIComponent(token)}`);
}

// --- ⑨ Retention / fun / education logging --------------------------------

// C1: felt_score_ok and felt_obs_ok are TWO SEPARATE signals — the type keeps them as two
// independent optional booleans so the UI can post either one alone (partial feedback). This
// feedback rates OUR analysis accuracy, never the user's appearance (#1/#3).
export interface FeltFeedback {
  felt_score_ok?: boolean;
  felt_obs_ok?: boolean;
}

export interface FeedbackResponse {
  scan_id: string;
  felt_score_ok: boolean | null;
  felt_obs_ok: boolean | null;
}

// Post one felt-accuracy answer (C1). A5: the body holds only the opaque scan id + a boolean,
// and postJson never logs the body. 404 if the scan isn't owned (surfaced as a thrown error).
export function postFeedback(scanId: string, feedback: FeltFeedback): Promise<FeedbackResponse> {
  return postJson<FeedbackResponse>("/api/feedback", { scan_id: scanId, ...feedback });
}

// Gate-④ instrumentation: stamp the FIRST view of a quest's inline how-to guide. Idempotent
// server-side (first view wins). Fire-and-forget at the call site; errors are swallowed (A5).
export function markGuideViewed(questId: string): Promise<{ guide_viewed: boolean }> {
  return postJson<{ guide_viewed: boolean }>(`/api/quest/${questId}/guide-viewed`, {});
}

// M1 / D7 "재미있다" signal: a single bounded 0–10 rating. Out-of-range -> 400 (server). #6:
// this is a self-report of fun, never a comparison to anyone else.
export function postNps(rating: number): Promise<{ ok: boolean }> {
  return postJson<{ ok: boolean }>("/api/nps", { rating });
}

// --- 카카오 로그인 계정 연결 (Phase 2, Supabase Auth) -----------------------

// 카카오(Supabase) 로그인 후 access_token으로 이 기기 유저를 계정에 연결. 닉네임은 표시용(서버는
// 불투명 user id만 영속). A5: access_token 은 헤더가 아니라 본문으로 보내며 postJson이 본문을 로깅 안 함.
export interface AuthLinkResponse {
  linked: boolean;
  nickname: string | null;
  avatar_url: string | null;
}

export function postAuthLink(accessToken: string): Promise<AuthLinkResponse> {
  return postJson<AuthLinkResponse>("/api/auth/link", { access_token: accessToken });
}
