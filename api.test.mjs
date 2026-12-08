import assert from 'node:assert/strict';
import { makeApi, brouillonDevis, creneauxLibres, PLANNING_DEFAUT, parisNow } from '../lib/core.mjs';
const mem = new Map(), mails = [];
const store = { getJSON: async k => mem.has(k) ? structuredClone(mem.get(k)) : null, setJSON: async (k, v) => mem.set(k, structuredClone(v)), list: async p => [...mem.keys()].filter(k => k.startsWith(p)), del: async k => mem.delete(k), getBin: async k => mem.get(k) || null, setBin: async (k, b) => mem.set(k, b) };
const NOW = new Date('2026-12-08T14:00:00Z');
const api = makeApi({ store, mailer: async m => mails.push(m), env: { ADMIN_PASSWORD: 'pw', SITE_URL: 'https://obshabitat.fr' }, now: () => NOW });
const call = async (method, path, body, tok) => { const r = await api(new Request('https://obshabitat.fr' + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined })); return { s: r.status, j: r.headers.get('content-type')?.includes('json') ? await r.json() : null }; };

// Grille : 4 baies lavage = 60 €, 4 baies film anti-chaleur = 16 m² × 40 = 640 €
let b = brouillonDevis({ service: 'lavage', vitresLavage: { baie: 4 }, freq: 'once' });
assert.equal(b.total, 60); console.log('lavage 4 baies', b.total, '€', b.duree, 'min');
b = brouillonDevis({ service: 'lavage', vitresLavage: { baie: 4, porte: 1 }, freq: 'once' }); assert.equal(b.total, 72); console.log('lavage 4 baies + 1 porte-fenêtre', b.total);
b = brouillonDevis({ service: 'lavage', vitresLavage: { standard: 2 }, freq: '2m' }); console.log('lavage 2 fenêtres tous les 2 mois', b.total, b.lignes.map(l => l.lib + ' ' + l.qte * l.pu));
b = brouillonDevis({ service: 'film', besoins: ['chaleur'], vitresFilm: { baie: 4 } }); assert.equal(b.total, 640); console.log('film 4 baies', b.total, '€', b.duree, 'min');

// Demande invalide puis valide
let r = await call('POST', '/api/demande', { service: 'lavage' }); assert.equal(r.s, 400);
const photo = 'data:image/jpeg;base64,' + Buffer.from('fakejpeg').toString('base64');
r = await call('POST', '/api/demande', { service: 'lavage', lieu: 'maison', vitresLavage: { baie: 4, porte: 1 }, freq: 'once', photos: [photo], client: { prenom: 'Léa', nom: 'Martin', tel: '06 11 22 33 44', email: 'lea@example.com', adresse: '1 rue A', cp: '76000', ville: 'Rouen' } });
assert.equal(r.s, 200); assert.equal(mails.length, 2); console.log('mails:', mails.map(m => m.to + ' / ' + m.subject));

// Admin
assert.equal((await call('POST', '/api/admin/login', { password: 'non' })).s, 401);
const tok = (await call('POST', '/api/admin/login', { password: 'pw' })).j.token; assert.ok(tok);
assert.equal((await call('GET', '/api/admin/data')).s, 401);
let data = (await call('GET', '/api/admin/data', null, tok)).j; assert.equal(data.demandes.length, 1); assert.equal(data.clients.length, 1);
const d = data.demandes[0]; assert.equal(d.photos.length, 1); assert.equal(d.devis.total, 72);
r = await call('POST', '/api/admin/demande', { id: d.id, patch: { devis: { lignes: [...d.devis.lignes, { lib: 'Rebords', qte: 1, unite: 'forfait', pu: 5 }], duree: 90, note: 'Merci !' } } }, tok); assert.equal(r.s, 200);
r = await call('POST', '/api/admin/envoyer-devis', { id: d.id }, tok); assert.equal(r.s, 200); console.log('lien devis', r.j.lien, 'num', r.j.demande.devis.num);
const t = new URL(r.j.lien).searchParams.get('t');

// Client
let v = await call('GET', '/api/devis?t=' + t); assert.equal(v.s, 200); assert.equal(v.j.total, 77); assert.equal(v.j.num, 'D-2026-001');
let c = await call('GET', '/api/creneaux?t=' + t); assert.equal(c.s, 200); console.log('1er jour libre', c.j.jours[0]);
const j0 = c.j.jours[0]; assert.equal(j0.date, '2026-12-10'); // J+2 (jeudi)
r = await call('POST', '/api/accepter', { t, nom: 'Léa Martin', accord: true, date: j0.date, debut: '09:00' }); assert.equal(r.s, 200); assert.equal(r.j.statut, 'reserve');
// Créneau bloqué ensuite pour une autre demande de 60 min : 9h00 à 11h00 (90 min + tampon 30) indisponible
const libres = creneauxLibres(PLANNING_DEFAUT, [{ id: 'x', date: j0.date, debut: '09:00', duree: 90 }], 60, parisNow(NOW));
console.log('jeudi après réservation :', libres.find(x => x.date === j0.date).heures.slice(0, 4));
assert.ok(!libres.find(x => x.date === j0.date).heures.includes('10:30'));
// Jours off
await call('POST', '/api/admin/planning', { planning: { off: [{ du: '2026-12-10', au: '2026-12-12', motif: 'test' }] } }, tok);
c = await call('GET', '/api/creneaux?t=' + t); assert.equal(c.j.jours[0].date, '2026-12-14'); console.log('après jours off, 1er jour', c.j.jours[0].date);
data = (await call('GET', '/api/admin/data', null, tok)).j; console.log('statut', data.demandes[0].statut, 'client', data.clients[0].type, data.clients[0].etape, data.clients[0].historique.length, 'entrées');
console.log('mails envoyés', mails.length); console.log('OK');
