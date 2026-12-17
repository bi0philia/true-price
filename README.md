# True Price (진짜 가격표)

> 공산품을 구매할 때 **판매가 + 제조·가공 탄소비용 + 재활용·폐기 처리비용**을 합산한 **‘진짜 가격(True Price)’**을 바코드 스캔과 비교 시뮬레이터로 확인하는 오픈소스 웹 앱입니다.

**Live Demo:** https://bi0philia.github.io/true-price/

## 주요 기능

1. **실시간 바코드 스캔 (카메라 · 이미지 업로드 · 수동 입력)**
   - `html5-qrcode` 기반으로 스마트폰/웹캠 카메라에서 EAN-13/EAN-8/UPC 바코드를 실시간 인식합니다.
   - 국내 편의점 대표 상품 프리셋을 즉시 조회하며, 미등록 바코드는 **Open Food Facts API**를 자동 조회해 포장재 재질과 환경 비용을 추정합니다.
2. **편의점 공산품 맞대결 비교 (예: 플라스틱 컵 커피 vs 알루미늄 캔 커피)**
   - 같은 커피라도 포장재(복합 플라스틱 컵, 알루미늄 캔, 스틸 캔, 무라벨 투명 PET, 유리병, 멸균팩)에 따라 달라지는 제조 탄소비용과 실질 재활용/폐기 비용을 영수증 형태로 나란히 비교합니다.
   - **재생 원료 비율(%) 슬라이더**를 움직여 *신재 알루미늄 vs 재생 알루미늄*의 환경 비용 반전 효과를 직접 확인할 수 있습니다.
3. **탄소 가격 기준 전환 & 직접 계산기**
   - 탄소 1톤당 단가를 **국내 배출권(K-ETS)**, **유럽 배출권(EU ETS)**, **사회적 탄소비용(US EPA SCC)** 또는 사용자 지정 값으로 실시간 조절할 수 있습니다.
   - 원하는 포장재 재질·무게·판매가를 직접 입력해 숨은 환경 비용을 시뮬레이션할 수 있습니다.

## 계산 모델 개요

$$\text{진짜 가격 (True Price)} = \text{판매가} + \text{① 제조·유통 탄소비용} + \text{② 수거·선별·EPR 처리비용} + \text{③ 미재활용 소각·매립 외부비용}$$

- **제조·유통 탄소배출량**: 재질별 LCI 배출계수(kg CO₂e/kg)에 재생 원료 비율(신재 대비 절감률)과 무게를 반영
- **수거·선별·EPR 처리비용**: 한국 생산자책임재활용제도(EPR) 재질별 분담금 수준과 지자체 선별 비용을 반영한 추정 단가
- **미재활용 외부비용**: `(1 - 실질 재활용률)` 비중만큼 발생하는 소각·매립 처리비용 및 미세플라스틱·환경오염 외부비용 반영

> **참고:** 본 프로토타입의 수치는 공개된 전과정 평가(LCA/LCI) 범위, 국내 EPR 단가 및 탄소 사회적 비용 문헌을 바탕으로 구성한 **교육·시뮬레이션용 추정 모델**입니다.

## 로컬 실행 방법

### 1) 기본 정적 모드 (Open Food Facts + 프리셋)
```bash
python -m http.server 8080
```

### 2) 한국 공공데이터 API 연동 모드 (식품안전나라 포장재질 + HACCP 상품 사진)
```bash
# 1. .env.example 을 .env 로 복사 후 API 키 입력
cp .env.example .env

# 2. 무의존성 로컬 프록시 서버 실행 (Node.js 18+)
node server.mjs
```
브라우저에서 `http://127.0.0.1:8765` 으로 접속하면 상단에 **식품안전나라 + HACCP 사진 연동됨** 배지가 표시됩니다.

- **식품안전나라 Open API (`C005` 바코드연계 + `I1250` 품목제조보고 포장재질):** https://www.foodsafetykorea.go.kr/apiMain.do
- **공공데이터포털 HACCP 제품이미지 API:** https://www.data.go.kr (`한국식품안전관리인증원_HACCP 제품이미지 및 포장지표기정보`)

### 3) GitHub Pages에서 공공데이터 연동 (Cloudflare Workers 무료 배포)
GitHub Pages는 정적 사이트이므로 API 키를 안전하게 보관하려면 `worker/`를 **Cloudflare Workers(무료 하루 10만 회)**에 배포해 연결합니다.

```bash
cd worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put FOODSAFETY_API_KEY
npx wrangler secret put DATA_GO_KR_API_KEY
```
배포된 Worker URL(`https://true-price-proxy.<your-subdomain>.workers.dev`)을:
- `src/config.js`의 `DEFAULT_PROXY_URL`에 넣어 커밋하거나,
- 웹 앱 상단의 **Open Food Facts 모드 (프록시 설정)** 배지를 클릭해 바로 입력·저장할 수 있습니다.

## 테스트 실행

```bash
node --test tests/engine.test.mjs
```

## 프로젝트 구조

```text
true-price-kr/
├── index.html              # 메인 UI
├── styles.css              # 반응형 스타일시트
├── src/
│   ├── data.js             # 재질별 환경 파라미터 & 편의점 대표 상품 프리셋
│   ├── engine.js           # True Price 계산 엔진 (순수 함수)
│   ├── scanner.js          # 카메라/이미지 바코드 스캐너 & Open Food Facts API 연동
│   └── app.js              # UI 상태 관리 및 렌더링
├── tests/
│   └── engine.test.mjs     # 계산 엔진 단위 테스트
## 라이선스

[MIT License](./LICENSE) — 자유롭게 포크, 기여, 국가별 EPR/LCI 데이터 확장이 가능합니다.
