import { MATERIALS } from './data.js';

/**
 * Clamp a numeric value into [min, max].
 */
function clamp(value, min, max) {
  return Math.min(Math.max(Number(value) || 0, min), max);
}

/**
 * Calculate the True Price (환경 비용 포함 진짜 가격) of a packaged product.
 *
 * @param {Object} product
 * @param {number} product.retailPrice - Retail price in KRW
 * @param {string} product.materialId - Key from MATERIALS
 * @param {number} product.packagingWeightGrams - Packaging weight in grams
 * @param {number} [product.recycledRatio] - Share of recycled feedstock (0..1)
 * @param {Object} [options]
 * @param {number} [options.carbonPricePerTonKrw=260000] - KRW per metric ton CO2e
 * @returns {Object} Full itemized True Price breakdown
 */
export function calculateTruePrice(product, options = {}) {
  const material = MATERIALS[product.materialId] || MATERIALS.pp_cup_composite;
  const retailPrice = Math.max(0, Math.round(Number(product.retailPrice) || 0));
  const weightGrams = clamp(product.packagingWeightGrams, 1, 5000);
  const weightKg = weightGrams / 1000;

  const recycledRatio = clamp(
    product.recycledRatio !== undefined ? product.recycledRatio : material.defaultRecycledRatio,
    0,
    1
  );

  const carbonPricePerTonKrw = clamp(
    options.carbonPricePerTonKrw !== undefined ? options.carbonPricePerTonKrw : 260000,
    0,
    2000000
  );
  const carbonPricePerKgKrw = carbonPricePerTonKrw / 1000;

  // 1. Manufacturing & transport carbon footprint (kg CO2e)
  // Blends virgin vs recycled feedstock intensity + modest transport factor (~0.12 kgCO2e/kg)
  const blendedMaterialIntensity =
    material.virginCarbonKgPerKg * (1 - recycledRatio) +
    material.recycledCarbonKgPerKg * recycledRatio;
  const transportIntensity = 0.12;
  const manufacturingCarbonKg = weightKg * (blendedMaterialIntensity + transportIntensity);

  // 2. End-of-life incineration carbon footprint for unrecycled fraction
  const unrecycledFraction = 1 - material.effectiveRecyclingRate;
  const disposalCarbonKg = weightKg * unrecycledFraction * material.incinerationCarbonKgPerKg;
  const totalCarbonKg = manufacturingCarbonKg + disposalCarbonKg;

  // 3. Monetized costs (KRW)
  const manufacturingCarbonCost = Math.round(manufacturingCarbonKg * carbonPricePerKgKrw);
  const disposalCarbonCost = Math.round(disposalCarbonKg * carbonPricePerKgKrw);

  const eprStatutoryFee =
    weightKg *
    material.eprFeeKrwPerKg *
    (material.eprObligationRate ?? 1) *
    (material.eprSurchargeMultiplier ?? 1);

  const manufacturerEprCost = Math.round(eprStatutoryFee);
  const eprAndCollectionCost = Math.round(eprStatutoryFee + material.unitCollectionKrw);

  const disposalExternalityCost = Math.round(
    unrecycledFraction * material.unrecycledExternalityKrw + disposalCarbonCost
  );

  const totalEnvCost = manufacturingCarbonCost + eprAndCollectionCost + disposalExternalityCost;
  const societyBurdenCost = Math.max(0, totalEnvCost - manufacturerEprCost);
  const truePrice = retailPrice + totalEnvCost;
  const envCostRatio = retailPrice > 0 ? Number(((totalEnvCost / retailPrice) * 100).toFixed(1)) : 0;

  const insights = buildInsights({
    material,
    recycledRatio,
    weightGrams,
    manufacturingCarbonCost,
    disposalExternalityCost,
    totalEnvCost,
  });

  return {
    material,
    retailPrice,
    weightGrams,
    recycledRatio,
    carbonPricePerTonKrw,
    manufacturingCarbonGrams: Math.round(manufacturingCarbonKg * 1000),
    disposalCarbonGrams: Math.round(disposalCarbonKg * 1000),
    totalCarbonGrams: Math.round(totalCarbonKg * 1000),
    manufacturingCarbonCost,
    manufacturerEprCost,
    societyBurdenCost,
    eprAndCollectionCost,
    disposalExternalityCost,
    totalEnvCost,
    annual10MUnitsCostKrw: totalEnvCost * 10_000_000,
    truePrice,
    envCostRatio,
    recyclabilityGrade: material.grade,
    effectiveRecyclingRatePct: Math.round(material.effectiveRecyclingRate * 100),
    insights,
  };
}

/**
 * Generate concise contextual insights explaining what drives the environmental cost.
 */
function buildInsights({
  material,
  recycledRatio,
  weightGrams,
  manufacturingCarbonCost,
  disposalExternalityCost,
}) {
  const notes = [];

  if (material.id === 'aluminum_can' && recycledRatio < 0.25) {
    notes.push('신재 알루미늄 비중이 높아 제조 단계 탄소비용이 큽니다. 재생 비율을 80%로 높이면 제조 탄소가 크게 줄어듭니다.');
  } else if (material.id === 'aluminum_can' && recycledRatio >= 0.7) {
    notes.push('재생 알루미늄 비중이 높아 제조 탄소와 폐기 비용이 모두 매우 낮은 편입니다.');
  }

  if (material.id === 'pp_cup_composite' || material.id === 'aseptic_pack') {
    notes.push('복합 재질 구조로 실질 재활용률이 낮아, 미재활용 소각·매립 외부비용이 큰 비중을 차지합니다.');
  }

  if (material.id === 'glass_bottle' && weightGrams >= 150) {
    notes.push('유리는 재활용 가능하지만 용기가 무거워 제조·운송 탄소와 수거 비용이 높게 계산됩니다.');
  }

  if (manufacturingCarbonCost > disposalExternalityCost && notes.length === 0) {
    notes.push('폐기 단계보다 원료 채굴·가공 단계의 탄소 배출이 환경 비용의 핵심 요인입니다.');
  } else if (notes.length === 0) {
    notes.push('재활용 선별 및 미회수 폐기물 처리 비용이 환경 비용의 주요 비중을 차지합니다.');
  }

  return notes;
}

/**
 * Map Open Food Facts packaging tags/text to our internal materialId & estimated weight.
 *
 * @param {Object} offProduct - Raw product object from Open Food Facts API v2
 * @returns {{ materialId: string, packagingWeightGrams: number, matchedLabel: string }}
 */
export function inferMaterialFromOpenFoodFacts(offProduct) {
  const tags = [
    ...(Array.isArray(offProduct?.packaging_tags) ? offProduct.packaging_tags : []),
    String(offProduct?.packaging || ''),
  ]
    .join(' ')
    .toLowerCase();

  if (tags.includes('tetra') || tags.includes('aseptic') || tags.includes('brick') || tags.includes('carton')) {
    return { materialId: 'aseptic_pack', packagingWeightGrams: 14, matchedLabel: '멸균팩/종이팩 추정' };
  }
  if (tags.includes('aluminum') || tags.includes('aluminium') || tags.includes('alu')) {
    return { materialId: 'aluminum_can', packagingWeightGrams: 14, matchedLabel: '알루미늄 캔 추정' };
  }
  if (tags.includes('steel') || tags.includes('tin') || tags.includes('can')) {
    return { materialId: 'steel_can', packagingWeightGrams: 26, matchedLabel: '캔 용기 추정' };
  }
  if (tags.includes('glass') || tags.includes('verre')) {
    return { materialId: 'glass_bottle', packagingWeightGrams: 210, matchedLabel: '유리병 추정' };
  }
  if (tags.includes('pet') || tags.includes('bottle') || tags.includes('bouteille')) {
    return { materialId: 'pet_clear', packagingWeightGrams: 25, matchedLabel: '페트병 추정' };
  }
  return { materialId: 'pp_cup_composite', packagingWeightGrams: 22, matchedLabel: '복합 플라스틱 추정' };
}

/**
 * Map Korean FoodSafetyKorea packaging material string (FRMLC_MTRQLT)
 * into our internal materialId & estimated packaging weight.
 *
 * @param {string} rawText - e.g. "폴리프로필렌(PP), 알루미늄호일" or "알루미늄캔"
 * @returns {{ materialId: string, packagingWeightGrams: number, matchedLabel: string }}
 */
export function inferMaterialFromKoreanPackaging(rawText) {
  const text = String(rawText || '').toLowerCase();

  if (text.includes('멸균') || text.includes('테트라') || (text.includes('종이') && text.includes('알루미늄'))) {
    return { materialId: 'aseptic_pack', packagingWeightGrams: 13, matchedLabel: '멸균팩 (식약처 포장재질)' };
  }
  if (text.includes('알루미늄') && (text.includes('캔') || !text.includes('폴리'))) {
    return { materialId: 'aluminum_can', packagingWeightGrams: 14, matchedLabel: '알루미늄 캔 (식약처 포장재질)' };
  }
  if (text.includes('철') || text.includes('스틸') || text.includes('주석') || text.includes('캔')) {
    return { materialId: 'steel_can', packagingWeightGrams: 26, matchedLabel: '스틸 캔 (식약처 포장재질)' };
  }
  if (text.includes('유리')) {
    return { materialId: 'glass_bottle', packagingWeightGrams: 210, matchedLabel: '유리병 (식약처 포장재질)' };
  }
  if (text.includes('페트') || text.includes('pet') || text.includes('폴리에틸렌테레프탈레이트')) {
    return { materialId: 'pet_clear', packagingWeightGrams: 25, matchedLabel: '페트병 (식약처 포장재질)' };
  }
  return { materialId: 'pp_cup_composite', packagingWeightGrams: 23, matchedLabel: '복합 플라스틱 (식약처 포장재질)' };
}
