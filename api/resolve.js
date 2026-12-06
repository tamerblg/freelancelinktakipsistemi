function normalizeTrPhone(digits) {
  let d = String(digits || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && /^[2-5]\d{9}$/.test(d)) return "90" + d;
  if (d.length === 11 && d.startsWith("0") && /^[2-5]\d{9}$/.test(d.slice(1))) return "9" + d;
  if (d.length === 12 && d.startsWith("90") && /^[2-5]\d{9}$/.test(d.slice(2))) return d;
  return "";
}

function findPhoneInText(raw) {
  if (!raw) return "";
  let t = String(raw);
  try {
    t = decodeURIComponent(t);
  } catch {}
  t = t
    .replace(/\\u002b/gi, "+")
    .replace(/\\u002d/gi, "-")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/<[^>]+>/g, " ");

  const match = t.match(/(?<!\d)(?:\+90|0090|0)?[\s().-]*([2-5]\d{2})[\s().-]*(\d{3})[\s().-]*(\d{2})[\s().-]*(\d{2})(?!\d)/);
  if (!match) return "";
  return normalizeTrPhone(`90${match[1]}${match[2]}${match[3]}${match[4]}`);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Sadece POST isteği kabul edilir." });
  }

  try {
    const { url } = req.body || {};
    if (!url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ error: "Geçerli bir URL gönderilmedi." });
    }

    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8"
      }
    });

    const resolvedUrl = response.url || url;
    let htmlSnippet = "";

    try {
      const text = await response.text();
      htmlSnippet = text.slice(0, 120000);
    } catch {}

    let extractedName = "";
    try {
      const u = new URL(resolvedUrl);
      const qParam = u.searchParams.get("query") || u.searchParams.get("q") || "";
      if (qParam && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(qParam.trim())) {
        extractedName = decodeURIComponent(qParam.replace(/\+/g, " ")).trim();
      }

      if (!extractedName) {
        const decodedPath = decodeURIComponent(u.pathname || "");
        const placeMatch = decodedPath.match(/\/maps\/place\/([^/]+)/i);
        if (placeMatch && placeMatch[1] && !placeMatch[1].startsWith("@")) {
          extractedName = placeMatch[1].replace(/\+/g, " ").trim();
        }
      }
    } catch {}

    if (!extractedName && htmlSnippet) {
      const titleMatch = htmlSnippet.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
        || htmlSnippet.match(/<title>([^<]+)<\/title>/i);
      if (titleMatch && titleMatch[1]) {
        extractedName = titleMatch[1]
          .replace(/\s*-\s*Google Haritalar.*$/i, "")
          .replace(/\s*-\s*Google Maps.*$/i, "")
          .trim();
      }
    }

    const extractedPhone = findPhoneInText(htmlSnippet) || findPhoneInText(resolvedUrl);

    return res.status(200).json({
      resolvedUrl,
      name: extractedName,
      phone: extractedPhone,
      snippet: htmlSnippet
    });
  } catch (err) {
    return res.status(500).json({ error: "Link çözümlenemedi.", detail: err.message });
  }
}
