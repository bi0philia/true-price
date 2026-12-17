/**
 * True Price KR — Zero-dependency Local Server & Korean Public API Proxy
 *
 * Serves the static web app AND proxies requests to:
 *   1) 식품안전나라 Open API (C005 바코드연계 + I1250 품목제조보고 포장재질)
 *   2) 공공데이터포털 HACCP 제품이미지 API (CertImgListServiceV3)
 *
 * Usage:
 *   1. Copy .env.example -> .env and fill in FOODSAFETY_API_KEY / DATA_GO_KR_API_KEY
 *   2. Run: node server.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (no external dependencies)
function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT || 8765);
const FOODSAFETY_KEY = (process.env.FOODSAFETY_API_KEY || '').trim();
const DATA_GO_KR_KEY = (process.env.DATA_GO_KR_API_KEY || '').trim();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

async function fetchJsonWithTimeout(url, ms = 6000) {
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

/**
 * Query Korean public APIs by barcode:
 *   C005 (barcode -> product + reportNo)
 *   -> I1250 (reportNo -> real packaging material FRMLC_MTRQLT)
 *   -> HACCP CertImgListServiceV3 (reportNo/barcode -> product image URL)
 */
async function lookupKoreanPublicApis(barcode) {
  let name = '';
  let brand = '';
  let category = '';
  let reportNo = '';
  let packagingRaw = '';
  let imageUrl = null;
  let capacity = '';

  if (FOODSAFETY_KEY) {
    // 1. C005: 바코드 연계 제품정보
    const c005Url = `http://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(FOODSAFETY_KEY)}/C005/json/1/5/BAR_CD=${encodeURIComponent(barcode)}`;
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
      const i1250Url = `http://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(FOODSAFETY_KEY)}/I1250/json/1/5/PRDLST_REPORT_NO=${encodeURIComponent(reportNo)}`;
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
  if (DATA_GO_KR_KEY) {
    const keyParam = DATA_GO_KR_KEY.includes('%') ? DATA_GO_KR_KEY : encodeURIComponent(DATA_GO_KR_KEY);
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

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    });
    res.end();
    return;
  }

  // API: Health check
  if (urlObj.pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      foodsafetyConfigured: Boolean(FOODSAFETY_KEY),
      haccpConfigured: Boolean(DATA_GO_KR_KEY),
    });
  }

  // API: Korean barcode lookup
  if (urlObj.pathname.startsWith('/api/product/')) {
    const barcode = decodeURIComponent(urlObj.pathname.slice('/api/product/'.length)).replace(/\s+/g, '');
    if (!barcode) {
      return sendJson(res, 400, { found: false, error: 'Missing barcode' });
    }
    if (!FOODSAFETY_KEY && !DATA_GO_KR_KEY) {
      return sendJson(res, 503, {
        found: false,
        error: 'API keys not configured in .env',
      });
    }
    const result = await lookupKoreanPublicApis(barcode);
    return sendJson(res, 200, result);
  }

  // Static file server
  const safePath = path.normalize(urlObj.pathname === '/' ? '/index.html' : urlObj.pathname).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(__dirname, safePath);

  if (!filePath.startsWith(__dirname) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`True Price KR server running at http://127.0.0.1:${PORT}`);
  console.log(`  - 식품안전나라 API (C005/I1250): ${FOODSAFETY_KEY ? '연결됨' : '미설정 (.env 확인)'}`);
  console.log(`  - 공공데이터포털 HACCP 이미지 API: ${DATA_GO_KR_KEY ? '연결됨' : '미설정 (.env 확인)'}`);
});
