# 제품 미리보기 이미지 (작업 5)

추천 카드에 뜨는 제품 썸네일을 여기에 둡니다. Vercel이 `/products/<파일명>` 으로 서빙합니다
(`/home/*` 캐러셀 사진과 같은 방식의 자가호스팅).

## 넣는 법
1. 제품 이미지를 다운받아 이 폴더에 저장 — 파일명은 ASCII 권장 (예: `dokdo-cleanser.jpg`).
2. 엑셀 카탈로그(`docs/newlook_product_scoring.xlsx`)의 해당 제품 행 `image_url` 칸에
   **경로**를 적기 → `/products/dokdo-cleanser.jpg` (파일명과 일치해야 함).
3. 이미지 파일을 git 에 커밋해 main 에 올려야 실제로 서빙됩니다(다운만으로는 안 뜸).

정사각(1:1) 근처가 가장 보기 좋습니다(카드 썸네일이 cover 크롭). 외부 URL(https://…)을
image_url 에 직접 넣어도 되지만, 리테일러 핫링크는 깨질 수 있어 자가호스팅을 권장합니다.
