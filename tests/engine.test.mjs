import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTruePrice,
  inferMaterialFromOpenFoodFacts,
  inferMaterialFromKoreanPackaging,
} from '../src/engine.js';
import { PRESET_PRODUCTS } from '../src/data.js';

test('Composite plastic cup coffee has higher total environmental cost than recycled aluminum can coffee', () => {
  const cup = PRESET_PRODUCTS.find((p) => p.id === 'cup-coffee-250');
  const can = PRESET_PRODUCTS.find((p) => p.id === 'al-can-coffee-240');

  const cupResult = calculateTruePrice(cup, { carbonPricePerTonKrw: 260000 });
  const canResult = calculateTruePrice(can, { carbonPricePerTonKrw: 260000 });

  assert.ok(cupResult.totalEnvCost > canResult.totalEnvCost, 'Cup coffee should have higher env cost than 55%-recycled aluminum can');
  assert.equal(cupResult.truePrice, cupResult.retailPrice + cupResult.totalEnvCost);
  assert.equal(canResult.truePrice, canResult.retailPrice + canResult.totalEnvCost);
  assert.equal(cupResult.manufacturerEprCost + cupResult.societyBurdenCost, cupResult.totalEnvCost);
  assert.ok(cupResult.societyBurdenCost > cupResult.manufacturerEprCost * 5, 'Society bears far more cost than manufacturer EPR');
});

test('Virgin aluminum can has much higher manufacturing carbon than 85% recycled aluminum can', () => {
  const virgin = calculateTruePrice(
    { retailPrice: 1600, materialId: 'aluminum_can', packagingWeightGrams: 13, recycledRatio: 0 },
    { carbonPricePerTonKrw: 260000 }
  );
  const recycled = calculateTruePrice(
    { retailPrice: 1600, materialId: 'aluminum_can', packagingWeightGrams: 13, recycledRatio: 0.85 },
    { carbonPricePerTonKrw: 260000 }
  );

  assert.ok(virgin.manufacturingCarbonGrams > recycled.manufacturingCarbonGrams * 4);
  assert.ok(virgin.manufacturingCarbonCost > recycled.manufacturingCarbonCost);
});

test('Carbon price scaling increases manufacturing carbon cost proportionally', () => {
  const cup = PRESET_PRODUCTS[0];
  const lowCarbon = calculateTruePrice(cup, { carbonPricePerTonKrw: 15000 });
  const highCarbon = calculateTruePrice(cup, { carbonPricePerTonKrw: 260000 });

  assert.ok(highCarbon.manufacturingCarbonCost > lowCarbon.manufacturingCarbonCost);
  assert.ok(highCarbon.totalEnvCost > lowCarbon.totalEnvCost);
});

test('Open Food Facts material inference maps common packaging tags accurately', () => {
  assert.equal(
    inferMaterialFromOpenFoodFacts({ packaging_tags: ['en:aluminium-can'] }).materialId,
    'aluminum_can'
  );
  assert.equal(
    inferMaterialFromOpenFoodFacts({ packaging_tags: ['en:glass-bottle'] }).materialId,
    'glass_bottle'
  );
  assert.equal(
    inferMaterialFromOpenFoodFacts({ packaging_tags: ['en:tetra-pak'] }).materialId,
    'aseptic_pack'
  );
  assert.equal(
    inferMaterialFromOpenFoodFacts({ packaging_tags: ['en:plastic-bottle', 'en:pet'] }).materialId,
    'pet_clear'
  );
});

test('Korean FoodSafetyKorea packaging text (FRMLC_MTRQLT) maps accurately', () => {
  assert.equal(inferMaterialFromKoreanPackaging('폴리프로필렌(PP), 알루미늄호일').materialId, 'pp_cup_composite');
  assert.equal(inferMaterialFromKoreanPackaging('알루미늄캔').materialId, 'aluminum_can');
  assert.equal(inferMaterialFromKoreanPackaging('폴리에틸렌테레프탈레이트(PET)').materialId, 'pet_clear');
  assert.equal(inferMaterialFromKoreanPackaging('유리병').materialId, 'glass_bottle');
  assert.equal(inferMaterialFromKoreanPackaging('종이팩(멸균팩), 알루미늄').materialId, 'aseptic_pack');
});
