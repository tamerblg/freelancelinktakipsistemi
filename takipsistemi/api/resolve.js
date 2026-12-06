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
      // Sadece başlık ve telefon/metin taraması için ilk kısmı al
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

    return res.status(200).json({
      resolvedUrl,
      name: extractedName,
      snippet: htmlSnippet
    });
  } catch (err) {
    return res.status(500).json({ error: "Link çözümlenemedi.", detail: err.message });
  }
}