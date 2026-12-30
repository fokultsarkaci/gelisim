// Tek kişilik şifreli yedek. Sunucu şifreyi de kayıtların içeriğini de görmez:
// telefon, şifreden bir giriş anahtarı ve ayrı bir şifreleme anahtarı üretir, buraya yalnız ilki gelir.
// Bildirim açıksa ek olarak işlerin saatini ve o gün hangisinin bittiğini bilir.
// Randevuların yalnız günü ve saati gelir. Öğün fotoğrafı kalori tahmini için Workers AI'a gider, saklanmaz.
// İşler sekmesinden yalnız saati olan bitmemiş işlerin günü ve saati gelir, adı gelmez.
import { DurableObject } from 'cloudflare:workers';
import { anahtarUret, gonder, cozu } from './bildirim.js';
import { kalori } from './kalori.js';

const EN_BUYUK = 1_000_000, DENEME = 10, SURE = 3600e3;
const cevap = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
const B64 = /^[A-Za-z0-9+/]+=*$/;
const giris = (t) => typeof t === 'string' && t.length === 44 && B64.test(t);
const veriMi = (v) => typeof v === 'string' && v.length > 20 && v.length <= EN_BUYUK && B64.test(v);

/* ---- bildirim ---- */
const IS = { kuran: ['Kuran', 'Kaldığın sayfadan devam et.'], trade: ['Trade', 'Çalış, bir satır not yaz.'], yuru: ['Yürüyüş', 'Bugünkü yürüyüşün duruyor.'], dua: ['Dua ve zikir', 'Bugünün duaları ve zikirleri seni bekliyor.'], kitap: ['Kitap', 'Birkaç sayfa oku.'] };
const DK = 60e3, GUN = 864e5;
const SERVIS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const uzunluk = (m, n) => { try { return typeof m === 'string' && m.length < 200 && cozu(m).length === n; } catch { return false; } };
function planAl(p) {
  if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p.gun) || !Number.isInteger(p.fark) || Math.abs(p.fark) > 900) return null;
  const o = { gun: p.gun, fark: p.fark, saat: {}, oldu: [] };
  for (const id in IS) {
    const m = p.saat?.[id]; if (!Number.isInteger(m) || m < 0 || m > 1439) return null;
    const e = p.ertele?.[id]; o.saat[id] = m; if (Number.isInteger(e) && e >= 0 && e <= 1439) (o.ertele ||= {})[id] = e;
    if (Array.isArray(p.oldu) && p.oldu.includes(id)) o.oldu.push(id);
  }
  const vakit = (l, n) => (Array.isArray(l) ? l : []).slice(0, n).filter((e) => Array.isArray(e) && /^\d{4}-\d{2}-\d{2}$/.test(e[0]) && Number.isFinite(Date.parse(e[0])) && Number.isInteger(e[1]) && e[1] >= 0 && e[1] <= 1439).map((e) => [e[0], e[1]]);
  o.ek = vakit(p.ek, 100); o.rnd = vakit(p.rnd, 50);
  return o;
}
// (son, bitis] arasındaki bitmemiş işler. Planın günü geçtiyse o gün hiçbir iş bitmemiş, saatler olağan sayılır.
function isler(p, son, bitis) {
  const c = [], ilk = Math.floor((son + p.fark * DK) / GUN);
  for (let g = ilk; g * GUN - p.fark * DK <= bitis; g++) {
    const bu = new Date(g * GUN).toISOString().slice(0, 10) === p.gun;
    for (const id in IS) {
      if (bu && p.oldu.includes(id)) continue;
      const t = g * GUN + ((bu ? p.ertele?.[id] : undefined) ?? p.saat[id]) * DK - p.fark * DK;
      if (t > son && t <= bitis) c.push([t, id]);
    }
  }
  const ek = new Map();
  for (const [g, m] of p.ek || []) { const t = Date.parse(g) + (m - p.fark) * DK; if (t > son && t <= bitis) ek.set(t, [t, 'isler', m, (ek.get(t)?.[3] || 0) + 1]); }
  // Randevu iki gün önce saat 10:00'da hatırlatılır; aynı güne düşenler tek bildirimde birleşir.
  const rnd = new Map();
  for (const [g, m] of p.rnd || []) { const t = Date.parse(g) - 2 * GUN + (600 - p.fark) * DK; if (t > son && t <= bitis) rnd.set(t, [t, 'randevu', g, (rnd.get(t)?.[3] || []).concat(m)]); }
  return c.concat([...ek.values()], [...rnd.values()]).sort((a, b) => a[0] - b[0]);
}
const saatYaz = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], HG = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
function iletiYap([t, id, m, n]) {
  if (id === 'isler') return { is: id, etiket: 'isler-' + t, baslik: 'İşler', metin: saatYaz(m) + (n > 1 ? ', ' + n : '') + ' işin var.' };
  if (id === 'randevu') { const d = new Date(m); return { is: id, etiket: 'randevu-' + m, baslik: 'İki gün sonra randevun var', metin: d.getUTCDate() + ' ' + AY[d.getUTCMonth()] + ' ' + HG[d.getUTCDay()] + ', saat ' + n.sort((a, b) => a - b).map(saatYaz).join(' ve ') + '.' }; }
  return { is: id, baslik: IS[id][0], metin: IS[id][1] };
}
async function ozet(t) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))); }

export class Yedek extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kayit (id INTEGER PRIMARY KEY CHECK (id = 1), giris BLOB NOT NULL, veri TEXT NOT NULL, ver INTEGER NOT NULL, zaman INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS yanlis (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS abone (uc TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS ayar (ad TEXT PRIMARY KEY, deger TEXT NOT NULL)');
  }
  kayit() { return this.sql.exec('SELECT * FROM kayit WHERE id = 1').toArray()[0]; }
  ayar(ad) { const x = this.sql.exec('SELECT deger FROM ayar WHERE ad = ?', ad).toArray()[0]; return x && JSON.parse(x.deger); }
  ayarYaz(ad, o) { this.sql.exec('INSERT INTO ayar VALUES (?, ?) ON CONFLICT(ad) DO UPDATE SET deger = excluded.deger', ad, JSON.stringify(o)); }
  aboneler() { return this.sql.exec('SELECT * FROM abone').toArray(); }
  async kur() {
    const p = this.ayar('plan');
    if (!p || !this.aboneler().length) { await this.ctx.storage.deleteAlarm(); return; }
    const son = this.ayar('son'), s = isler(p, son, Math.max(son, Date.now()) + 3 * GUN)[0];
    if (s) await this.ctx.storage.setAlarm(s[0]);
  }
  async yolla(a, ileti) {
    const d = await gonder(a, this.ayar('vapid'), ileti);
    if (d === 404 || d === 410) this.sql.exec('DELETE FROM abone WHERE uc = ?', a.uc);
    return d;
  }
  async alarm() {
    const p = this.ayar('plan'), simdi = Date.now(); if (!p) return;
    const l = isler(p, this.ayar('son'), simdi).filter(([t]) => simdi - t < 60 * DK);
    // Önce kaydedilir: yeniden çalışırsa aynı bildirim iki kez gitmez.
    this.ayarYaz('son', simdi); await this.kur();
    for (const x of l) {
      const ileti = iletiYap(x);
      await Promise.all(this.aboneler().map((a) => this.yolla(a, ileti)));
    }
  }
  async bildirim(metot, g, site, deneme) {
    const uc = g?.abone?.uc ?? g?.uc;
    if (metot === 'GET') {
      let v = this.ayar('vapid'); if (!v) { v = { ...(await anahtarUret()), kimden: site }; if (this.ayar('vapid')) v = this.ayar('vapid'); else this.ayarYaz('vapid', v); }
      return [{ anahtar: v.acik }];
    }
    if (metot === 'DELETE') { this.sql.exec('DELETE FROM abone WHERE uc = ?', String(uc)); if (!this.aboneler().length) this.sql.exec("DELETE FROM ayar WHERE ad IN ('plan', 'son')"); await this.kur(); return [{ tamam: true }]; }
    if (metot === 'POST') { const a = this.aboneler().find((x) => x.uc === uc); return a ? [{ kod: await this.yolla(a, { is: 'deneme', baslik: 'Gelişim', metin: 'Bildirim çalışıyor.' }) }] : [{ hata: 'yok' }, 404]; }
    const p = planAl(g?.plan); if (metot !== 'PUT' || !p) return [{ hata: 'gecersiz' }, 400];
    if (g.abone) {
      const a = g.abone;
      if (typeof uc !== 'string' || uc.length > 1000 || !(SERVIS.test(uc) || (deneme && uc.startsWith(deneme))) || !uzunluk(a.p256dh, 65) || !uzunluk(a.auth, 16) || !this.ayar('vapid')) return [{ hata: 'gecersiz' }, 400];
      this.sql.exec('INSERT INTO abone VALUES (?, ?, ?) ON CONFLICT(uc) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth', uc, a.p256dh, a.auth);
      this.sql.exec('DELETE FROM abone WHERE rowid NOT IN (SELECT rowid FROM abone ORDER BY rowid DESC LIMIT 5)');
    } else if (!this.aboneler().length) return [{ bil: false }];
    this.ayarYaz('plan', p); this.ayarYaz('son', Math.max(this.ayar('son') || 0, Date.now() - (this.ayar('son') ? 2 * DK : 0)));
    await this.kur(); return [{ bil: true }];
  }
  engelli(ip) {
    this.sql.exec('DELETE FROM yanlis WHERE t < ?', Date.now() - SURE);
    return (this.sql.exec('SELECT n FROM yanlis WHERE ip = ?', ip).toArray()[0]?.n || 0) >= DENEME;
  }
  async islem({ yol, metot, token, ip, govde, v, site, deneme }) {
    if (yol === 'durum' && metot === 'GET') return [{ kurulu: !!this.kayit() }];
    if (yol === 'kur' && metot === 'POST') {
      if (!giris(token) || !veriMi(govde?.veri)) return [{ hata: 'gecersiz' }, 400];
      const o = await ozet(token);
      if (this.kayit()) return [{ hata: 'kurulu' }, 409];
      this.sql.exec('INSERT INTO kayit VALUES (1, ?, ?, 1, ?)', o, govde.veri, Date.now());
      return [{ ver: 1 }];
    }
    if (!['yedek', 'sifre', 'bildirim', 'kalori'].includes(yol)) return [{ hata: 'yok' }, 404];
    if (this.engelli(ip)) return [{ hata: 'bekle' }, 429];
    const o = giris(token) ? await ozet(token) : null, k = this.kayit();
    if (!k) return [{ hata: 'kurulmamis' }, 404];
    if (!o || !crypto.subtle.timingSafeEqual(o, new Uint8Array(k.giris))) {
      this.sql.exec('INSERT INTO yanlis VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = n + 1, t = excluded.t', ip, Date.now());
      return [{ hata: 'sifre' }, 401];
    }
    if (yol === 'bildirim') return this.bildirim(metot, govde, site, deneme);
    if (yol === 'kalori') {
      if (metot !== 'POST') return [{ hata: 'gecersiz' }, 400];
      const gun = new Date().toISOString().slice(0, 10), e = this.ayar('kalori'), kac = e?.gun === gun ? e.n : 0;
      if (kac >= 40) return [{ hata: 'sinir' }, 429];
      this.ayarYaz('kalori', { gun, n: kac + 1 });
      return kalori(this.env.AI, govde);
    }
    const bil = this.aboneler().length > 0;
    if (yol === 'yedek' && metot === 'GET') return [v === k.ver ? { ver: k.ver, zaman: k.zaman, bil, ayni: true } : { ver: k.ver, zaman: k.zaman, bil, veri: k.veri }];
    if (metot !== 'PUT' || !veriMi(govde?.veri) || !Number.isInteger(govde.eski)) return [{ hata: 'gecersiz' }, 400];
    let yeni = null;
    if (yol === 'sifre') { if (!giris(govde.yeni)) return [{ hata: 'gecersiz' }, 400]; yeni = await ozet(govde.yeni); }
    const z = Date.now(), r = this.sql.exec('UPDATE kayit SET veri = ?, giris = ?, ver = ver + 1, zaman = ? WHERE id = 1 AND ver = ? RETURNING ver', govde.veri, yeni || o, z, govde.eski).toArray()[0];
    return r ? [{ ver: r.ver, zaman: z }] : [{ hata: 'cakisma' }, 409];
  }
}

export default {
  async fetch(istek, env) {
    const u = new URL(istek.url);
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(istek);
    const site = istek.headers.get('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') return cevap({ hata: 'yasak' }, 403);
    let govde;
    if (['POST', 'PUT', 'DELETE'].includes(istek.method)) {
      if (Number(istek.headers.get('Content-Length') || 0) > EN_BUYUK + 1000) return cevap({ hata: 'buyuk' }, 413);
      const m = await istek.text();
      if (m.length > EN_BUYUK + 1000) return cevap({ hata: 'buyuk' }, 413);
      try { govde = JSON.parse(m || '{}'); } catch { return cevap({ hata: 'gecersiz' }, 400); }
    }
    const nesne = env.YEDEK.get(env.YEDEK.idFromName('yedek-1'));
    const [o, d] = await nesne.islem({
      yol: u.pathname.slice(5), metot: istek.method, govde, site: u.origin, deneme: env.DENEME_UC, v: Number(u.searchParams.get('v')) || 0,
      token: (istek.headers.get('Authorization') || '').replace(/^Bearer /, ''), ip: istek.headers.get('CF-Connecting-IP') || '-'
    });
    return cevap(o, d);
  }
};
