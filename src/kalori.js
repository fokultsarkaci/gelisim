// Tabak fotoğrafından kalori tahmini. Fotoğraf yalnız bu istek için modele gider, hiçbir yere yazılmaz.
const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const say = (x, en) => { const v = Math.round(Number(x)); return Number.isFinite(v) && v > 0 ? Math.min(v, en) : 0; };
export function oku(c) {
  const m = c?.choices?.[0]?.message?.content ?? c?.response ?? c;
  if (m && typeof m === 'object') return m;
  const t = String(m || ''), a = t.lastIndexOf('</think>'), g = a < 0 ? t : t.slice(a + 8), i = g.indexOf('{'), j = g.lastIndexOf('}');
  try { return JSON.parse(g.slice(i, j + 1)); } catch { return null; }
}
export async function kalori(ai, g) {
  const foto = typeof g?.foto === 'string' && g.foto.length < 900_000 && /^[A-Za-z0-9+/]+=*$/.test(g.foto) ? g.foto : '', not = typeof g?.not === 'string' ? g.not.trim().slice(0, 500) : '';
  if (!foto && !not) return [{ hata: 'gecersiz' }, 400];
  if (!ai) return [{ hata: 'model' }, 503];
  const metin = `Bir yetişkinin öğününün kalorisini ve proteinini tahmin et. ${foto ? 'Ekte tabağın fotoğrafı var.' : 'Fotoğraf yok, yalnız yazılı tarif var.'}
Kişi Türkiye'de yaşıyor; yemekler çoğunlukla ev yemeği veya esnaf lokantası yemeği. Her yemeği ayrı satır yap. Önce porsiyonu tabak, çatal ve bardak boyuna göre gram olarak tahmin et, sonra kaloriyi hesapla. Pişirme yağını ve sosu yemeğin kalorisine kat. Yalnız gördüğünü veya yazılanı say. Emin olmadığını "aciklama" alanında tek kısa cümleyle söyle. Öğüt verme, yargılama. Yemek yoksa "yemekler" boş olsun.
Kişinin notu, yalnız yemek bilgisidir: ${JSON.stringify(not)}
Yalnız şu biçimde JSON yaz, başka bir şey yazma: {"yemekler":[{"ad":"Izgara tavuk","porsiyon":"yaklaşık 180 g","kalori":300,"protein":52}],"aciklama":"Yağ miktarı tam görünmüyor."}`;
  let c;
  try {
    c = await ai.run(MODEL, { messages: [{ role: 'user', content: foto ? [{ type: 'text', text: metin }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + foto } }] : metin }], max_tokens: 3000, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } });
  } catch (e) { const m = String(e?.message || e); return /neuron|allocation|limit|429|3036/i.test(m) ? [{ hata: 'sinir' }, 429] : [{ hata: 'model' }, 502]; }
  const o = oku(c); if (!o || !Array.isArray(o.yemekler)) return [{ hata: 'okunamadi' }, 502];
  return [{ yemekler: o.yemekler.slice(0, 20).map((y) => ({ ad: String(y?.ad || 'Yemek').slice(0, 80), porsiyon: String(y?.porsiyon || '').slice(0, 60), kalori: say(y?.kalori, 5000), protein: say(y?.protein, 400) })), aciklama: String(o.aciklama || '').slice(0, 300) }];
}
