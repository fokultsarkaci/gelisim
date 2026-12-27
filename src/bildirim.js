// Web Push: içerik telefonun anahtarıyla şifrelenir (RFC 8291), gönderen imzayla tanıtılır (RFC 8292).
const yz = new TextEncoder();
export const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const cozu = (m) => Uint8Array.from(atob(m.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const kat = (...p) => { const r = new Uint8Array(p.reduce((t, x) => t + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length; } return r; };
const P256 = { name: 'ECDSA', namedCurve: 'P-256' };

export async function anahtarUret() {
  const k = await crypto.subtle.generateKey(P256, true, ['sign', 'verify']);
  return { acik: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), gizli: JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)) };
}
async function hkdf(tuz, giz, bilgi, boy) {
  const k = await crypto.subtle.importKey('raw', giz, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: tuz, info: bilgi }, k, boy * 8));
}
async function sifrele(abone, metin) {
  const ua = cozu(abone.p256dh), es = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', es.publicKey));
  const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, es.privateKey, 256));
  const ikm = await hkdf(cozu(abone.auth), ortak, kat(yz.encode('WebPush: info\0'), ua, as), 32);
  const tuz = crypto.getRandomValues(new Uint8Array(16));
  const cek = await crypto.subtle.importKey('raw', await hkdf(tuz, ikm, yz.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(tuz, ikm, yz.encode('Content-Encoding: nonce\0'), 12);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cek, kat(yz.encode(metin), new Uint8Array([2]))));
  return kat(tuz, new Uint8Array([0, 0, 16, 0, 65]), as, c);
}
async function imza(uc, v) {
  const p = (o) => b64u(yz.encode(JSON.stringify(o)));
  const g = p({ typ: 'JWT', alg: 'ES256' }) + '.' + p({ aud: new URL(uc).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: v.kimden });
  const k = await crypto.subtle.importKey('jwk', JSON.parse(v.gizli), P256, false, ['sign']);
  return g + '.' + b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, yz.encode(g)));
}
// Dönen sayı bildirim sunucusunun yanıt kodudur; 0 ulaşılamadı demektir.
export async function gonder(abone, v, ileti) {
  let d = 0;
  for (const bekle of [0, 1500, 4000]) {
    if (bekle) await new Promise((r) => setTimeout(r, bekle));
    try {
      const r = await fetch(abone.uc, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { Authorization: 'vapid t=' + await imza(abone.uc, v) + ', k=' + v.acik, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high', Topic: ileti.etiket || ileti.is }, body: await sifrele(abone, JSON.stringify(ileti)) });
      d = r.status; await r.body?.cancel();
    } catch { d = 0; }
    if (d && d !== 429 && d < 500) break;
  }
  return d;
}
