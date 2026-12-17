/**
 * True Price — Cloudflare Worker Proxy for Korean Public APIs
 *
 * Keeps API keys safely in Cloudflare Worker Secrets (never exposed in client JS)
 * and serves CORS-enabled JSON endpoints for GitHub Pages / static frontends:
 *   - GET /api/health
 *   - GET /api/product/:barcode
 *
 * Secrets to configure (via Cloudflare Dashboard or `npx wrangler secret put`):
 *   - FOODSAFETY_API_KEY  (식품안전나라 C005 + I1250)
 *   - DATA_GO_KR_API_KEY  (공공데이터포털 HACCP CertImgListServiceV3)
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store',
      ...CORS_HEADERS,
    },
  });
}

async function fetchJsonWithTimeout(url, ms = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function lookupKoreanPublicApis(barcode, env) {
  const foodsafetyKey = (env.FOODSAFETY_API_KEY || '').trim();
  const dataGoKrKey = (env.DATA_GO_KR_API_KEY || '').trim();

  let name = '';
  let brand = '';
  let category = '';
  let reportNo = '';
  let packagingRaw = '';
  let imageUrl = null;
  let capacity = '';

  if (foodsafetyKey) {
    // 1. C005: 바코드 연계 제품정보
    const c005Url = `https://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(foodsafetyKey)}/C005/json/1/5/BAR_CD=${encodeURIComponent(barcode)}`;
    const c005 = await fetchJsonWithTimeout(c005Url);
    const row = c005?.C005?.row?.[0];
    if (row) {
      name = row.PRDLST_NM || '';
      brand = row.BSSH_NM || '';
      category = row.PRDLST_DCNM || '';
      reportNo = row.PRDLST_REPORT_NO || '';
    }

    // 2. I1250: 품목제조보고 (포장재질 FRMLC_MTRQLT)
    if (reportNo) {
      const i1250Url = `https://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(foodsafetyKey)}/I1250/json/1/5/PRDLST_REPORT_NO=${encodeURIComponent(reportNo)}`;
      const i1250 = await fetchJsonWithTimeout(i1250Url);
      const reportRow = i1250?.I1250?.row?.[0];
      if (reportRow) {
        packagingRaw = reportRow.FRMLC_MTRQLT || '';
        if (!name && reportRow.PRDLST_NM) name = reportRow.PRDLST_NM;
        if (!brand && reportRow.BSSH_NM) brand = reportRow.BSSH_NM;
      }
    }
  }

  // 3. 공공데이터포털 HACCP 제품이미지 API
  if (dataGoKrKey) {
    const keyParam = dataGoKrKey.includes('%') ? dataGoKrKey : encodeURIComponent(dataGoKrKey);
    const queries = [];
    if (reportNo) queries.push(`prdlstReportNo=${encodeURIComponent(reportNo)}`);
    queries.push(`barcode=${encodeURIComponent(barcode)}`);
    if (name) queries.push(`prdlstNm=${encodeURIComponent(name)}`);

    for (const queryField of queries) {
      const haccpUrl = `https://apis.data.go.kr/B553748/CertImgListServiceV3/getCertImgListServiceV3?serviceKey=${keyParam}&ServiceKey=${keyParam}&returnType=json&pageNo=1&numOfRows=5&${queryField}`;
      const haccp = await fetchJsonWithTimeout(haccpUrl);
      const body = haccp?.response?.body || haccp?.body;
      const rawItems = body?.items;
      const first = Array.isArray(rawItems) ? rawItems[0]?.item || rawItems[0] : rawItems?.item || null;
      if (first) {
        imageUrl = first.imgurl1 || first.imgUrl1 || first.imgurl2 || first.metaImg || null;
        if (imageUrl && imageUrl.startsWith('http://')) {
          imageUrl = imageUrl.replace(/^http:\/\//, 'https://');
        }
        if (!name && first.prdlstNm) name = first.prdlstNm;
        if (!brand && first.manufacture) brand = first.manufacture;
        if (!category && first.prdkind) category = first.prdkind;
        if (first.capacity) capacity = first.capacity;
        if (imageUrl || name) break;
      }
    }
  }

  if (!name && !imageUrl) {
    return { found: false, source: 'korean_public_api', barcode };
  }

  return {
    found: true,
    source: 'korean_public_api',
    barcode,
    name: capacity && !name.includes(capacity) ? `${name} (${capacity})` : name || `상품 (${barcode})`,
    brand: brand || '식약처 공공데이터 조회',
    category: category || '가공식품',
    reportNo,
    packagingRaw,
    imageUrl,
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        runtime: 'cloudflare-workers',
        foodsafetyConfigured: Boolean((env.FOODSAFETY_API_KEY || '').trim()),
        haccpConfigured: Boolean((env.DATA_GO_KR_API_KEY || '').trim()),
      });
    }

    if (url.pathname.startsWith('/api/product/')) {
      const barcode = decodeURIComponent(url.pathname.slice('/api/product/'.length)).replace(/\s+/g, '');
      if (!barcode) {
        return jsonResponse({ found: false, error: 'Missing barcode' }, 400);
      }
      if (!(env.FOODSAFETY_API_KEY || '').trim() && !(env.DATA_GO_KR_API_KEY || '').trim()) {
        return jsonResponse({ found: false, error: 'Worker API secrets not configured' }, 503);
      }
      const result = await lookupKoreanPublicApis(barcode, env);
      return jsonResponse(result, 200);
    }

    return jsonResponse({
      name: 'true-price-api-proxy',
      endpoints: ['/api/health', '/api/product/:barcode'],
    });
  },
};
