import { PRESET_PRODUCTS, MATERIALS } from './data.js';
import { inferMaterialFromOpenFoodFacts, inferMaterialFromKoreanPackaging } from './engine.js';

const OFF_API_BASE = 'https://world.openfoodfacts.org/api/v2/product';

/**
 * Check whether the Korean public API proxy is reachable and configured.
 */
export async function checkKoreanProxyHealth(proxyBaseUrl = '') {
  const base = proxyBaseUrl.replace(/\/+$/, '');
  const url = `${base}/api/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { reachable: false, foodsafetyConfigured: false, haccpConfigured: false };
    const data = await res.json();
    return {
      reachable: Boolean(data?.ok),
      foodsafetyConfigured: Boolean(data?.foodsafetyConfigured),
      haccpConfigured: Boolean(data?.haccpConfigured),
    };
  } catch {
    clearTimeout(timer);
    return { reachable: false, foodsafetyConfigured: false, haccpConfigured: false };
  }
}

/**
 * Live search Korean products by name via proxy (/api/search?q=...) with
 * Open Food Facts search fallback.
 */
export async function searchProductsByName(query, { proxyBaseUrl = '' } = {}) {
  const q = String(query || '').trim();
  if (!q) return { results: [], source: 'empty' };

  // 1. Try Korean Public API Proxy (HACCP)
  try {
    const base = proxyBaseUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.results) && data.results.length > 0) {
        return { results: data.results, source: 'korean_public_api' };
      }
    }
  } catch {
    // Fall through to Open Food Facts
  }

  // 2. Fallback: local preset filter + Open Food Facts search
  const localMatches = PRESET_PRODUCTS.filter(
    (p) => p.name.toLowerCase().includes(q.toLowerCase()) || p.brand.toLowerCase().includes(q.toLowerCase())
  ).map((p) => ({
    barcode: p.barcode,
    name: p.name,
    brand: p.brand,
    category: p.category,
    capacity: '',
    imageUrl: p.imageUrl,
    presetId: p.id,
  }));

  return { results: localMatches, source: 'preset' };
}

/**
 * Look up a product by barcode:
 * 1) Local Korean convenience store presets
 * 2) Korean Public API Proxy (식품안전나라 C005/I1250 + HACCP 제품이미지) if reachable
 * 3) Open Food Facts API v2 fallback
 */
export async function lookupProductByBarcode(rawCode, { proxyBaseUrl = '' } = {}) {
  const barcode = String(rawCode || '').replace(/\s+/g, '').trim();
  if (!barcode) {
    return { found: false, source: 'empty', barcode: '' };
  }

  // 1. Local preset match
  const preset = PRESET_PRODUCTS.find((p) => p.barcode === barcode);
  if (preset) {
    return {
      found: true,
      source: 'preset',
      product: { ...preset },
    };
  }

  // 2. Korean Public API Proxy (if available)
  try {
    const base = proxyBaseUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    const krRes = await fetch(`${base}/api/product/${encodeURIComponent(barcode)}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (krRes.ok) {
      const krData = await krRes.json();
      if (krData?.found) {
        const inferred = inferMaterialFromKoreanPackaging(krData.packagingRaw);
        const mat = MATERIALS[inferred.materialId];
        return {
          found: true,
          source: 'korean_public_api',
          product: {
            id: `kr-${barcode}`,
            barcode,
            name: krData.name,
            brand: krData.brand,
            category: krData.category,
            retailPrice: 2000,
            priceIsEstimated: true,
            materialId: inferred.materialId,
            packagingWeightGrams: inferred.packagingWeightGrams,
            recycledRatio: mat.defaultRecycledRatio,
            components: [
              krData.packagingRaw
                ? `식약처 신고 포장재질: ${krData.packagingRaw}`
                : inferred.matchedLabel,
            ],
            imageUrl: krData.imageUrl || null,
          },
        };
      }
    }
  } catch {
    // Proxy unavailable on static hosting; fall through to Open Food Facts
  }

  // 3. Open Food Facts API v2 lookup
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);

  try {
    const url = `${OFF_API_BASE}/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_ko,brands,quantity,packaging,packaging_tags,ecoscore_grade,image_front_small_url`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return { found: false, source: 'not_found', barcode };
    }

    const data = await res.json();
    if (data.status !== 1 || !data.product) {
      return { found: false, source: 'not_found', barcode };
    }

    const off = data.product;
    const inferred = inferMaterialFromOpenFoodFacts(off);
    const mat = MATERIALS[inferred.materialId];
    const name = off.product_name_ko || off.product_name || `상품 (${barcode})`;
    const qty = off.quantity ? ` (${off.quantity})` : '';

    return {
      found: true,
      source: 'openfoodfacts',
      product: {
        id: `off-${barcode}`,
        barcode,
        name: `${name}${qty}`,
        brand: off.brands || 'Open Food Facts 조회',
        category: '스캔 상품',
        retailPrice: 2000,
        priceIsEstimated: true,
        materialId: inferred.materialId,
        packagingWeightGrams: inferred.packagingWeightGrams,
        recycledRatio: mat.defaultRecycledRatio,
        components: [
          off.packaging ? `포장 정보: ${off.packaging}` : inferred.matchedLabel,
        ],
        ecoscoreGrade: off.ecoscore_grade ? String(off.ecoscore_grade).toUpperCase() : null,
        imageUrl: off.image_front_small_url || null,
      },
    };
  } catch (err) {
    clearTimeout(timeoutId);
    return {
      found: false,
      source: err?.name === 'AbortError' ? 'timeout' : 'network_error',
      barcode,
    };
  }
}

/**
 * Wrapper around html5-qrcode for live camera scanning and image-file scanning.
 */
export class BarcodeScannerController {
  constructor(elementId, { onScan, onStatusChange, onError }) {
    this.elementId = elementId;
    this.onScan = onScan;
    this.onStatusChange = onStatusChange;
    this.onError = onError;
    this.instance = null;
    this.isRunning = false;
    this.lastCode = null;
    this.lastScanTime = 0;
  }

  _ensureLibrary() {
    if (typeof window.Html5Qrcode === 'undefined') {
      throw new Error('바코드 스캐너 라이브러리를 불러오지 못했습니다. 네트워크 연결을 확인하거나 수동 입력을 사용해 주세요.');
    }
    if (!this.instance) {
      this.instance = new window.Html5Qrcode(this.elementId, { verbose: false });
    }
    return this.instance;
  }

  async startCamera() {
    if (this.isRunning) return;
    try {
      const scanner = this._ensureLibrary();
      this.onStatusChange?.('카메라를 시작하는 중...');

      const formats = window.Html5QrcodeSupportedFormats
        ? [
            window.Html5QrcodeSupportedFormats.EAN_13,
            window.Html5QrcodeSupportedFormats.EAN_8,
            window.Html5QrcodeSupportedFormats.UPC_A,
            window.Html5QrcodeSupportedFormats.UPC_E,
            window.Html5QrcodeSupportedFormats.CODE_128,
            window.Html5QrcodeSupportedFormats.QR_CODE,
          ]
        : undefined;

      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 260, height: 140 },
          aspectRatio: 1.5,
          formatsToSupport: formats,
        },
        (decodedText) => {
          const now = Date.now();
          if (decodedText === this.lastCode && now - this.lastScanTime < 2500) {
            return;
          }
          this.lastCode = decodedText;
          this.lastScanTime = now;
          this.onScan?.(decodedText);
        },
        () => {}
      );

      this.isRunning = true;
      this.onStatusChange?.('바코드를 사각형 프레임 안에 비춰주세요');
    } catch (err) {
      this.isRunning = false;
      const msg =
        err?.name === 'NotAllowedError'
          ? '카메라 권한이 거부되었습니다. 브라우저 설정에서 카메라를 허용하거나 이미지 업로드·수동 입력을 이용해 주세요.'
          : err?.message || '카메라를 열 수 없습니다. (HTTPS 또는 localhost 환경인지 확인해 주세요)';
      this.onError?.(msg);
    }
  }

  async stopCamera() {
    if (!this.isRunning || !this.instance) return;
    try {
      await this.instance.stop();
      await this.instance.clear();
    } catch {
      // Safe cleanup
    } finally {
      this.isRunning = false;
      this.onStatusChange?.('카메라가 중지되었습니다');
    }
  }

  async scanImageFile(file) {
    if (!file) return;
    try {
      if (this.isRunning) {
        await this.stopCamera();
      }
      const scanner = this._ensureLibrary();
      this.onStatusChange?.('이미지에서 바코드를 인식하는 중...');
      const decodedText = await scanner.scanFile(file, false);
      this.onStatusChange?.(`바코드 인식 완료: ${decodedText}`);
      this.onScan?.(decodedText);
    } catch {
      this.onError?.('이미지에서 바코드를 찾지 못했습니다. 바코드가 선명하게 찍힌 사진을 선택하거나 숫자를 직접 입력해 주세요.');
    }
  }
}
