import { CARBON_PRICE_PRESETS, MATERIALS, PRESET_PRODUCTS, PRODUCT_CATEGORIES } from './data.js';
import { calculateTruePrice, inferMaterialFromKoreanPackaging } from './engine.js';
import {
  BarcodeScannerController,
  checkKoreanProxyHealth,
  lookupProductByBarcode,
  searchProductsByName,
} from './scanner.js';
import { getMaterialIllustrationDataUri } from './visuals.js';
import { getActiveProxyUrl, setCustomProxyUrl } from './config.js';

const state = {
  activeTab: 'scan',
  activeCategory: '전체',
  carbonPricePerTonKrw: 260000,
  scannedProduct: { ...PRESET_PRODUCTS[0] },
  scannedSource: 'preset',
  compareLeft: { ...PRESET_PRODUCTS[0] }, // 플라스틱 컵 커피
  compareRight: { ...PRESET_PRODUCTS[1] }, // 알루미늄 캔 커피
  customProduct: {
    name: '나만의 편의점 음료',
    retailPrice: 2500,
    materialId: 'pp_cup_composite',
    packagingWeightGrams: 23,
    recycledRatio: 0.05,
    components: ['사용자 직접 입력 포장재'],
  },
};

function fmtKrw(n) {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Render a reusable True Price Receipt card HTML.
 */
function renderReceiptHtml(product, { sourceLabel = '', compact = false } = {}) {
  const result = calculateTruePrice(product, {
    carbonPricePerTonKrw: state.carbonPricePerTonKrw,
  });

  const totalEnv = Math.max(1, result.totalEnvCost);
  const pctMfg = Math.round((result.manufacturingCarbonCost / totalEnv) * 100);
  const pctEpr = Math.round((result.eprAndCollectionCost / totalEnv) * 100);
  const pctExt = Math.max(0, 100 - pctMfg - pctEpr);
  const isLowEnv = result.totalEnvCost <= 75;

  const componentsHtml = (product.components || [])
    .map((c) => `<span class="component-tag">${escapeHtml(c)}</span>`)
    .join('');

  const insightsHtml = result.insights
    .map((text) => `<div class="insight-box">💡 ${escapeHtml(text)}</div>`)
    .join('');

  const fallbackThumb = getMaterialIllustrationDataUri(result.material.id);
  const thumbSrc = product.imageUrl || fallbackThumb;

  return `
    <article class="${compact ? '' : 'receipt-card'}">
      <div class="receipt-top">
        <div class="receipt-identity">
          <img
            class="receipt-thumb"
            src="${escapeHtml(thumbSrc)}"
            alt="${escapeHtml(product.name)}"
            onerror="this.onerror=null;this.src='${fallbackThumb}'"
          />
          <div class="receipt-title-group">
            ${sourceLabel ? `<span class="receipt-source-badge">${escapeHtml(sourceLabel)}</span>` : ''}
            <h3>${escapeHtml(product.name)}</h3>
            <div class="receipt-barcode mono">
              ${product.barcode ? `BARCODE ${escapeHtml(product.barcode)} · ` : ''}${escapeHtml(result.material.shortName)} (${result.weightGrams}g)
            </div>
          </div>
        </div>
        <span class="grade-badge grade-${result.recyclabilityGrade}">재활용 ${result.recyclabilityGrade}</span>
      </div>

      <div class="receipt-hero">
        <div>
          <div class="hero-label">환경 비용 포함 진짜 가격</div>
          <div class="hero-true-price mono">${fmtKrw(result.truePrice)}</div>
        </div>
        <span class="hero-delta ${isLowEnv ? 'low' : ''}">
          숨은 환경비용 +${fmtKrw(result.totalEnvCost)} (+${result.envCostRatio}%)
        </span>
      </div>

      <div class="receipt-lines">
        <div class="receipt-row">
          <span>
            제품 판매가 ${product.priceIsEstimated ? '<small class="receipt-row-sub">추정 판매가 (직접 계산기에서 수정 가능)</small>' : ''}
          </span>
          <strong class="mono">${fmtKrw(result.retailPrice)}</strong>
        </div>
        <div class="receipt-row">
          <span>
            ① 제조·운송 탄소비용
            <span class="receipt-row-sub">배출량 ${result.manufacturingCarbonGrams}g CO₂e · 재생원료 ${Math.round(result.recycledRatio * 100)}%</span>
          </span>
          <span class="mono">+${fmtKrw(result.manufacturingCarbonCost)}</span>
        </div>
        <div class="receipt-row">
          <span>
            ② 수거·선별·EPR 처리비용
            <span class="receipt-row-sub">2025–26 KPRC EPR ${result.material.eprFeeKrwPerKg}원/kg · 선별 인프라</span>
          </span>
          <span class="mono">+${fmtKrw(result.eprAndCollectionCost)}</span>
        </div>
        <div class="receipt-row">
          <span>
            ③ 미재활용 소각·외부비용
            <span class="receipt-row-sub">실질 재활용률 ${result.effectiveRecyclingRatePct}% · 소각 탄소 ${result.disposalCarbonGrams}g CO₂e</span>
          </span>
          <span class="mono">+${fmtKrw(result.disposalExternalityCost)}</span>
        </div>
        <div class="receipt-row total">
          <span>진짜 가격 (True Price)</span>
          <span class="mono">${fmtKrw(result.truePrice)}</span>
        </div>
      </div>

      <div class="stacked-bar" aria-label="환경 비용 구성 비율">
        <div class="bar-seg-mfg" style="width:${pctMfg}%"></div>
        <div class="bar-seg-epr" style="width:${pctEpr}%"></div>
        <div class="bar-seg-ext" style="width:${pctExt}%"></div>
      </div>
      <div class="bar-legend">
        <span><i class="legend-dot bar-seg-mfg"></i>제조 탄소 ${pctMfg}%</span>
        <span><i class="legend-dot bar-seg-epr"></i>수거·EPR ${pctEpr}%</span>
        <span><i class="legend-dot bar-seg-ext"></i>미재활용 외부비용 ${pctExt}%</span>
      </div>

      <div class="burden-callout">
        <div class="burden-item">
          <span>제조사 실제 부담 (법정 EPR)</span>
          <strong class="mono">${fmtKrw(result.manufacturerEprCost)}</strong>
        </div>
        <div class="burden-item society">
          <span>세금·시민·환경 떠넘김 비용</span>
          <strong class="mono">${fmtKrw(result.societyBurdenCost)} (${result.manufacturerEprCost > 0 ? Math.round(result.societyBurdenCost / result.manufacturerEprCost) : result.societyBurdenCost}배)</strong>
        </div>
      </div>

      <div class="receipt-metrics">
        <div class="metric-box">
          <span>총 탄소발자국</span>
          <strong class="mono">${result.totalCarbonGrams}g</strong>
        </div>
        <div class="metric-box">
          <span>실질 재활용률</span>
          <strong class="mono">${result.effectiveRecyclingRatePct}%</strong>
        </div>
        <div class="metric-box">
          <span>연 1,000만 개 소비 시</span>
          <strong class="mono">${(result.annual10MUnitsCostKrw / 100000000).toFixed(1)}억 원</strong>
        </div>
      </div>

      ${insightsHtml}

      ${componentsHtml ? `<div class="components-list">${componentsHtml}</div>` : ''}
    </article>
  `;
}

// --- Carbon Price Header Controls ---
function renderCarbonPresets() {
  const container = document.getElementById('carbon-presets');
  const display = document.getElementById('carbon-price-display');
  display.textContent = `${state.carbonPricePerTonKrw.toLocaleString('ko-KR')}원 / tCO₂e`;

  container.innerHTML = CARBON_PRICE_PRESETS.map((preset) => {
    const active = state.carbonPricePerTonKrw === preset.pricePerTonKrw ? 'active' : '';
    return `<button class="pill-btn ${active}" data-price="${preset.pricePerTonKrw}" title="${escapeHtml(preset.description)}" type="button">${escapeHtml(preset.shortLabel)}</button>`;
  }).join('');

  container.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.carbonPricePerTonKrw = Number(btn.dataset.price);
      document.getElementById('calc-carbon-price').value = state.carbonPricePerTonKrw;
      document.getElementById('calc-carbon-val').textContent = fmtKrw(state.carbonPricePerTonKrw);
      renderAll();
    });
  });
}

// --- Tab 1: Scan ---
function renderCategoryFilters() {
  const bar = document.getElementById('category-filter-bar');
  if (!bar) return;
  bar.innerHTML = PRODUCT_CATEGORIES.map((cat) => {
    const count =
      cat === '전체'
        ? PRESET_PRODUCTS.length
        : PRESET_PRODUCTS.filter((p) => p.category === cat).length;
    const active = state.activeCategory === cat ? 'active' : '';
    return `<button class="pill-btn ${active}" data-cat="${escapeHtml(cat)}" type="button">${escapeHtml(cat)} (${count})</button>`;
  }).join('');

  bar.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.dataset.cat;
      renderCategoryFilters();
      renderSampleBarcodes();
    });
  });
}

function renderSampleBarcodes() {
  const list = document.getElementById('sample-barcode-list');
  const filtered =
    state.activeCategory === '전체'
      ? PRESET_PRODUCTS
      : PRESET_PRODUCTS.filter((p) => p.category === state.activeCategory);

  list.innerHTML = filtered.map((p) => {
    const thumb = p.imageUrl || getMaterialIllustrationDataUri(p.materialId);
    return `
      <button class="sample-chip" data-barcode="${p.barcode}" type="button">
        <img class="sample-chip-thumb" src="${thumb}" alt="" />
        <span class="sample-chip-body">
          <span class="sample-chip-title">${escapeHtml(p.name)}</span>
          <span class="sample-chip-meta">
            <span>${escapeHtml(p.brand)} · ${escapeHtml(MATERIALS[p.materialId].shortName)}</span>
            <span>${fmtKrw(p.retailPrice)}</span>
          </span>
        </span>
      </button>
    `;
  }).join('');

  list.querySelectorAll('.sample-chip').forEach((btn) => {
    btn.addEventListener('click', () => handleBarcodeLookup(btn.dataset.barcode));
  });
}

function renderScanResult() {
  const container = document.getElementById('scan-result-container');
  const sourceLabels = {
    preset: '편의점 프리셋 DB',
    korean_public_api: '식품안전나라 · HACCP 공공데이터',
    openfoodfacts: 'Open Food Facts 실시간 조회',
  };
  container.innerHTML = renderReceiptHtml(state.scannedProduct, {
    sourceLabel: sourceLabels[state.scannedSource] || '조회 결과',
  });
}

function setScannerStatus(message, isError = false) {
  const el = document.getElementById('scanner-status');
  el.textContent = message;
  el.classList.toggle('error', isError);
}

async function handleBarcodeLookup(code) {
  const trimmed = String(code || '').trim();
  if (!trimmed) return;
  document.getElementById('manual-barcode-input').value = trimmed;
  setScannerStatus(`바코드 ${trimmed} 조회 중...`);

  const lookup = await lookupProductByBarcode(trimmed, {
    proxyBaseUrl: getActiveProxyUrl(),
  });
  if (lookup.found) {
    state.scannedProduct = lookup.product;
    state.scannedSource = lookup.source;
    const statusText =
      lookup.source === 'preset'
        ? `프리셋 상품 인식 완료: ${lookup.product.name}`
        : lookup.source === 'korean_public_api'
          ? `식품안전나라·HACCP 공공데이터 조회 완료: ${lookup.product.name}`
          : `Open Food Facts에서 상품 정보를 불러왔습니다: ${lookup.product.name}`;
    setScannerStatus(statusText);
    renderScanResult();
  } else {
    setScannerStatus(
      `바코드(${trimmed})가 DB에 없습니다. '직접 계산기' 탭에서 포장재를 선택해 바로 계산해 보세요.`,
      true
    );
    state.customProduct.name = `미등록 상품 (${trimmed})`;
    document.getElementById('calc-name').value = state.customProduct.name;
    renderCalculatorResult();
  }
}

// --- Tab 2: Compare ---
function initCompareControls() {
  const leftSelect = document.getElementById('compare-select-left');
  const rightSelect = document.getElementById('compare-select-right');
  const optionsHtml = PRESET_PRODUCTS.map(
    (p) => `<option value="${p.id}">${MATERIALS[p.materialId].emoji} ${escapeHtml(p.name)} (${fmtKrw(p.retailPrice)})</option>`
  ).join('');

  leftSelect.innerHTML = optionsHtml;
  rightSelect.innerHTML = optionsHtml;
  leftSelect.value = state.compareLeft.id;
  rightSelect.value = state.compareRight.id;

  leftSelect.addEventListener('change', () => {
    const found = PRESET_PRODUCTS.find((p) => p.id === leftSelect.value);
    if (found) {
      state.compareLeft = { ...found };
      renderCompare();
    }
  });

  rightSelect.addEventListener('change', () => {
    const found = PRESET_PRODUCTS.find((p) => p.id === rightSelect.value);
    if (found) {
      state.compareRight = { ...found };
      renderCompare();
    }
  });

  document.querySelectorAll('.matchup-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const left = PRESET_PRODUCTS.find((p) => p.id === btn.dataset.left);
      const right = PRESET_PRODUCTS.find((p) => p.id === btn.dataset.right);
      if (left && right) {
        state.compareLeft = { ...left };
        state.compareRight = { ...right };
        leftSelect.value = left.id;
        rightSelect.value = right.id;
        renderCompare();
      }
    });
  });
}

function renderCompare() {
  const leftRes = calculateTruePrice(state.compareLeft, { carbonPricePerTonKrw: state.carbonPricePerTonKrw });
  const rightRes = calculateTruePrice(state.compareRight, { carbonPricePerTonKrw: state.carbonPricePerTonKrw });

  document.getElementById('compare-receipt-left').innerHTML = renderReceiptHtml(state.compareLeft, { compact: true });
  document.getElementById('compare-receipt-right').innerHTML = renderReceiptHtml(state.compareRight, { compact: true });

  const diff = Math.abs(leftRes.totalEnvCost - rightRes.totalEnvCost);
  const annualDiffEok = ((diff * 10_000_000) / 100_000_000).toFixed(1);
  const verdictEl = document.getElementById('compare-verdict');
  if (diff === 0) {
    verdictEl.textContent = '두 상품의 숨은 환경 비용이 동일합니다.';
  } else {
    const greener = leftRes.totalEnvCost < rightRes.totalEnvCost ? state.compareLeft.name : state.compareRight.name;
    verdictEl.innerHTML = `🌱 <strong>${escapeHtml(greener)}</strong> 선택 시 개당 <strong>${fmtKrw(diff)}</strong> 절감 (연 1,000만 개 기준 <strong>${annualDiffEok}억 원</strong> 사회적 비용 격차)`;
  }
}

// --- Tab 3: Packaging Ranking Insights ---
function renderPackagingRanking() {
  const container = document.getElementById('packaging-ranking-table');
  if (!container) return;

  // Pick 1 representative product per distinct packaging material
  const seenMaterials = new Set();
  const reps = [];
  for (const p of PRESET_PRODUCTS) {
    if (!seenMaterials.has(p.materialId)) {
      seenMaterials.add(p.materialId);
      reps.push(p);
    }
  }

  const ranked = reps.map((p) => ({
    product: p,
    result: calculateTruePrice(p, { carbonPricePerTonKrw: state.carbonPricePerTonKrw }),
  })).sort((a, b) => a.result.totalEnvCost - b.result.totalEnvCost);

  const rowsHtml = ranked
    .map(({ product, result }, idx) => {
      const rankClass = idx === 0 ? 'rank-1' : idx === ranked.length - 1 ? 'rank-last' : '';
      const annualEok = (result.annual10MUnitsCostKrw / 100_000_000).toFixed(1);
      return `
        <tr>
          <td><span class="rank-num ${rankClass}">${idx + 1}</span></td>
          <td>
            <strong>${escapeHtml(result.material.shortName)}</strong>
            <div class="receipt-row-sub">예: ${escapeHtml(product.name)}</div>
          </td>
          <td><span class="grade-badge grade-${result.recyclabilityGrade}">${result.recyclabilityGrade}</span></td>
          <td class="mono">${result.effectiveRecyclingRatePct}%</td>
          <td class="mono">${fmtKrw(result.manufacturerEprCost)}</td>
          <td class="mono"><strong>${fmtKrw(result.totalEnvCost)}</strong></td>
          <td class="mono">${annualEok}억 원</td>
        </tr>
      `;
    })
    .join('');

  container.innerHTML = `
    <table class="ranking-table">
      <thead>
        <tr>
          <th>순위</th>
          <th>포장재 유형 (대표 상품)</th>
          <th>재활용 등급</th>
          <th>실질 재활용률</th>
          <th>기업 EPR 부담</th>
          <th>총 숨은 환경비용</th>
          <th>연 1,000만 개 비용</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

// --- Tab 3: Custom Calculator ---
function initCalculatorControls() {
  const matSelect = document.getElementById('calc-material');
  matSelect.innerHTML = Object.values(MATERIALS)
    .map((m) => `<option value="${m.id}">${m.emoji} ${escapeHtml(m.name)}</option>`)
    .join('');

  const syncFromForm = () => {
    state.customProduct.name = document.getElementById('calc-name').value || '사용자 입력 상품';
    state.customProduct.retailPrice = Number(document.getElementById('calc-price').value) || 0;
    state.customProduct.packagingWeightGrams = Number(document.getElementById('calc-weight').value) || 1;
    state.customProduct.materialId = matSelect.value;
    const recPct = Number(document.getElementById('calc-recycled').value);
    state.customProduct.recycledRatio = recPct / 100;
    document.getElementById('calc-recycled-val').textContent = `${recPct}%`;
    renderCalculatorResult();
  };

  matSelect.addEventListener('change', () => {
    const mat = MATERIALS[matSelect.value];
    if (mat) {
      const pct = Math.round(mat.defaultRecycledRatio * 100);
      document.getElementById('calc-recycled').value = pct;
      document.getElementById('calc-recycled-val').textContent = `${pct}%`;
    }
    syncFromForm();
  });

  ['calc-name', 'calc-price', 'calc-weight', 'calc-recycled'].forEach((id) => {
    document.getElementById(id).addEventListener('input', syncFromForm);
  });

  document.getElementById('calc-carbon-price').addEventListener('input', (e) => {
    state.carbonPricePerTonKrw = Number(e.target.value);
    document.getElementById('calc-carbon-val').textContent = fmtKrw(state.carbonPricePerTonKrw);
    renderAll();
  });
}

function renderCalculatorResult() {
  document.getElementById('calc-result-container').innerHTML = renderReceiptHtml(state.customProduct, {
    sourceLabel: '커스텀 시뮬레이션',
  });
}

function renderAll() {
  renderCarbonPresets();
  renderScanResult();
  renderCompare();
  renderPackagingRanking();
  renderCalculatorResult();
}

// --- Bootstrap ---
function init() {
  const scanner = new BarcodeScannerController('barcode-reader', {
    onScan: (decodedText) => handleBarcodeLookup(decodedText),
    onStatusChange: (msg) => setScannerStatus(msg, false),
    onError: (msg) => setScannerStatus(msg, true),
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.tab;
      state.activeTab = target;

      if (target !== 'scan' && scanner.isRunning) {
        await scanner.stopCamera();
        document.getElementById('btn-start-camera').classList.remove('hidden');
        document.getElementById('btn-stop-camera').classList.add('hidden');
        document.getElementById('scanner-placeholder').classList.remove('hidden');
      }

      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.id === `tab-${target}`);
      });
    });
  });

  // Camera buttons
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const placeholder = document.getElementById('scanner-placeholder');

  btnStart.addEventListener('click', async () => {
    placeholder.classList.add('hidden');
    await scanner.startCamera();
    if (scanner.isRunning) {
      btnStart.classList.add('hidden');
      btnStop.classList.remove('hidden');
    } else {
      placeholder.classList.remove('hidden');
    }
  });

  btnStop.addEventListener('click', async () => {
    await scanner.stopCamera();
    btnStart.classList.remove('hidden');
    btnStop.classList.add('hidden');
    placeholder.classList.remove('hidden');
  });

  // Image file barcode scan
  document.getElementById('barcode-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      await scanner.scanImageFile(file);
      e.target.value = '';
    }
  });

  // Manual barcode form
  document.getElementById('manual-barcode-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('manual-barcode-input').value;
    handleBarcodeLookup(val);
  });

  // Live Korean product name search
  const searchForm = document.getElementById('product-search-form');
  const searchInput = document.getElementById('product-search-input');
  const searchBox = document.getElementById('live-search-results');

  searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) return;
    setScannerStatus(`'${q}' 실시간 상품 검색 중...`);
    searchBox.classList.remove('hidden');
    searchBox.innerHTML = `<div class="search-results-header"><span>검색 중...</span></div>`;

    const { results, source } = await searchProductsByName(q, {
      proxyBaseUrl: getActiveProxyUrl(),
    });

    if (!results.length) {
      searchBox.innerHTML = `<div class="search-results-header"><span>'${escapeHtml(q)}' 검색 결과가 없습니다.</span></div>`;
      setScannerStatus(`'${q}' 검색 결과가 없습니다.`, true);
      return;
    }

    setScannerStatus(`'${q}' 검색 결과 ${results.length}건 (${source === 'korean_public_api' ? 'HACCP 공공데이터' : '프리셋'})`);
    searchBox.innerHTML = `
      <div class="search-results-header">
        <span>검색 결과 (${results.length}건) — 클릭하면 진짜 가격을 계산합니다</span>
        <button id="btn-close-search" class="pill-btn" type="button">닫기</button>
      </div>
      <div class="search-results-list">
        ${results
          .map((item, idx) => {
            const thumb = item.imageUrl || getMaterialIllustrationDataUri('pp_cup_composite');
            return `
              <button class="sample-chip search-hit" data-idx="${idx}" type="button">
                <img class="sample-chip-thumb" src="${escapeHtml(thumb)}" alt="" />
                <span class="sample-chip-body">
                  <span class="sample-chip-title">${escapeHtml(item.name)} ${item.capacity ? `(${escapeHtml(item.capacity)})` : ''}</span>
                  <span class="sample-chip-meta">
                    <span>${escapeHtml(item.brand)} · ${escapeHtml(item.category)}</span>
                    <span class="mono">${escapeHtml(item.barcode || '바코드 미등록')}</span>
                  </span>
                </span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;

    document.getElementById('btn-close-search')?.addEventListener('click', () => {
      searchBox.classList.add('hidden');
    });

    searchBox.querySelectorAll('.search-hit').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const picked = results[Number(btn.dataset.idx)];
        if (!picked) return;
        if (picked.barcode) {
          await handleBarcodeLookup(picked.barcode);
          if (state.scannedProduct && !state.scannedProduct.imageUrl && picked.imageUrl) {
            state.scannedProduct.imageUrl = picked.imageUrl;
            renderScanResult();
          }
        } else {
          const inferred = inferMaterialFromKoreanPackaging(`${picked.name} ${picked.category}`);
          const mat = MATERIALS[inferred.materialId];
          state.scannedProduct = {
            id: `search-${Date.now()}`,
            barcode: '',
            name: picked.capacity ? `${picked.name} (${picked.capacity})` : picked.name,
            brand: picked.brand,
            category: picked.category,
            retailPrice: 2000,
            priceIsEstimated: true,
            materialId: inferred.materialId,
            packagingWeightGrams: inferred.packagingWeightGrams,
            recycledRatio: mat.defaultRecycledRatio,
            imageUrl: picked.imageUrl,
            components: [inferred.matchedLabel],
          };
          state.scannedSource = 'korean_public_api';
          setScannerStatus(`HACCP 상품 선택 완료: ${picked.name}`);
          renderScanResult();
        }
      });
    });
  });

  renderCategoryFilters();
  renderSampleBarcodes();
  initCompareControls();
  initCalculatorControls();
  renderAll();

  const refreshProxyStatus = async () => {
    const badge = document.getElementById('api-status-badge');
    if (!badge) return;
    const proxyBaseUrl = getActiveProxyUrl();
    const health = await checkKoreanProxyHealth(proxyBaseUrl);
    if (health.reachable && (health.foodsafetyConfigured || health.haccpConfigured)) {
      const parts = [];
      if (health.foodsafetyConfigured) parts.push('식품안전나라');
      if (health.haccpConfigured) parts.push('HACCP 사진');
      badge.classList.add('connected');
      badge.innerHTML = `<i class="api-dot"></i> ${parts.join(' + ')} 연동됨`;
    } else {
      badge.classList.remove('connected');
      badge.innerHTML = `<i class="api-dot"></i> Open Food Facts 모드 (프록시 설정)`;
    }
  };

  // Proxy settings dialog
  const badgeBtn = document.getElementById('api-status-badge');
  const proxyDialog = document.getElementById('proxy-dialog');
  const proxyInput = document.getElementById('proxy-url-input');
  const proxyForm = document.getElementById('proxy-form');
  const proxyCancel = document.getElementById('btn-proxy-cancel');

  if (badgeBtn && proxyDialog) {
    badgeBtn.addEventListener('click', () => {
      proxyInput.value = getActiveProxyUrl();
      proxyDialog.showModal();
    });
    proxyCancel.addEventListener('click', () => proxyDialog.close());
    proxyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setCustomProxyUrl(proxyInput.value);
      proxyDialog.close();
      await refreshProxyStatus();
    });
  }

  refreshProxyStatus();
}

document.addEventListener('DOMContentLoaded', init);
