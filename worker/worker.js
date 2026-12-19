/* =====================================================================
   ملخّص المنهج — Cloudflare Worker
   ---------------------------------------------------------------------
   الصفحة (تطبيق المذكرات) بتبعت هنا ملف PDF أو صور، والـWorker بيبعتهم
   لچيميناي ويرجّع الملخص نص. مفتاح چيميناي متخزّن هنا كـ«سر» (Secret)
   اسمه GEMINI_API_KEY، وعمره ما بيوصل للمتصفح ولا بيظهر في الكود.

   المسارات:
     GET  /            → حالة الـWorker (لو المفتاح متظبّط ولا لأ)
     POST /summarize   → { files:[{mime, data}], length:'short'|'medium'|'long' }

   الردود كلها JSON:
     { ok:true, summary:"..." }
     { ok:false, code:"limit"|"bad_input"|"too_big"|"not_configured"|"upstream"|"busy", message:"..." }
   ===================================================================== */

const MODEL = 'gemini-3.5-flash-lite';          // موديل خفيف ورخيص، بيقرا PDF وصور
const API = 'https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent';

const MAX_TOTAL_BYTES = 12 * 1024 * 1024;       // ١٢ ميجا لكل الطلب (چيميناي بيقبل لحد ٢٠)
const MAX_FILES = 20;

const ALLOWED_ORIGINS = [
  'https://abdallah-awd.github.io'
];

/* بنسمح كمان بأي بورت محلي وقت التطوير (localhost / 127.0.0.1) */
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const OK_MIME = [
  'application/pdf',
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif'
];

const LENGTHS = {
  short:  'الملخص كله في صفحة واحدة بس (~٤٠٠ كلمة).',
  medium: 'الملخص في صفحتين (~٨٠٠ كلمة).',
  long:   'الملخص في ٣ صفحات (~١٢٠٠ كلمة).'
};

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.indexOf(origin) >= 0 || LOCAL_ORIGIN.test(origin)
    ? origin
    : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function json(obj, status, origin) {
  const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, corsHeaders(origin));
  return new Response(JSON.stringify(obj), { status: status || 200, headers: h });
}

function fail(code, message, status, origin) {
  return json({ ok: false, code: code, message: message }, status || 400, origin);
}

function buildPrompt(length) {
  return [
    'انت بتلخّص منهج دراسي (مقرر أو محاضرات) لطالب مصري.',
    'المطلوب ملخص عربي واضح يذاكر منه الطالب من غير ما يرجع للأصل.',
    '',
    'قواعد:',
    '- اكتب بالعربي الفصيح البسيط. المصطلحات الإنجليزية المهمة سيبها زي ما هي بين قوسين.',
    '- ابدأ بسطر عنوان للملخص، وبعده الفكرة العامة في سطرين.',
    '- قسّم على عناوين فرعية حسب الموضوعات (مش حسب صفحات الملف).',
    '- تحت كل عنوان: النقط المهمة في سطور تبدأ بـ "- ".',
    '- حافظ على: التعريفات، القوانين، الأرقام، التواريخ، الأسماء، والخطوات — زي ما هي في الأصل.',
    '- لو في جدول أو مقارنة، اكتبها كسطور "أ مقابل ب: ...".',
    '- متألّفش حاجة مش في الملف. لو حاجة غير واضحة أو الصورة مش مقروءة، قول كده في آخر الملخص تحت "ناقص / غير واضح".',
    '- في الآخر ضيف سطرين: "أهم ٥ حاجات تحفظها" و"أسئلة متوقعة" (٣ أسئلة).',
    '- متستخدمش Markdown زي ** أو ### أو | — سطور عادية وعناوين وقوائم بس.',
    '',
    LENGTHS[length] || LENGTHS.medium
  ].join('\n');
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function summarize(request, env, origin) {
  if (!env.GEMINI_API_KEY) {
    return fail('not_configured', 'الخدمة مش متظبّطة على السيرفر لسه (المفتاح مش موجود).', 503, origin);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return fail('bad_input', 'الطلب مش مفهوم.', 400, origin);
  }

  const files = Array.isArray(body && body.files) ? body.files : [];
  if (!files.length) return fail('bad_input', 'مفيش ملف مرفوع.', 400, origin);
  if (files.length > MAX_FILES) return fail('too_big', 'عدد الملفات أكبر من اللازم (' + MAX_FILES + ' كحد أقصى).', 413, origin);

  let total = 0;
  const parts = [{ text: buildPrompt(body.length) }];
  for (const f of files) {
    const mime = String(f && f.mime || '').toLowerCase();
    const data = String(f && f.data || '');
    if (OK_MIME.indexOf(mime) < 0) return fail('bad_input', 'نوع الملف مش مدعوم: ' + (mime || 'غير معروف'), 400, origin);
    if (!data) return fail('bad_input', 'في ملف فاضي.', 400, origin);
    const size = Math.floor(data.length * 3 / 4);
    total += size;
    if (total > MAX_TOTAL_BYTES) {
      return fail('too_big', 'الملفات كبيرة على الرفع. قلّل عدد الصور أو قسّم الملف.', 413, origin);
    }
    parts.push({ inline_data: { mime_type: mime, data: data } });
  }

  let res;
  try {
    res = await fetch(API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 8192 }
      })
    });
  } catch (e) {
    return fail('upstream', 'مش قادر أوصل لچيميناي دلوقتي. جرّب تاني بعد شوية.', 502, origin);
  }

  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* مش JSON */ }

  if (!res.ok) {
    const status = (data && data.error && data.error.status) || '';
    if (res.status === 429 || status === 'RESOURCE_EXHAUSTED') {
      return fail('limit', 'الحد المجاني اليومي للملخصات خلص. الملخصات بترجع تاني بكرة.', 429, origin);
    }
    if (res.status === 400 || res.status === 403 || status === 'INVALID_ARGUMENT' || status === 'PERMISSION_DENIED') {
      return fail('bad_input', 'الملف مش مقروء أو المفتاح مش مسموح له.', 400, origin);
    }
    return fail('upstream', 'چيميناي رجّع خطأ (' + res.status + '). جرّب تاني.', 502, origin);
  }

  const cand = data && data.candidates && data.candidates[0];
  const outParts = (cand && cand.content && cand.content.parts) || [];
  let summary = outParts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();

  if (!summary) {
    const reason = (cand && cand.finishReason) || (data && data.promptFeedback && data.promptFeedback.blockReason) || '';
    if (reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT') {
      return fail('bad_input', 'المحتوى اترفض من چيميناي. جرّب ملف تاني.', 400, origin);
    }
    return fail('upstream', 'چيميناي رجّع رد فاضي. جرّب تاني.', 502, origin);
  }

  const truncated = cand && cand.finishReason === 'MAX_TOKENS';
  return json({ ok: true, summary: summary, model: MODEL, truncated: !!truncated }, 200, origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({
        ok: true,
        service: 'notes-summary',
        model: MODEL,
        key_configured: !!env.GEMINI_API_KEY
      }, 200, origin);
    }

    if (url.pathname === '/summarize') {
      if (request.method !== 'POST') return fail('bad_input', 'استخدم POST.', 405, origin);
      return summarize(request, env, origin);
    }

    return fail('bad_input', 'مسار غير معروف.', 404, origin);
  }
};
