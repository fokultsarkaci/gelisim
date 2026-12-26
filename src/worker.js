// Tek kişilik şifreli yedek. Sunucu şifreyi de kayıtların içeriğini de görmez:
// telefon, şifreden bir giriş anahtarı ve ayrı bir şifreleme anahtarı üretir, buraya yalnız ilki gelir.
import { DurableObject } from 'cloudflare:workers';

const EN_BUYUK = 1_000_000, DENEME = 10, SURE = 3600e3;
const cevap = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
const B64 = /^[A-Za-z0-9+/]+=*$/;
const giris = (t) => typeof t === 'string' && t.length === 44 && B64.test(t);
const veriMi = (v) => typeof v === 'string' && v.length > 20 && v.length <= EN_BUYUK && B64.test(v);
async function ozet(t) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))); }

export class Yedek extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kayit (id INTEGER PRIMARY KEY CHECK (id = 1), giris BLOB NOT NULL, veri TEXT NOT NULL, ver INTEGER NOT NULL, zaman INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS yanlis (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL)');
  }
  kayit() { return this.sql.exec('SELECT * FROM kayit WHERE id = 1').toArray()[0]; }
  engelli(ip) {
    this.sql.exec('DELETE FROM yanlis WHERE t < ?', Date.now() - SURE);
    return (this.sql.exec('SELECT n FROM yanlis WHERE ip = ?', ip).toArray()[0]?.n || 0) >= DENEME;
  }
  async islem({ yol, metot, token, ip, govde, v }) {
    if (yol === 'durum' && metot === 'GET') return [{ kurulu: !!this.kayit() }];
    if (yol === 'kur' && metot === 'POST') {
      if (!giris(token) || !veriMi(govde?.veri)) return [{ hata: 'gecersiz' }, 400];
      const o = await ozet(token);
      if (this.kayit()) return [{ hata: 'kurulu' }, 409];
      this.sql.exec('INSERT INTO kayit VALUES (1, ?, ?, 1, ?)', o, govde.veri, Date.now());
      return [{ ver: 1 }];
    }
    if (!['yedek', 'sifre'].includes(yol)) return [{ hata: 'yok' }, 404];
    if (this.engelli(ip)) return [{ hata: 'bekle' }, 429];
    const o = giris(token) ? await ozet(token) : null, k = this.kayit();
    if (!k) return [{ hata: 'kurulmamis' }, 404];
    if (!o || !crypto.subtle.timingSafeEqual(o, new Uint8Array(k.giris))) {
      this.sql.exec('INSERT INTO yanlis VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = n + 1, t = excluded.t', ip, Date.now());
      return [{ hata: 'sifre' }, 401];
    }
    if (yol === 'yedek' && metot === 'GET') return [v === k.ver ? { ver: k.ver, zaman: k.zaman, ayni: true } : { ver: k.ver, zaman: k.zaman, veri: k.veri }];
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
    if (istek.method === 'POST' || istek.method === 'PUT') {
      if (Number(istek.headers.get('Content-Length') || 0) > EN_BUYUK + 1000) return cevap({ hata: 'buyuk' }, 413);
      const m = await istek.text();
      if (m.length > EN_BUYUK + 1000) return cevap({ hata: 'buyuk' }, 413);
      try { govde = JSON.parse(m); } catch { return cevap({ hata: 'gecersiz' }, 400); }
    }
    const nesne = env.YEDEK.get(env.YEDEK.idFromName('yedek-1'));
    const [o, d] = await nesne.islem({
      yol: u.pathname.slice(5), metot: istek.method, govde, v: Number(u.searchParams.get('v')) || 0,
      token: (istek.headers.get('Authorization') || '').replace(/^Bearer /, ''), ip: istek.headers.get('CF-Connecting-IP') || '-'
    });
    return cevap(o, d);
  }
};
