## v0.10.9 프레임 분리

고정 격자 대신 각 열의 주요 알파 연결 영역으로 실제 캐릭터 경계를 구합니다. `swift scripts/sprite-bounds.swift`는 `standing-bounds.json`과 `working-bounds.json`을 갱신합니다. 이전 프레임의 발·의자 조각을 다음 프레임에 포함하지 않으며, 원본 PNG는 변경하지 않습니다.

## v0.10.8 표시 크기 보정

착석 전체 원화를 서 있는 전신 높이까지 확대하지 않고 최대 52×66px로 표시합니다. 서 있는 캐릭터와 머리·체격을 맞추며, 정면은 몸통과 타이핑 손 영역을 나누어 책상이 몸을 가리도록 표시합니다. 원본 PNG는 보존합니다.

# 착석 타이핑 이미지 · v0.10.7

내장 `image_gen`으로 기존 48명 캐릭터 원화를 참고해 앞·뒤·왼쪽·오른쪽 착석 이미지를 생성했습니다. 각 방향은 손 위치가 다른 두 프레임을 사용합니다. 총 384개 표시 프레임입니다.

- `office-working-0.png` … `office-working-5.png`: 기존 캐스트 그룹별 착석 원화. 1번 시트의 왼쪽 두 프레임은 보완 원화 `office-working-6.png`를 사용합니다.
- `working-bounds.json`: 원본을 수정하지 않고 SVG 뷰포트로 표시하는 각 프레임의 실제 영역입니다. 생성 원화의 행 간격 차이를 반영합니다. `swift scripts/inspect-working-atlases.swift`로 재생성합니다.
- `working-sprites.prompts.json`: 생성 도구, 참조 파일과 프롬프트 기록입니다.
- 앞쪽 착석은 책상 아래의 다리 부분을 가려 깊이감을 유지합니다. 나머지 방향은 의자까지 표시하며 별도 책상·컴퓨터를 추가하지 않습니다.
- 업무 중 220ms 간격으로 두 이미지를 교대합니다. 지연 상태 또는 동작 줄이기에서는 첫 프레임을 유지합니다.

이전의 코드로 그린 착석 몸통·머리·손을 생성 PNG로 교체했습니다. 아래는 원화와 이전 구현 기록입니다.

---

# Expanded cast · v0.7

현재 선택 가능한 인물은 48명입니다. 기본 원화 8명과 추가 원화 5장 × 8명을 사용합니다. `electron/cast.ts`는 한글·영문 이름, 성별, 등장 구역과 원화의 열 위치를 연결합니다. 기존 스타일 0–3의 남녀 캐릭터는 유지했습니다.

추가 에셋: `office-cast-1.png` … `office-cast-5.png`. 내장 `image_gen`을 사용했고, 3번 시트의 배경은 같은 도구로 제거한 뒤 alpha 0을 확인했습니다. 각 시트는 8열 × 4행(대기 / 왼발 / 오른발 / 인사)입니다. 작업 중 착석·타이핑은 기존 캐릭터의 상체와 코드로 그린 의자·키보드·모니터·손을 조합합니다.

- [전체 생성 프롬프트와 출처](cast-expansion.prompts.json)
- [Peacock 공식 캐스트](https://www.peacocktv.com/stream-tv/the-office/characters)
- [전체 시즌 인물 목록](https://en.wikipedia.org/wiki/List_of_The_Office_%28American_TV_series%29_characters)
- [Scranton 직원](https://theoffice.fandom.com/wiki/Dunder_Mifflin_Scranton), [창고 직원](https://theoffice.fandom.com/wiki/Warehouse)

---

## 이전 버전 기록

# The Office cast · v0.5

현재 앱은 `office-cast-atlas.png`를 사용합니다. 이전 `suited-staff.png`는 사용하지 않는 v0.4 원화로 보관했습니다.

- **원화:** 내장 `image_gen`으로 생성하고, 같은 도구로 머리·몸 비율을 3–4등신에 맞춰 보정했습니다. 배경은 RGBA 투명입니다.
- **캐릭터:** Michael Scott, Jim Halpert, Dwight Schrute, Darryl Philbin, Pam Beesly, Erin Hannon, Angela Martin, Kelly Kapoor.
- **참고:** [Peacock 공식 캐스트 소개와 인물 사진](https://www.peacocktv.com/stream-tv/the-office/characters). 공개 사진으로 헤어, 얼굴, 안경, 복장의 특징을 확인했습니다. 원본 사진은 실행 앱에 포함하지 않습니다.
- **구성:** 8열 × 4행. 열은 위 인물 순서, 행은 대기 / 왼발 접지 / 오른발 접지 / 손 흔들기입니다. 실제 파일은 1774 × 887이고 SVG에서 2048 × 1024 좌표계로 참조합니다.
- **동작:** `Characters.tsx`에서 걷기 프레임을 교대하고, 박스·책·컵은 코드로 그린 픽셀 소품으로 합성합니다. 출입 경로와 시간은 `electron/choreography.ts`가 관리합니다.
- **생성 프롬프트:** [전체 프롬프트와 수정 기록](office-cast.prompts.json).

---

## 이전 버전 원화 기록

# Suited staff atlas

- File: `suited-staff.png` (1536 × 1024 RGBA, true transparent background).
- Generated with the built-in `image_gen` tool, then a background-extraction edit with the same tool. No external API key or CLI was used.
- Eight original adult business-suit characters in four columns × two rows. Top: male; bottom: female. Style identity and gender are stored in `appearance` in the local office state.
- The renderer references this project-local PNG; it does not depend on the generation cache. `Characters.tsx` uses SVG viewports into the atlas (no destructive asset cropping), portrait previews and full-body walking layers.
- Pixel art references supplied by the user guided detail and proportions. Characters and clothing are original; no reference logos were copied.

## Generation prompt

Use case: stylized-concept. Asset type: production game character sprite atlas for a polished 2.5D office management desktop game. Create ONE exactly regular 4 columns by 2 rows sprite sheet on truly transparent background, landscape 1536x1024 if possible. Each equal cell has exactly ONE full body adult office employee, all eight feet on same relative baseline, generous transparent margins, centered, facing forward, same scale and lighting. Top row: four MEN, bottom row: four WOMEN. All wear tailored BUSINESS SUITS and office shoes, tasteful distinct outfits. Top row left to right: black side-part hair navy single-breasted suit burgundy tie light skin; wavy brown hair charcoal suit cream shirt olive tie medium skin; short textured black hair brown double-breasted suit ivory shirt dark skin; silver hair glasses slate suit blue tie tan skin. Bottom row left to right: long wavy black hair graphite pantsuit white silk blouse warm brown skin; blonde bob cream pantsuit dark camisole fair skin; auburn shoulder-length hair muted olive blazer matching tailored trousers pale blouse freckled skin; dark curly voluminous hair navy double-breasted pantsuit gold stud earrings deep brown skin. Visual quality like richly detailed handcrafted pixel fashion game characters, realistic stylized adult proportions around 5.5 heads high, expressive eyes, deliberate angular pixel clusters and crisp stepped edges, nuanced 6-8 shade ramps, detailed suit lapels seams buttons pocket squares cuffs trouser folds and leather shoes, subtle 3/4 top-down game perspective visible shoulders. Each figure should look expertly hand pixelled at about 100x210 native pixels then enlarged with nearest-neighbor, no smooth vector shapes, no outlines like cheap chibi, no gradient blur. Consistent proportions, quiet confident standing pose arms down, both feet visible. No props, no text, no labels, no border, no grid lines, no shadows outside the feet. Exactly 8 people, one centered in each uniform cell. This is a brand new sprite atlas; do not recreate a copyrighted character.

## Transparency edit prompt

Precise background removal for production sprite atlas. Keep EXACTLY these eight characters and their positions, same 1536 by 1024 canvas, equal 4 columns and 2 rows, preserve every outfit face hairstyle and full body, preserve character scale and aligned feet. REMOVE ALL dark brown/black gradient background, all colored glow, all ground shadow, everywhere between and around bodies including between legs and arms. Output TRUE RGBA TRANSPARENCY / alpha zero outside the eight people, not black or white background and not checkerboard. Crisp hard pixel art edges. Each sprite completely isolated on transparency. No other changes.
