const ALLOWED_HOSTS = [
  /^(maps\.)?app\.goo\.gl$/i,
  /^goo\.gl$/i,
  /^g\.co$/i,
  /^g\.page$/i,
  /^maps\.google\.[a-z.]+$/i,
  /^(www\.)?google\.[a-z.]+$/i,
  /^consent\.google\.[a-z.]+$/i
];

const hostAllowed = (value) => {
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) && ALLOWED_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
};

function cleanTextForPhone(raw) {
  let t = String(raw || "");
  try { t = decodeURIComponent(t); } catch {}
  return t
    .replace(/\\u002b/gi, "+")
    .replace(/\\u002d/gi, "-")
    .replace(/\\u0028/gi, "(")
    .replace(/\\u0029/gi, ")")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/<[^>]+>/g, " ");
}

function normalizePhoneCandidate(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && /^[2-5]\d{9}$/.test(d)) return "90" + d;
  if (d.length === 11 && d.startsWith("0") && /^[2-5]\d{9}$/.test(d.slice(1))) return "9" + d;
  if (d.length === 12 && d.startsWith("90") && /^[2-5]\d{9}$/.test(d.slice(2))) return d;
  return "";
}

function findTrPhone(text) {
  if (!text) return "";
  const t = cleanTextForPhone(text);

  // tel: linkleri öncelikli
  const telMatches = t.matchAll(/tel:[\s"'=]*([+\d\s().-]{10,20})/gi);
  for (const m of telMatches) {
    const normalized = normalizePhoneCandidate(m[1]);
    if (normalized) return normalized;
  }

  // +90, 0090 veya 0 ile başlayan numaralar
  const prefixedMatches = t.matchAll(
    /(?<!\d)(?:\+90|0090|0)[\s().-]*([2-5]\d{2})[\s().-]*(\d{3})[\s().-]*(\d{2})[\s().-]*(\d{2})(?!\d)/g
  );
  for (const m of prefixedMatches) {
    const normalized = normalizePhoneCandidate(`90${m[1]}${m[2]}${m[3]}${m[4]}`);
    if (normalized) return normalized;
  }

  // Başına 0 yazılmamış ayraçlı 10 haneli numaralar
  const spacedMatches = t.matchAll(
    /(?<!\d)\(?([2-5]\d{2})\)?[\s.-]+(\d{3})[\s.-]+(\d{2})[\s.-]+(\d{2})(?!\d)/g
  );
  for (const m of spacedMatches) {
    const normalized = normalizePhoneCandidate(`90${m[1]}${m[2]}${m[3]}${m[4]}`);
    if (normalized) return normalized;
  }

  return "";
}

function nameFromUrl(resolvedUrl) {
  try {
    const u = new URL(resolvedUrl);
    const q = u.searchParams.get("query") || u.searchParams.get("q") || "";
    if (q && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(q.trim())) {
      return decodeURIComponent(q.replace(/\+/g, " ")).trim();
    }
    const decodedPath = decodeURIComponent(u.pathname || "");
    const m = decodedPath.match(/\/maps\/place\/([^/]+)/i);
    if (m && m[1] && !m[1].startsWith("@")) return m[1].replace(/\+/g, " ").trim();
  } catch {}
  return "";
}

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
  "Cookie": "CONSENT=YES+cb.20210720-07-p0.tr+FX+410; SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAnRyIAEaBgiA_LyaBg"
};

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Sadece POST isteği kabul edilir." });

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const { url } = body || {};
    if (!url || !hostAllowed(url)) {
      return res.status(400).json({ error: "Geçerli bir Google Maps linki gönderilmedi." });
    }

    let response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: HEADERS,
      signal: AbortSignal.timeout(9000)
    });

    let resolvedUrl = response.url || url;

    // Eğer consent.google.com'a düştüyse continue parametresindeki asıl Maps URL'sine tekrar istek at
    if (/^https?:\/\/consent\.google\./i.test(resolvedUrl)) {
      const cont = new URL(resolvedUrl).searchParams.get("continue");
      if (cont && hostAllowed(cont)) {
        response = await fetch(cont, {
          method: "GET",
          redirect: "follow",
          headers: HEADERS,
          signal: AbortSignal.timeout(9000)
        });
        resolvedUrl = response.url || cont;
      }
    }

    let html = "";
    try { html = (await response.text()).slice(0, 750000); } catch {}

    let name = nameFromUrl(resolvedUrl);
    if (!name && html) {
      const t =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<title>([^<]+)<\/title>/i);
      if (t && t[1]) {
        name = t[1]
          .replace(/\s*-\s*Google Haritalar.*$/i, "")
          .replace(/\s*-\s*Google Maps.*$/i, "")
          .trim();
      }
    }

    const phone = findTrPhone(html) || findTrPhone(resolvedUrl);

    return res.status(200).json({ resolvedUrl, name, phone });
  } catch (err) {
    return res.status(500).json({ error: "Link çözümlenemedi.", detail: err.message });
  }
}
