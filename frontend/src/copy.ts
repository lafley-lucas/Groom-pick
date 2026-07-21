// Centralized UI copy for STAGE 2 step ③ onboarding + capture.
//
// v0 placeholder — 검토/교체 대상. (Tone is load-bearing: additive, non-judgmental,
// never an appearance/looks rating. Do NOT reword without re-checking constraints
// #1 외모평가 금지 / #3 골격 평가 금지 / #10 목 아래 금지.)
//
// All strings live here (no hardcoded copy scattered in components) so the tone can be
// reviewed in one place and swapped before beta.

export const copy = {
  // 사진 미저장 안내 (#9/A5) — 사용자 불안 해소. "얼굴 데이터가 남을까봐" 망설이는 순간,
  // 결정 직전 표면(홈 CTA·카메라 라이브)에서 인라인으로 노출. 사실 근거: 이미지는 분석 직후
  // 메모리에서 폐기되고 DB(image_ref=NULL)·스토리지·로그 어디에도 저장되지 않는다.
  // 톤: 안심 위주, 과장 없음. 절대 "절대 100%" 같은 과대선언은 하지 않는다.
  privacy: {
    noStore: "사진은 분석 직후 바로 삭제돼요. 서버에 저장하지 않아요.",
  },

  // 인트로/스플래시(디자인 리프레시) — 첫 방문 브랜드 모먼트. 텍스트 최소(레퍼런스 패턴):
  // 키커 + 헤드라인 + CTA 셋이 전부. #1 외모평가 금지 톤 유지 — '관리'를 말하지 외모를 평가하지 않는다.
  intro: {
    kicker: "GROOMING, PICKED",
    headline: "오늘 할 관리만\n딱 골라드려요.",
    sub: "셀피 한 장 → 눈썹·피부 맞춤 추천",
    // 사진 트랙 off(F-6/CP-1) 변형 — 사진 언급 0, 설문 퍼널 약속만.
    subNoPhoto: "1분 설문 → 내 피부 타입 맞춤 추천",
    cta: "시작하기",
  },

  // 인앱 브라우저 안내(TASK 1) — 카톡 등 메신저 인앱에선 카메라/사진 업로드가 막힐 수 있어
  // 외부 브라우저로 유도. 톤: 불안 주지 않고 "더 매끄럽게"라는 가벼운 권유.
  inApp: {
    banner: "카톡 안에서는 사진 분석이 막힐 수 있어요. 외부 브라우저로 열면 매끄러워요.",
    // 사진 트랙 off(F-6/CP-1) 변형 — 인앱 이슈는 로그인·공유 쪽만 남는다.
    bannerNoPhoto: "카톡 안에서는 로그인 등 일부 기능이 막힐 수 있어요. 외부 브라우저로 열면 매끄러워요.",
    openButton: "외부 브라우저로 열기",
    // 카톡 외 인앱이거나 스킴이 안 먹힐 때의 수동 안내(우측 상단 메뉴 → 다른 브라우저로 열기).
    manualHint: "안 열리면 우측 상단 ··· 메뉴에서 '다른 브라우저로 열기'를 눌러주세요.",
    dismiss: "괜찮아요, 여기서 할게요",
  },

  // S-Mode entry (§9.3)
  sMode: {
    head: "관리, 어디서부터 시작할까요?",
    reassure:
      "외모 점수를 매기는 곳이 아니에요. 지금 상태에서 가볍게 시작점만 잡아드려요.",
    unsureButton: "아무것도 모르겠어요",
    unsureSub: "손 잡고 시작점부터 알려줄게요",
    browseButton: "골라서 볼래요",
    browseSub: "관심 있는 부위로 바로",
  },

  // Method choice (§9-A.1 step 1)
  method: {
    head: "편한 방법으로 시작하세요",
    sub: "어느 쪽이든 첫 퀘스트는 같아요.",
    selfieTitle: "셀카로 보기",
    selfieSub: "지금 상태를 사진으로 가볍게 확인",
    intakeTitle: "몇 가지 질문으로",
    intakeSub: "사진 없이 3개만 답하면 끝",
  },

  // Intake questionnaire (§9-A.1 step 2-B) — 3 questions max.
  intake: {
    q1: {
      prompt: "요즘 가장 신경 쓰이는 건?",
      options: [
        { value: "skin", label: "피부" },
        { value: "eyebrow", label: "눈썹·인상" },
        { value: "sideburn_shave", label: "수염·구레나룻 정리" },
        { value: "unsure", label: "잘 모르겠어요" },
      ],
    },
    q2: {
      prompt: "평소 관리 루틴이 있나요?",
      options: [
        { value: "none", label: "거의 안 해요" },
        { value: "basic", label: "세수·기본만" },
        { value: "some", label: "어느 정도 챙겨요" },
      ],
    },
    q3: {
      prompt: "하루에 쓸 수 있는 시간은?",
      options: [
        { value: "1_2min", label: "1~2분" },
        { value: "5min", label: "5분쯤" },
        { value: "10min_plus", label: "10분 이상" },
      ],
    },
    safetyNet:
      "괜찮아요. 가장 빠르게 변화가 보이는 눈썹·인상부터 같이 시작해요.",
    // §9-A no dead end / F2 tone: submit failed (e.g. connection blip). Calm, blame-free,
    // and tells the user the recovery action (re-tap). Never strands them silently.
    submitError:
      "연결이 잠깐 불안정했어요. 같은 버튼을 한 번만 더 눌러 주세요.",
  },

  // Bridge to selfie (§9-A.1 step 2-B "셀카로 가는 다리")
  bridge: {
    head: "이제 셀카로 더 정확히 볼까요?",
    sub: "질문은 시작점일 뿐이에요. 사진으로 보면 더 딱 맞는 퀘스트를 받을 수 있어요.",
    cta: "셀카로 정확히 보기",
    later: "나중에 할게요",
  },

  // Capture screen (§9-A.1 step 2-A). #10: face only, never below the neck.
  capture: {
    head: "얼굴 정면을 밝은 곳에서",
    reassure: "외모를 평가하지 않아요. 관리 상태의 시작점만 봐요.",
    guide: "정면을 보고, 밝은 곳에서 찍어주세요.",
    // 눈썹 분석 정확도 팁: 이마/눈썹이 가려지지 않게.
    foreheadTip: "앞머리를 올려 이마와 눈썹이 잘 보이게 찍으면 눈썹 분석이 더 정확해요.",
    // #10 hard line — must be shown; analysis below the neck is never offered.
    faceOnly: "얼굴만 촬영해주세요. 목 아래 부위는 분석하지 않아요.",
    pick: "사진 고르기",
    submit: "이 사진으로 시작하기",
    analyzing: "분석 중…",
  },

  // In-app camera (F1). #10: face-only guidance, NEVER below the neck / full body.
  // #1/#3: framed as "관리 시작점", never an appearance/looks rating. All additive tone.
  camera: {
    // selfie-guide overlay shown over the live video — face only, no full-body framing.
    guide: "얼굴이 화면 안에 들어오게 — 외모 평가가 아니라 관리 시작점을 봐요.",
    // #10 hard line, restated on the live camera (analysis-adjacent surface).
    faceOnly: "얼굴만 촬영해요. 목 아래 부위는 분석하지 않아요.",
    starting: "카메라를 켜는 중이에요…",
    shoot: "촬영하기",
    toAlbum: "앨범에서 고르기",
    // shown when getUserMedia is unavailable/denied — never a dead end (always falls to file).
    permissionDenied:
      "카메라를 쓸 수 없어요. 앨범에서 사진을 골라도 똑같이 시작할 수 있어요.",
    insecure:
      "이 환경에선 카메라가 안 열려요(HTTPS·localhost에서만 가능). 앨범에서 사진을 골라 시작해주세요.",
    noDevice:
      "카메라(웹캠)를 찾지 못했어요. 앨범에서 사진을 골라도 똑같이 시작할 수 있어요.",
  },

  // Camera/album choice on the capture entry (F1.4). Camera is the default (primary).
  captureChoice: {
    cameraTitle: "카메라로 촬영",
    cameraSub: "지금 바로 셀카로 시작",
    albumTitle: "앨범에서 고르기",
    albumSub: "저장된 사진으로 시작",
  },

  // Client liveness pre-check (B4). This is a FAST UX cutoff only — the engine's
  // is_face_visible is the real defense, so the copy must NOT over-claim certainty.
  // #1/#3: about whether a face is visible to analyze, never about looks.
  liveness: {
    noFace: "얼굴이 잘 안 보여요. 정면이 화면 안에 들어오게 다시 찍어볼까요?",
    multiFace: "한 사람만 나오게 찍어주세요. 얼굴 한 명만 분석해요.",
  },

  // Guard rejections (no blame, additive tone).
  guardReject: {
    empty: "사진이 없어요. 한 장 골라주세요.",
    multiple: "한 장만 올려주세요.",
    tooSmallOrBroken: "사진이 너무 작거나 열 수 없어요. 다시 시도해주세요.",
    badFormat: "jpg·png·webp 사진만 돼요.",
  },

  // "골라서 볼래" stub (v0 minimal — face sector only).
  browseStub: {
    body: "지금은 얼굴부터 시작해요. 곧 더 많은 부위가 열려요.",
    faceCard: "얼굴 관리",
  },

  // Analyzing (§9.3 / §9.3.2, F2.2). Never an empty spinner — the phases rotate on a timer
  // (a calm reassurance UX, NOT real per-step progress). #10 restated near analysis. `slow`
  // is shown only after the 8s threshold to keep the user from leaving (#4 — gentle, blame-free).
  analyzing: {
    // F2.2 staged phase copy, rotated ~every 900ms (calm pulse, §6 — no flashy reveal).
    phases: [
      "조명 보정 중",
      "눈썹 라인 스캔",
      "피부 균일도 측정",
      "퀘스트 고르는 중",
    ],
    // legacy stage lines kept for the static <ol> fallback + existing copy tests.
    step1: "사진을 받았어요",
    step2: "관리 상태를 보는 중이에요",
    step3: "첫 퀘스트를 고르는 중이에요",
    // shown only after 8s — reassuring, never blaming (#4). Suggests a brighter retake.
    slow: "조금 더 걸리고 있어요. 밝은 곳에서 다시 찍으면 더 빨라요.",
    // #10 restated near analysis.
    faceOnly: "얼굴만 분석해요. 목 아래 부위는 보지 않아요.",
  },

  // Scan error states (F2.3). Three throwing failures — network / engine / timeout. Each is
  // additive & blame-free (#4): the user did nothing wrong, and EVERY path recovers via a
  // retake (no dead end, §9-A). The image was already discarded (#9/A5), so "retry" means a
  // fresh capture, never re-sending the old image. NO appearance/looks vocabulary (#1/#3).
  scanError: {
    kicker: "잠깐만요",
    network: {
      head: "연결이 잠깐 끊겼어요",
      sub: "네트워크가 잠시 불안정했어요. 잠깐 뒤에 다시 시도해볼까요?",
      cta: "다시 시도하기",
    },
    engine: {
      head: "분석에 문제가 생겼어요",
      sub: "이번엔 분석이 잘 안 됐어요. 다시 찍어주시면 바로 이어서 봐드릴게요.",
      cta: "다시 찍기",
    },
    timeout: {
      head: "분석이 오래 걸려요",
      sub: "분석이 평소보다 오래 걸리고 있어요. 밝은 곳에서 다시 찍으면 더 빨라요.",
      cta: "다시 찍기",
    },
    // 429: 하루 분석 한도 초과 — 다시 찍어도 또 막히므로 홈으로(악순환 방지, #4 비난 0).
    rate_limited: {
      head: "오늘 분석을 많이 했어요",
      sub: "하루에 볼 수 있는 횟수를 다 썼어요. 내일 다시 오면 이어서 봐드릴게요. 둘러보기는 계속 할 수 있어요.",
      cta: "홈으로",
    },
    // 503: 일시 과부하(사용자 몰림/비용 캡) — 잠깐 뒤 재시도면 대부분 해결.
    overloaded: {
      head: "지금 사용자가 많아요",
      sub: "잠깐 사람이 몰렸어요. 1~2분 뒤에 다시 시도하면 대부분 바로 돼요.",
      cta: "잠시 후 다시",
    },
    // 413/400: 사진 크기/형식 문제 — 다른 사진으로.
    too_big: {
      head: "사진을 다시 골라주세요",
      sub: "사진이 너무 크거나 형식이 안 맞아요. 다른 사진으로 다시 시도해볼까요?",
      cta: "다시 찍기",
    },
  },

  // --- Result screens (§9.2 / §6 가산 톤). NO appearance/looks rating (#1), NO
  //     bone-structure/feature mention (#3), additive & non-blaming (#4), no "diagnosis"
  //     wording (#8). Bands are STAGES, not grades. Absolute score is never headlined (M5).
  bandLabel: {
    // 그룸픽 2밴드 (핸드오프 §7): start·ongoing → "관리 필요", well_groomed → "관리 됨".
    // 빨강/비난 금지(#4) — "관리 필요"는 경고가 아니라 "다음 단계가 있다"는 긍정 프레임.
    start: "관리 필요",
    ongoing: "관리 필요",
    well_groomed: "관리 됨",
  },

  resultCommon: {
    axisName: { eyebrow: "눈썹·인상", skin: "피부" },
    questLabel: "다음 한 걸음",
  },

  // S-First (§6.1, M5). The headline is the START, not a number. Big score is forbidden.
  resultFirst: {
    kicker: "여기서 시작합니다",
    head: "같이 한 걸음씩 올려봐요",
    sub: "지금은 시작점이에요. 점수가 아니라 다음 한 걸음이 주인공이에요.",
    // 0–54 (start band) reframe — potential, never a deficiency (#4).
    startReframe: "성장 잠재력이 가장 큰 출발점이에요. 작은 한 걸음부터 같이 가요.",
    cta: "첫 퀘스트 시작하기",
    // #6: comparison only with your past self. Friend-share defaults OFF.
    shareOffNote: "친구 공유는 꺼져 있어요. 비교 대상은 어제의 나뿐이에요.",
  },

  // S-Rescan-Valid (§9.1 row 4, step ⑥). Rich before/after. Comparison ONLY with the past
  //   self (#6 — no friends/leaderboard). Band-label transitions, never a number (M5). A
  //   non-up axis ("same"/"down") is reframed neutrally as "유지 중" — never "나빠졌다"/blame
  //   (#4). Celebration shows ONLY when at least one axis truly improved (comparable up-move).
  rescanValid: {
    kicker: "다시 보기",
    // shown when at least one axis truly improved (any_improvement === true)
    head: "어제의 나보다 한 걸음",
    // shown when comparable but nothing moved up yet — honest, never implies false progress (C2/#4)
    headSteady: "지난번과 나란히",
    sub: "지난번과 비교해 지금 상태를 봤어요. 점수가 아니라 변화가 주인공이에요.",
    // shown only when any_improvement === true
    celebrate: "한 단계 올라갔어요! 같이 계속 가요. 🎉",
    // shown when comparable but nothing moved up yet — additive, never a deficiency (#4)
    steadyNote: "이번엔 유지했어요. 꾸준함이 가장 큰 변화예요.",
    transitionLabel: "변화",
    // neutral per-direction phrasing (#4 — "down"/"same" never blamed)
    dir: {
      up: "올라감",
      same: "유지 중",
      down: "유지 중", // intentionally identical to "same": a dip is shown neutrally, never blamed
    } as Record<"up" | "same" | "down", string>,
    cta: "퀘스트 이어가기",
    // #6: only compared with your past self; friend-share defaults OFF.
    shareOffNote: "친구 공유는 꺼져 있어요. 비교 대상은 어제의 나뿐이에요.",
  },

  // S-LowConf (§9.1 row 2). Candor badge + retake hook + "proceed anyway".
  resultLowConf: {
    // CP-COPY-4: '솔직 배지'는 개발 용어 → 유저 카피 '정확도 안내'. 깨지던 🏷 글리프는 제거(아래 화면).
    badge: "정확도 안내",
    head: "조금 더 정확히 볼 수 있어요",
    retakeHook: "재촬영하면 더 정확하게 볼 수 있어요.",
    retake: "다시 찍기",
    proceed: "이대로 진행하기",
  },

  // S-Rescan-Hold (§9.1 row 5). Comparison held until same lighting.
  rescanHold: {
    badge: "비교 보류",
    head: "비교는 같은 조명에서 해요",
    sub: "정확한 before/after를 위해 지난번과 같은 조명에서 찍으면 변화를 볼 수 있어요.",
    retake: "같은 조명에서 다시 찍기",
    proceed: "이번엔 그냥 진행하기",
  },

  // S-Reject (§9.1 row 1). NO score shown. Needs a real front-facing selfie + #10.
  reject: {
    head: "얼굴 정면 셀카가 필요해요",
    sub: "얼굴이 잘 보이지 않았어요. 밝은 곳에서 정면을 보고 다시 찍어주세요.",
    // #10 hard line — always shown on this analysis-adjacent screen.
    faceOnly: "얼굴만 분석해요. 목 아래 부위는 분석하지 않아요.",
    retake: "다시 찍기",
  },

  // --- Quest screen (⑤, §7.2/§7.3). Additive, non-blaming (#1/#4). The how-to guide is
  //     shown INLINE as an accordion (NO separate tab, §7.2). Recommendations are
  //     educational, not a sales push (#5 — verified items only, never sponsored).
  //     v0 PLACEHOLDER copy (final copy is a separate task).
  quest: {
    kicker: "첫 퀘스트",
    headline: "눈썹부터 시작해볼까요?",
    intro: "가장 빠르게 달라지는 곳이에요. 천천히 따라 해봐요.",
    // 축별 헤드라인/인트로/키커 — 피부 퀘스트인데 '눈썹부터…'로 보이던 버그(BUG5) 방지.
    // quest.axis로 분기; 없거나 모르는 축이면 위 기본값(눈썹)으로 폴백.
    byAxis: {
      eyebrow: {
        kicker: "눈썹 퀘스트",
        headline: "눈썹부터 시작해볼까요?",
        intro: "가장 빠르게 달라지는 곳이에요. 천천히 따라 해봐요.",
      },
      skin: {
        kicker: "피부 퀘스트",
        headline: "내 피부 루틴, 오늘부터 시작해요",
        intro: "매일 작은 단계가 쌓여요. 1번부터 천천히 따라 해봐요.",
      },
    } as Record<string, { kicker: string; headline: string; intro: string }>,
    guideTitle: "이렇게 해보세요",
    productsTitle: "이런 검증템이 도움 돼요",
    productsHint: "광고 아니에요. 입문자가 자주 쓰는 검증된 아이템만 골랐어요.",
    sourceLink: "올리브영에서 확인 →",
    starterBadge: "입문 추천",
    complete: "완료했어요",
    retake: "다시 찍어보기",
    lockedTitle: "다음에 도전",
    lockedHint: "한 번에 하나씩. 첫 승리를 거둔 뒤에 도전해요.",
    empty: "지금은 진행 중인 퀘스트가 없어요.",
    emptyCta: "셀카로 시작하기",
    loading: "불러오는 중…",
    // #10 hard line restated on this care-action screen.
    disclaimer: "얼굴만 분석해요. 목 아래 부위는 분석하지 않아요.",
  },

  // --- F4.4 Locked-axis card (면도/구레나룻 — not in the engine yet, gate ①). Launch-date
  //     teaser + "알림 받기" demand signal. NO score / analysis / "diagnosis" word (the axis
  //     has none — #8/M5). Additive, never blaming (#4); never a looks/bone-structure word
  //     (#1/#3). The launch line itself is built by config/axisLaunch.launchCopy (graceful).
  lockedAxis: {
    sectionTitle: "곧 열리는 영역",
    sectionHint: "지금은 눈썹·피부부터. 새 영역은 준비되는 대로 열어드릴게요.",
    // axis display names (#3: a care AREA, never a feature/bone-structure judgement).
    names: { shave: "면도", sideburn: "구레나룻" } as Record<string, string>,
    // shown under the launch line — steers the beginner to the active axes (one win at a time).
    steer: "지금은 눈썹·피부부터 시작해볼까요?",
    notify: "출시되면 알림 받기",
    notifyDone: "✓ 출시되면 알려드릴게요",
  },

  // --- F4.2 quick-win supplementary card. Shown EQUALLY alongside a slow (skin/tracking)
  //     first quest so a fast dopamine path stays open — never forced, just offered. No score
  //     (#8/M5); additive tone (#4); a care step, never a looks rating (#1/#3).
  quickWin: {
    title: "눈썹은 5분이면 빠른 첫 승리예요",
    sub: "피부는 천천히 쌓이는 변화예요. 빠른 변화가 보고 싶으면 눈썹부터 가볍게 가봐도 좋아요.",
    cta: "눈썹 빠른 승리 보기",
  },

  // --- F3 face-region guide markers (opt-in detail, S-First EXCLUDED per M5). The engine does
  //     NOT know WHERE on the face anything is (spec §0) — markers are client-detected landmarks
  //     onto which a low-scoring axis's general region is shaded as a gentle "함께 보면 좋아요"
  //     guide. So the copy must NOT imply a precise location or a diagnosis: NO "정확한 위치",
  //     NO "진단/염증/트러블/문제" (#8), NO blame (#4), additive tone only. accent-soft shading,
  //     never red/traffic-light (§2). v0 PLACEHOLDER.
  faceMarker: {
    // the opt-in toggle button on the quest detail — never auto-shown (M5).
    expand: "자세히 보기",
    collapse: "접기",
    // section intro when markers are shown — "함께 보면 좋아요", never "AI가 정확히 짚은 위치".
    intro: "이 영역을 함께 보면 좋아요. 콕 집어 짚은 게 아니라, 같이 살펴볼 대략적인 곳이에요.",
    // shown when both axes are well-kept (no region) — positive, not an empty/blank state (#4).
    allGood: "지금 잘 유지되고 있어요.",
    // shown when landmark detection didn't find a usable face — graceful, never an error (#9/A5).
    noDetect: "사진 위 영역 표시는 지금은 어려워요. 퀘스트는 그대로 이어가면 돼요.",
  },

  // §7.3: price BAND labels (coarse brackets). NEVER an exact price.
  priceBand: {
    budget: "가성비",
    mid: "중간대",
    premium: "프리미엄",
  } as Record<string, string>,

  // --- ⑦ Fun mechanics (§6.2/§6.3, M3). Additive & POSITIVE only (#4): rewards are earned,
  //     never lost; no manipulative/gambling framing (surprise rewards are a FIXED schedule);
  //     comparison is ONLY with your own past (#6 — no friends/leaderboard); NEVER an
  //     appearance/looks/bone-structure word (#1/#3). v0 PLACEHOLDER copy.
  routine: {
    kicker: "오늘의 루틴",
    head: "오늘도 한 걸음",
    sub: "매일 작은 인증이 쌓여요. 점수가 멈춰 있어도 꾸준함은 자라요.",
    // labels for the closed CHECKIN_TYPES set (server validates the values).
    types: {
      wash: "세안",
      toner: "토너",
      moisturizer: "보습",
      sunscreen: "선크림",
      trim: "정리",
    } as Record<string, string>,
    streakLabel: "연속 인증",
    streakUnit: "일",
    xpGained: "+XP 받았어요",
    alreadyDone: "오늘은 이미 인증했어요. 내일 또 만나요!",
    levelUp: "레벨이 올라갔어요!",          // 진급 의식 (positive, #4 — never a demotion)
    newCard: "새 도감 카드를 얻었어요!",      // 콜렉션
    newReward: "축하 보상이 도착했어요!",     // 주간 마일스톤 / streak 기념 (긍정 톤)
    progressLink: "내 진행 보기",
    loading: "불러오는 중…",
  },

  // §6.3 "내 진행" — the ONE surface allowed to show the absolute groomed-state number.
  progress: {
    kicker: "내 진행",
    head: "나의 성장 기록",
    // §6.3: the absolute score label. Framed as a journey marker, never a grade (#1/#4).
    scoreLabel: "관리 상태 점수",
    scoreNote: "이 숫자는 비교용이 아니라 나의 변화를 보는 기준선이에요. 비교 대상은 어제의 나뿐이에요.",
    levelLabel: "레벨",
    streakLabel: "연속 인증",
    streakUnit: "일",
    xpLabel: "총 XP",
    collectionTitle: "도감",
    collectionHint: "카테고리에 처음 도전하면 카드를 얻어요. 천천히 채워봐요.",
    lockedCard: "아직 잠김",
    rewardsTitle: "받은 보상",
    rewardsEmpty: "아직 받은 보상이 없어요. 꾸준히 하다 보면 도착해요.",
    routineLink: "오늘의 루틴 출첵",
    loading: "불러오는 중…",
  },

  // --- ⑧ Share card (§6.3/§10 step 8, B5). The user's "개선 자랑" — and ONLY an improvement
  //     brag. Band-label transitions + level + date, NEVER a number (M5/§6.3). Comparison is
  //     ONLY with the user's own past (#6 — no friends/leaderboard/rank). NEVER an
  //     appearance/looks/bone-structure word (#1/#3), additive/positive only (#4). On a verify
  //     failure the card reads as a friendly "확인할 수 없어요" (tamper-safe). v0 PLACEHOLDER.
  shareCard: {
    kicker: "개선 자랑",
    head: "어제의 나보다 한 걸음 나아갔어요",
    sub: "점수가 아니라 변화가 주인공이에요. 이건 나의 성장 기록이에요.",
    transitionLabel: "이렇게 달라졌어요",
    levelLabel: "지금 단계",
    dateLabel: "기록한 날",
    // shown when the make-card opt-in is offered on the result screen (default OFF)
    makeCta: "개선 공유 카드 만들기",
    // #6: this is your own record, not a comparison to friends.
    ownOnlyNote: "친구와 비교하는 게 아니라, 어제의 나와 비교한 기록이에요.",
    // tamper-safe fallback (B5): a forged/edited/expired card can't be verified.
    invalidHead: "카드를 확인할 수 없어요",
    invalidSub: "링크가 잘못됐거나 만료됐을 수 있어요.",
    loading: "불러오는 중…",
  },

  // --- ⑨ Felt-accuracy feedback (C1, §11). TWO SEPARATE questions, never one combined
  //     "정확했나요?" — felt_score_ok and felt_obs_ok are distinct signals. This rates OUR
  //     ANALYSIS accuracy ("우리가 본 게 맞는지"), NEVER the user's looks/appearance (#1/#3).
  //     Neutral, non-pestering tone (#4); no comparison to anyone (#6). v0 PLACEHOLDER.
  feedback: {
    title: "우리가 본 게 맞았나요?",
    // it's clear this rates the analysis, not the person — "이 결과" not "당신"
    hint: "이 결과가 잘 맞는지 알려주면 분석을 더 정확하게 만들 수 있어요.",
    // (a) -> felt_score_ok
    scoreQ: "점수가 맞는 것 같아요?",
    // (b) -> felt_obs_ok
    obsQ: "관찰 내용이 맞는 것 같아요?",
    yes: "맞아요",
    no: "아니에요",
    // small ack after answering — neutral, not pestering
    thanks: "고마워요. 분석을 더 다듬는 데 쓸게요.",
  },

  // --- ⑨ NPS "재미있다?" (M1 / D7, §11). A single opt-in 0–10 self-report of fun. Positive/
  //     neutral tone, no manipulation (#4); never a comparison to others or a looks rating
  //     (#1/#6). Renders NO groomed-state score (M5). v0 PLACEHOLDER.
  nps: {
    prompt: "groom·pick, 재미있나요?",
    hint: "0부터 10까지, 편하게 골라주세요.",
    lowLabel: "별로예요",
    highLabel: "정말 재미있어요",
    thanks: "고마워요! 더 재미있게 만들어볼게요.",
  },

  // Friendly names for the closed 도감 card codes + reward keys (display only).
  cardName: {
    first_scan: "첫 셀카",
    first_eyebrow_quest: "첫 눈썹 퀘스트",
    first_routine: "첫 루틴 인증",
  } as Record<string, string>,
} as const;

// Friendly label for an earned reward (kind + period_key). Display-only — never surfaces the
// raw internal bucket string (e.g. "streak:7") to the user. Positive/additive tone (#4), the
// only comparison is the user's own past (#6), never a rank/grade (#1).
export function rewardLabel(kind: string, periodKey: string): string {
  const n = periodKey.split(":")[1] ?? "";
  if (kind === "weekly_milestone") return `관리 ${n}주 차 🎉`;
  if (kind === "surprise") return `${n}일 연속 인증 축하 🎉`;
  return "축하 보상 🎉";
}
