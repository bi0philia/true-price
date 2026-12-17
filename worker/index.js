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
  }

  // 2 & 3. Run I1250 (packaging) and HACCP (photo) in parallel with tight timeouts
  const i1250Promise =
    foodsafetyKey && reportNo
      ? fetchJsonWithTimeout(
          `https://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(foodsafetyKey)}/I1250/json/1/5/PRDLST_REPORT_NO=${encodeURIComponent(reportNo)}`,
          4000
        )
      : Promise.resolve(null);

    const haccpPromise = dataGoKrKey
      ? (async () => {
          const keyParam = dataGoKrKey.includes('%') ? dataGoKrKey : encodeURIComponent(dataGoKrKey);
          const queries = [];
          if (reportNo) queries.push(`prdlstReportNo=${encodeURIComponent(reportNo)}`);
          queries.push(`barcode=${encodeURIComponent(barcode)}`);
          if (name) queries.push(`prdlstNm=${encodeURIComponent(name)}`);

          const results = await Promise.all(
            queries.map((q) =>
              fetchJsonWithTimeout(
                `https://apis.data.go.kr/B553748/CertImgListServiceV3/getCertImgListServiceV3?serviceKey=${keyParam}&ServiceKey=${keyParam}&returnType=json&pageNo=1&numOfRows=3&${q}`,
                3500
              )
            )
          );
          for (const haccp of results) {
            const body = haccp?.response?.body || haccp?.body;
            const rawItems = body?.items;
            const first = Array.isArray(rawItems) ? rawItems[0]?.item || rawItems[0] : rawItems?.item || null;
            if (first) return first;
          }
          return null;
        })()
      : Promise.resolve(null);

    const [i1250, haccpItem] = await Promise.all([i1250Promise, haccpPromise]);

    const reportRow = i1250?.I1250?.row?.[0];
    if (reportRow) {
      packagingRaw = reportRow.FRMLC_MTRQLT || '';
      if (!name && reportRow.PRDLST_NM) name = reportRow.PRDLST_NM;
      if (!brand && reportRow.BSSH_NM) brand = reportRow.BSSH_NM;
    }

    if (haccpItem) {
      imageUrl = haccpItem.imgurl1 || haccpItem.imgUrl1 || haccpItem.imgurl2 || haccpItem.metaImg || null;
      if (imageUrl && imageUrl.startsWith('http://')) {
        imageUrl = imageUrl.replace(/^http:\/\//, 'https://');
      }
      if (!name && haccpItem.prdlstNm) name = haccpItem.prdlstNm;
      if (!brand && haccpItem.manufacture) brand = haccpItem.manufacture;
      if (!category && haccpItem.prdkind) category = haccpItem.prdkind;
      if (haccpItem.capacity) capacity = haccpItem.capacity;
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

async function searchKoreanProducts(query, env) {
  const dataGoKrKey = (env.DATA_GO_KR_API_KEY || '').trim();
  if (!dataGoKrKey || !query) return { results: [] };

  const keyParam = dataGoKrKey.includes('%') ? dataGoKrKey : encodeURIComponent(dataGoKrKey);
  const url = `https://apis.data.go.kr/B553748/CertImgListServiceV3/getCertImgListServiceV3?serviceKey=${keyParam}&ServiceKey=${keyParam}&returnType=json&pageNo=1&numOfRows=12&prdlstNm=${encodeURIComponent(query)}`;
  const haccp = await fetchJsonWithTimeout(url, 6000);
  const body = haccp?.response?.body || haccp?.body;
  const rawItems = body?.items;
  const list = Array.isArray(rawItems) ? rawItems : rawItems?.item ? [rawItems.item] : [];

  const seen = new Set();
  const results = [];
  for (const entry of list) {
    const it = entry?.item || entry;
    if (!it?.prdlstNm) continue;
    const key = `${it.prdlstNm}|${it.barcode || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let img = it.imgurl1 || it.imgUrl1 || it.imgurl2 || it.metaImg || null;
    if (img && img.startsWith('http://')) {
      img = img.replace(/^http:\/\//, 'https://');
    }
    const cleanBarcode = /^\d{8,14}$/.test(String(it.barcode || '').trim())
      ? String(it.barcode).trim()
      : '';

    results.push({
      barcode: cleanBarcode,
      reportNo: it.prdlstReportNo || '',
      name: it.prdlstNm,
      brand: (it.manufacture || '').split(/[\s,_(-]/)[0] || '국내 제조사',
      category: it.prdkind || '가공식품',
      capacity: it.capacity && it.capacity !== '알수없음' ? it.capacity : '',
      imageUrl: img,
    });
  }

  return { results };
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

    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return jsonResponse({ results: [] }, 200);
      const data = await searchKoreanProducts(q, env);
      return jsonResponse(data, 200);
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
