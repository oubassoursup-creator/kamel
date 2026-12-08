// OBS Habitat : logique métier partagée par l'API (demandes, devis, planning, CRM).
// Aucune dépendance : le stockage et l'envoi de mails sont fournis par l'appelant.
import crypto from 'node:crypto';

export const ENTREPRISE = {
  nom: 'OBS Habitat',
  titulaire: 'Kamel Oubassour, entrepreneur individuel (EI)',
  adresse: '38 rue de la Valette, 76380 Canteleu',
  siret: '953 583 333 00018',
  tel: '06 52 11 73 96',
  wa: '33652117396',
  mail: 'contact@obshabitat.fr',
  site: 'obshabitat.fr',
  tva: 'TVA non applicable, article 293 B du CGI',
  assurance: '', // ex. « RC Pro : Macif, contrat n° … » une fois souscrite
  paiement: 'Paiement le jour de l\'intervention : espèces, virement ou carte (QR code).',
  validiteJours: 30
};

// Types de vitrages : dimensions repères (affichées au client) et surface de verre par face (m²).
export const VITRES = {
  petite:   { nom: 'Petite fenêtre', repere: 'salle de bain, WC · ≈ 60 × 60 cm', m2: 0.3 },
  standard: { nom: 'Fenêtre', repere: '1 ou 2 battants · ≈ 120 × 120 cm', m2: 1.2 },
  porte:    { nom: 'Porte-fenêtre', repere: '≈ 120 × 215 cm', m2: 2 },
  baie:     { nom: 'Baie vitrée', repere: 'coulissante 2 vantaux · ≈ 240 × 215 cm', m2: 4 },
  grande:   { nom: 'Grande baie', repere: '3 ou 4 vantaux · ≈ 360 × 215 cm', m2: 6 },
  velux:    { nom: 'Fenêtre de toit', repere: 'type Velux · ≈ 80 × 100 cm', m2: 0.6 },
  vitrine:  { nom: 'Vitrine / porte vitrée de commerce', repere: '≈ 200 × 250 cm la vitre', m2: 4.5 },
  toit:     { nom: 'Panneau de véranda / toit vitré', repere: '≈ 100 × 150 cm le panneau', m2: 1.5 }
};

export const BESOINS = {
  chaleur: 'Film anti-chaleur', visavis: 'Film vis-à-vis (miroir ou dépoli)', securite: 'Film de sécurité',
  uv: 'Film anti-UV transparent', deco: 'Film dépoli / décoratif', veranda: 'Film solaire pour véranda',
  froid: 'Film isolant 2-en-1 été / hiver', autre: 'Film à définir ensemble'
};

// Grille interne (modifiable depuis le back-office). Objectif : environ 50 € de l'heure.
export const GRILLE_DEFAUT = {
  lavage: {
    prix: { petite: 6, standard: 10, porte: 12, baie: 15, grande: 20, velux: 10, vitrine: 15, toit: 8 },
    minutes: { petite: 4, standard: 8, porte: 10, baie: 15, grande: 20, velux: 10, vitrine: 15, toit: 8 },
    installation: 15,      // minutes de mise en place par intervention
    minimum: 45,           // € par passage, déplacement compris
    extSeul: 0.6,          // coefficient si extérieur seulement
    carreaux: 1.4,         // coefficient petits carreaux / croisillons
    remise: { once: 0, '1m': 0.15, '2m': 0.1, '3m': 0.05 }
  },
  film: {
    m2: { chaleur: 40, visavis: 45, securite: 60, uv: 55, deco: 40, veranda: 45, froid: 60, autre: 45 },
    minutesM2: 15,         // 4 m² posés par heure
    installation: 30,
    minimum: 150
  },
  deplacement: 'Déplacement offert dans la métropole de Rouen.'
};

export const FREQ = { once: 'Une fois', '1m': 'Tous les mois', '2m': 'Tous les 2 mois', '3m': 'Tous les 3 mois' };
export const LIEUX = { maison: 'Maison', appartement: 'Appartement', residence: 'Résidence / copropriété', pro: 'Commerce ou bureaux' };
export const VITRAGE = { simple: 'Simple vitrage', double: 'Double vitrage', triple: 'Triple vitrage', nsp: 'Vitrage à vérifier' };

export const PLANNING_DEFAUT = {
  jours: { 1: ['09:00', '18:00'], 2: ['09:00', '18:00'], 3: ['09:00', '18:00'], 4: ['09:00', '18:00'], 5: ['09:00', '18:00'], 6: ['09:00', '13:00'], 0: null },
  off: [],          // [{id, du, au, motif}]
  blocs: [],        // [{id, date, debut, fin, motif}]
  pas: 30,          // minutes entre deux heures de début proposées
  tampon: 30,       // minutes de trajet entre deux rendez-vous
  delaiJours: 2,    // pas de réservation avant J+2
  horizon: 30       // jours proposés au client
};

const r2 = x => Math.round(x * 100) / 100;
const cnt = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, Math.max(0, Math.min(500, Math.floor(+v) || 0))]).filter(([k, v]) => VITRES[k] && v > 0));
export const m2Of = o => r2(Object.entries(cnt(o)).reduce((t, [k, n]) => t + n * VITRES[k].m2, 0));
export const nbOf = o => Object.values(cnt(o)).reduce((t, n) => t + n, 0);
export const fmtEur = x => (Math.round(x * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 }) + ' €';
export const detailVitres = o => Object.entries(cnt(o)).map(([k, n]) => `${n} × ${VITRES[k].nom.toLowerCase()}`).join(', ');

// Brouillon de devis à partir de la demande et de la grille.
export function brouillonDevis(d, g = GRILLE_DEFAUT) {
  const lignes = []; let minutes = 0;
  const lav = d.service === 'lavage' || d.service === 'both', film = d.service === 'film' || d.service === 'both';
  if (film) {
    const v = cnt(d.vitresFilm), m2 = m2Of(v);
    const bs = (d.besoins || []).filter(b => BESOINS[b]);
    const choix = (bs.length ? bs : ['chaleur']).reduce((a, b) => (g.film.m2[b] || 0) > (g.film.m2[a] || 0) ? b : a);
    const pu = g.film.m2[choix] || g.film.m2.autre;
    if (m2 > 0) {
      lignes.push({ lib: `Fourniture et pose : ${BESOINS[choix].toLowerCase()} (${detailVitres(v)})`, qte: m2, unite: 'm²', pu });
      let tot = r2(m2 * pu);
      if (tot < g.film.minimum) { lignes.push({ lib: 'Complément forfait minimum de chantier', qte: 1, unite: 'forfait', pu: r2(g.film.minimum - tot) }); tot = g.film.minimum; }
      lignes.push({ lib: 'Contrôle du film et nettoyage complet des vitres à 1 mois', qte: 1, unite: 'forfait', pu: 0 });
      minutes += g.film.installation + Math.ceil(m2 * g.film.minutesM2);
    }
  }
  if (lav) {
    const v = cnt(d.service === 'both' ? d.vitresLavage : (d.vitresLavage || d.vitresFilm));
    const ext = d.cotes === 'ext', carreaux = !!d.carreaux;
    const coef = (ext ? g.lavage.extSeul : 1) * (carreaux ? g.lavage.carreaux : 1);
    let sous = 0, min = 0;
    for (const [k, n] of Object.entries(v)) {
      const pu = r2((g.lavage.prix[k] || 0) * coef);
      lignes.push({ lib: `Lavage ${ext ? 'extérieur' : 'intérieur et extérieur'} : ${VITRES[k].nom.toLowerCase()}${carreaux ? ' (petits carreaux)' : ''}`, qte: n, unite: 'u', pu });
      sous += n * pu; min += n * (g.lavage.minutes[k] || 10) * (ext ? 0.6 : 1) * (carreaux ? 1.4 : 1);
    }
    const rem = g.lavage.remise[d.freq] || 0;
    if (rem > 0 && sous > 0) { const x = r2(sous * rem); lignes.push({ lib: `Remise formule régulière (${FREQ[d.freq].toLowerCase()}), par passage`, qte: 1, unite: 'forfait', pu: -x }); sous = r2(sous - x); }
    if (sous > 0 && sous < g.lavage.minimum) lignes.push({ lib: 'Complément forfait minimum par passage (déplacement compris)', qte: 1, unite: 'forfait', pu: r2(g.lavage.minimum - sous) });
    if (min > 0) minutes += g.lavage.installation + Math.ceil(min);
  }
  const total = r2(lignes.reduce((t, l) => t + l.qte * l.pu, 0));
  return { lignes, total, duree: Math.max(30, Math.ceil(minutes / 15) * 15) };
}
export const totalDevis = lignes => r2((lignes || []).reduce((t, l) => t + (+l.qte || 0) * (+l.pu || 0), 0));

// ---------- dates et créneaux (heure de Paris) ----------
export function parisNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute };
}
export const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
export const weekday = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
export const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const toHHMM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fmtDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); };
export const fmtDuree = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
export const fmtHeure = t => t.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');

function occupe(date, planning, rdvs, ignoreId) {
  const out = [];
  for (const r of rdvs) if (r.date === date && r.id !== ignoreId) out.push([toMin(r.debut) - planning.tampon, toMin(r.debut) + r.duree + planning.tampon]);
  for (const b of planning.blocs || []) if (b.date === date) out.push([toMin(b.debut), toMin(b.fin)]);
  return out;
}
export const estOff = (date, planning) => (planning.off || []).some(o => date >= o.du && date <= (o.au || o.du));

export function creneauxLibres(planning, rdvs, duree, now = parisNow(), ignoreId) {
  const p = { ...PLANNING_DEFAUT, ...planning }; const res = [];
  for (let i = p.delaiJours; i <= p.horizon; i++) {
    const date = addDays(now.date, i), h = p.jours[weekday(date)];
    if (!h || estOff(date, p)) continue;
    const [o, f] = [toMin(h[0]), toMin(h[1])], busy = occupe(date, p, rdvs, ignoreId), heures = [];
    for (let t = o; t + duree <= f; t += p.pas) if (!busy.some(([a, b]) => t < b && t + duree > a)) heures.push(toHHMM(t));
    if (heures.length) res.push({ date, heures });
  }
  return res;
}
export const creneauLibre = (planning, rdvs, duree, date, debut, now, ignoreId) => creneauxLibres(planning, rdvs, duree, now, ignoreId).some(j => j.date === date && j.heures.includes(debut));

// ---------- utilitaires ----------
export const uid = (p = '') => p + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
export const jeton = () => crypto.randomBytes(18).toString('base64url');
export const normTel = t => { let d = String(t || '').replace(/\D/g, ''); if (d.startsWith('33') && d.length === 11) d = '0' + d.slice(2); return d; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n = 200) => String(s ?? '').trim().slice(0, n);

export function signer(secret, heures = 24 * 14) {
  const exp = Date.now() + heures * 3600e3, sig = crypto.createHmac('sha256', secret).update('admin.' + exp).digest('base64url');
  return `${exp}.${sig}`;
}
export function verifier(secret, tok) {
  if (!secret || !tok) return false; const [exp, sig] = String(tok).split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  const ok = crypto.createHmac('sha256', secret).update('admin.' + exp).digest('base64url');
  return ok.length === sig.length && crypto.timingSafeEqual(Buffer.from(ok), Buffer.from(sig));
}
const egal = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

// Nettoie une demande venant du site.
export function nettoyerDemande(b) {
  const service = ['lavage', 'film', 'both'].includes(b.service) ? b.service : null;
  const c = b.client || {};
  const d = {
    service, lieu: LIEUX[b.lieu] ? b.lieu : 'maison',
    besoins: Array.isArray(b.besoins) ? b.besoins.filter(x => BESOINS[x]).slice(0, 8) : [],
    vitrage: VITRAGE[b.vitrage] ? b.vitrage : null,
    vitresFilm: cnt(b.vitresFilm), vitresLavage: cnt(b.vitresLavage),
    cotes: b.cotes === 'ext' ? 'ext' : 'deux', carreaux: !!b.carreaux,
    acces: clip(b.acces, 60), freq: FREQ[b.freq] ? b.freq : 'once',
    message: clip(b.message, 1500),
    client: { prenom: clip(c.prenom, 60), nom: clip(c.nom, 60), tel: clip(c.tel, 30), email: clip(c.email, 120).toLowerCase(), adresse: clip(c.adresse, 160), cp: clip(c.cp, 10), ville: clip(c.ville, 80) }
  };
  const err = [];
  if (!service) err.push('service');
  if ((service === 'film' || service === 'both') && !nbOf(d.vitresFilm)) err.push('vitres');
  if (service === 'lavage' && !nbOf(d.vitresLavage)) err.push('vitres');
  if (!d.client.prenom) err.push('prenom');
  if (normTel(d.client.tel).length < 10) err.push('tel');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.client.email)) err.push('email');
  if (!/^\d{5}$/.test(d.client.cp)) err.push('cp');
  return { d, err };
}

// ---------- mails ----------
const BLEU = '#007BFF', NUIT = '#0A1A33';
export function gabarit(siteUrl, titre, corpsHtml, bouton) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f2f5f9;font-family:Arial,Helvetica,sans-serif;color:#1d2735">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:${NUIT};padding:22px 28px"><img src="${siteUrl}/img/logo-mail-blanc.png" width="120" alt="OBS Habitat" style="display:block;border:0"></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:${NUIT}">${titre}</h1>
<div style="font-size:15px;line-height:1.6">${corpsHtml}</div>
${bouton ? `<p style="margin:24px 0 8px"><a href="${bouton.url}" style="display:inline-block;background:${BLEU};color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:8px">${bouton.texte}</a></p>` : ''}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #e6ebf2;font-size:12px;line-height:1.6;color:#6b7686">OBS Habitat · ${ENTREPRISE.tel} · ${ENTREPRISE.mail} · <a href="${siteUrl}" style="color:#6b7686">${ENTREPRISE.site}</a><br>${ENTREPRISE.titulaire} · SIRET ${ENTREPRISE.siret}</td></tr>
</table></td></tr></table></body></html>`;
}
const texte = html => html.replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|div|tr|h1|li)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

export function resumeDemande(d) {
  const L = [];
  L.push(`<b>Lieu :</b> ${esc(LIEUX[d.lieu])}`);
  L.push(`<b>Service :</b> ${d.service === 'both' ? 'Pose de film + lavage' : d.service === 'film' ? 'Pose de film' : 'Lavage de vitres'}`);
  if (d.service !== 'lavage') {
    L.push(`<b>Besoins :</b> ${esc((d.besoins || []).map(b => BESOINS[b]).join(', ') || '—')}`);
    L.push(`<b>Vitrage :</b> ${esc(VITRAGE[d.vitrage] || '—')}`);
    L.push(`<b>À équiper :</b> ${esc(detailVitres(d.vitresFilm))} (≈ ${String(m2Of(d.vitresFilm)).replace('.', ',')} m²)`);
  }
  if (d.service !== 'film') {
    L.push(`<b>À laver :</b> ${esc(detailVitres(d.vitresLavage))}`);
    L.push(`<b>Côtés :</b> ${d.cotes === 'ext' ? 'extérieur seulement' : 'intérieur et extérieur'}${d.carreaux ? ' · petits carreaux' : ''}`);
    L.push(`<b>Fréquence :</b> ${FREQ[d.freq]}`);
  }
  if (d.acces) L.push(`<b>Accès :</b> ${esc(d.acces)}`);
  if (d.message) L.push(`<b>Message :</b> ${esc(d.message)}`);
  return L.join('<br>');
}
const nomClient = c => `${c.prenom || ''} ${c.nom || ''}`.trim();

// ---------- API ----------
export function makeApi({ store, mailer, env = {}, now = () => new Date() }) {
  const SITE = (env.SITE_URL || 'https://obshabitat.fr').replace(/\/$/, '');
  const NOTIF = env.NOTIF_EMAIL || ENTREPRISE.mail;
  const SECRET = env.ADMIN_PASSWORD || '';
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const getGrille = async () => { const g = await store.getJSON('config/grille'); return g ? { ...GRILLE_DEFAUT, ...g, lavage: { ...GRILLE_DEFAUT.lavage, ...g.lavage }, film: { ...GRILLE_DEFAUT.film, ...g.film } } : GRILLE_DEFAUT; };
  const getPlanning = async () => ({ ...PLANNING_DEFAUT, ...(await store.getJSON('config/planning') || {}) });
  const getEntreprise = async () => ({ ...ENTREPRISE, ...(await store.getJSON('config/entreprise') || {}) });
  const demandes = async () => (await Promise.all((await store.list('demandes/')).map(k => store.getJSON(k)))).filter(Boolean);
  const clients = async () => (await Promise.all((await store.list('clients/')).map(k => store.getJSON(k)))).filter(Boolean);
  const pourAdmin = d => ({ ...d, lien: d.token ? `${SITE}/devis?t=${d.token}` : null, token: undefined });
  const rdvsDe = ds => ds.filter(d => d.rdv && ['reserve'].includes(d.statut)).map(d => ({ id: d.id, ...d.rdv }));
  const envoyer = async m => { try { if (mailer) await mailer({ ...m, text: m.text || texte(m.html) }); return true; } catch (e) { console.error('mail', e?.message); return false; } };
  const parToken = async t => { if (!t || typeof t !== 'string' || t.length > 60) return null; const id = await store.getJSON('tokens/' + t.replace(/[^\w-]/g, '')); return id ? await store.getJSON('demandes/' + id.id) : null; };
  const vuePublique = (d, e) => ({
    num: d.devis?.num, date: d.devis?.envoyeLe, validite: d.devis?.validite, lignes: d.devis?.lignes || [], total: totalDevis(d.devis?.lignes), duree: d.devis?.duree, note: d.devis?.note || '',
    statut: d.statut, client: d.client, rdv: d.rdv || null, acceptation: d.acceptation || null, service: d.service, entreprise: e
  });

  async function lierClient(d) {
    const tel = normTel(d.client.tel), mail = d.client.email; const tous = await clients();
    let c = tous.find(x => (mail && x.email === mail) || (tel && normTel(x.tel) === tel));
    const t = now().toISOString();
    if (!c) c = { id: uid('c'), cree: t, source: 'site', etape: 'demande reçue', type: 'prospect', notes: '', relance: '', historique: [], demandes: [] };
    Object.assign(c, { prenom: d.client.prenom || c.prenom, nom: d.client.nom || c.nom, tel: d.client.tel || c.tel, email: mail || c.email, adresse: d.client.adresse || c.adresse, cp: d.client.cp || c.cp, ville: d.client.ville || c.ville });
    if (!c.demandes.includes(d.id)) c.demandes.push(d.id);
    c.historique = [...(c.historique || []), { le: t, texte: 'Demande de devis reçue sur le site' }].slice(-50);
    c.maj = t; await store.setJSON('clients/' + c.id, c); return c.id;
  }
  async function journal(clientId, txt, patch = {}) {
    if (!clientId) return; const c = await store.getJSON('clients/' + clientId); if (!c) return;
    c.historique = [...(c.historique || []), { le: now().toISOString(), texte: txt }].slice(-50); Object.assign(c, patch, { maj: now().toISOString() });
    await store.setJSON('clients/' + clientId, c);
  }

  const routes = {
    // ----- public -----
    'POST /api/demande': async (req) => {
      const b = await req.json().catch(() => null); if (!b) return json({ error: 'json' }, 400);
      if (b.site) return json({ ok: true }); // pot de miel anti-robots
      const { d, err } = nettoyerDemande(b); if (err.length) return json({ error: 'champs', champs: err }, 400);
      const id = uid('d'), t = now().toISOString(), g = await getGrille();
      const photos = [];
      for (const [i, p] of (Array.isArray(b.photos) ? b.photos.slice(0, 4) : []).entries()) {
        const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(p)); if (!m || m[2].length > 2_400_000) continue;
        const key = `photos/${id}-${i + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`; await store.setBin(key, Buffer.from(m[2], 'base64'), { type: 'image/' + m[1] }); photos.push(key);
      }
      const devis = brouillonDevis(d, g);
      const dem = { id, cree: t, statut: 'nouvelle', ...d, photos, devis: { ...devis, note: '', validite: '' } };
      dem.clientId = await lierClient(dem);
      await store.setJSON('demandes/' + id, dem);
      const qui = nomClient(d.client);
      await envoyer({
        to: NOTIF, replyTo: d.client.email, subject: `Nouvelle demande : ${qui} (${d.service === 'both' ? 'film + lavage' : d.service})`,
        html: gabarit(SITE, `Nouvelle demande de ${esc(qui)}`, `${resumeDemande(dem)}<br><br><b>Client :</b> ${esc(qui)} · ${esc(d.client.tel)} · ${esc(d.client.email)}<br>${esc([d.client.adresse, d.client.cp, d.client.ville].filter(Boolean).join(' '))}<br>${photos.length ? `<b>Photos :</b> ${photos.length}<br>` : ''}<br><b>Brouillon de devis :</b> ${fmtEur(devis.total)} · durée estimée ${fmtDuree(devis.duree)}`, { url: `${SITE}/admin#d=${id}`, texte: 'Vérifier et envoyer le devis' })
      });
      await envoyer({
        to: d.client.email, replyTo: NOTIF, subject: 'OBS Habitat : nous avons bien reçu votre demande',
        html: gabarit(SITE, `Merci ${esc(d.client.prenom)}, votre demande est bien reçue`, `Nous préparons votre devis à partir de vos réponses${photos.length ? ' et de vos photos' : ''}. Vous le recevrez <b>par e-mail sous 24 h</b> (jours ouvrés).<br><br>Dans ce mail, un lien vous permettra d'accepter le devis en ligne et de choisir directement votre date d'intervention.<br><br><span style="color:#6b7686">Récapitulatif :</span><br>${resumeDemande(dem)}<br><br>Une question ? Répondez simplement à ce mail ou écrivez-nous sur WhatsApp au ${ENTREPRISE.tel}.`)
      });
      return json({ ok: true });
    },
    'POST /api/contact': async (req) => {
      const b = await req.json().catch(() => null); if (!b || b.site) return json({ ok: true });
      const c = { prenom: clip(b.prenom, 60), nom: clip(b.nom, 60), tel: clip(b.tel, 30), cp: clip(b.cp, 10), email: clip(b.email, 120).toLowerCase(), message: clip(b.message, 2000) };
      if (!c.prenom || normTel(c.tel).length < 10) return json({ error: 'champs' }, 400);
      const t = now().toISOString(), tous = await clients(); const tel = normTel(c.tel);
      let cl = tous.find(x => (c.email && x.email === c.email) || normTel(x.tel) === tel) || { id: uid('c'), cree: t, source: 'site', etape: 'à recontacter', type: 'prospect', notes: '', relance: '', historique: [], demandes: [] };
      Object.assign(cl, { prenom: c.prenom || cl.prenom, nom: c.nom || cl.nom, tel: c.tel || cl.tel, email: c.email || cl.email, cp: c.cp || cl.cp, maj: t });
      cl.historique = [...(cl.historique || []), { le: t, texte: 'Message du site : ' + c.message }].slice(-50);
      await store.setJSON('clients/' + cl.id, cl);
      await envoyer({ to: NOTIF, replyTo: c.email || undefined, subject: `Message du site : ${nomClient(c)}`, html: gabarit(SITE, `Message de ${esc(nomClient(c))}`, `${esc(c.message).replace(/\n/g, '<br>')}<br><br>${esc(c.tel)} · ${esc(c.email)} · ${esc(c.cp)}`, { url: `${SITE}/admin#c=${cl.id}`, texte: 'Ouvrir la fiche' }) });
      return json({ ok: true });
    },
    'GET /api/devis': async (req, url) => {
      const d = await parToken(url.searchParams.get('t')); if (!d || !d.devis?.num) return json({ error: 'introuvable' }, 404);
      return json(vuePublique(d, await getEntreprise()));
    },
    'GET /api/creneaux': async (req, url) => {
      const d = await parToken(url.searchParams.get('t')); if (!d || !d.devis?.num) return json({ error: 'introuvable' }, 404);
      const ds = await demandes(); return json({ duree: d.devis.duree, jours: creneauxLibres(await getPlanning(), rdvsDe(ds), d.devis.duree, parisNow(now()), d.id) });
    },
    'POST /api/accepter': async (req) => {
      const b = await req.json().catch(() => ({})); const d = await parToken(b.t);
      if (!d || !d.devis?.num) return json({ error: 'introuvable' }, 404);
      if (!['devis_envoye', 'accepte', 'reserve'].includes(d.statut)) return json({ error: 'statut' }, 409);
      const nom = clip(b.nom, 100); if (!nom || !b.accord) return json({ error: 'accord' }, 400);
      const e = await getEntreprise(); const t = now();
      if (d.devis.validite && parisNow(t).date > d.devis.validite) return json({ error: 'expire' }, 410);
      let rdv = null;
      if (b.date && b.debut) {
        const ds = await demandes();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.debut) || !creneauLibre(await getPlanning(), rdvsDe(ds), d.devis.duree, b.date, b.debut, parisNow(t), d.id)) return json({ error: 'creneau' }, 409);
        rdv = { date: b.date, debut: b.debut, duree: d.devis.duree };
      }
      d.acceptation = d.acceptation || { nom, le: t.toISOString() };
      if (rdv) { d.rdv = rdv; d.statut = 'reserve'; } else if (d.statut === 'devis_envoye') d.statut = 'accepte';
      await store.setJSON('demandes/' + d.id, d);
      const total = fmtEur(totalDevis(d.devis.lignes)), qui = nomClient(d.client);
      const quand = rdv ? `${fmtDate(rdv.date)} à ${fmtHeure(rdv.debut)}` : '';
      await journal(d.clientId, rdv ? `Devis ${d.devis.num} accepté, rendez-vous le ${quand}` : `Devis ${d.devis.num} accepté (date à fixer)`, { type: 'client', etape: rdv ? 'rendez-vous réservé' : 'devis accepté' });
      const waTxt = encodeURIComponent(`Bonjour ${d.client.prenom}, c'est Kamel d'OBS Habitat. Je vous confirme mon passage ${rdv ? 'le ' + quand : ''} pour votre devis ${d.devis.num} (${total}). À bientôt !`);
      await envoyer({ to: NOTIF, subject: `${rdv ? 'Rendez-vous réservé' : 'Devis accepté'} : ${qui}, ${total}`, html: gabarit(SITE, `${esc(qui)} a accepté le devis ${d.devis.num}`, `${rdv ? `<b>Rendez-vous :</b> ${quand} (${fmtDuree(rdv.duree)})<br>` : 'Pas encore de date choisie.<br>'}<b>Total :</b> ${total}<br><b>Adresse :</b> ${esc([d.client.adresse, d.client.cp, d.client.ville].filter(Boolean).join(' '))}<br><b>Téléphone :</b> ${esc(d.client.tel)}<br><br><a href="https://wa.me/${normTel(d.client.tel).replace(/^0/, '33')}?text=${waTxt}">Envoyer la confirmation sur WhatsApp</a>`, { url: `${SITE}/admin#d=${d.id}`, texte: 'Ouvrir dans le back-office' }) });
      await envoyer({ to: d.client.email, replyTo: NOTIF, subject: rdv ? `OBS Habitat : rendez-vous le ${quand}` : 'OBS Habitat : devis accepté', html: gabarit(SITE, rdv ? 'Votre rendez-vous est réservé' : 'Merci, votre devis est accepté', `${rdv ? `Nous passons <b>le ${quand}</b> (durée estimée : ${fmtDuree(rdv.duree)}) à l'adresse indiquée dans votre demande.<br>Kamel vous enverra une confirmation sur WhatsApp.` : 'Nous revenons vers vous pour fixer la date.'}<br><br><b>Devis ${d.devis.num} :</b> ${total}<br>${esc(e.paiement)}`, { url: `${SITE}/devis?t=${encodeURIComponent(b.t)}`, texte: 'Revoir mon devis' }) });
      return json({ ok: true, statut: d.statut, rdv: d.rdv || null });
    },

    // ----- back-office -----
    'POST /api/admin/login': async (req) => {
      const b = await req.json().catch(() => ({}));
      if (!SECRET) return json({ error: 'ADMIN_PASSWORD manquant dans Netlify' }, 503);
      if (!b.password || !egal(b.password, SECRET)) { await new Promise(r => setTimeout(r, 600)); return json({ error: 'mot de passe' }, 401); }
      return json({ token: signer(SECRET) });
    },
    'GET /api/admin/data': async () => {
      const ds = (await demandes()).map(d => (pourAdmin(d))).sort((a, b) => b.cree.localeCompare(a.cree));
      const cs = (await clients()).sort((a, b) => (b.maj || b.cree).localeCompare(a.maj || a.cree));
      return json({ demandes: ds, clients: cs, planning: await getPlanning(), grille: await getGrille(), entreprise: await getEntreprise(), vitres: VITRES, besoins: BESOINS, aujourdhui: parisNow(now()).date, mail: !!mailer });
    },
    'GET /api/admin/photo': async (req, url) => {
      const k = url.searchParams.get('k') || ''; if (!/^photos\/[\w.-]+$/.test(k)) return json({ error: 'cle' }, 400);
      const b = await store.getBin(k); if (!b) return json({ error: 'introuvable' }, 404);
      return new Response(b, { headers: { 'content-type': k.endsWith('.png') ? 'image/png' : k.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
    },
    'POST /api/admin/demande': async (req) => {
      const b = await req.json().catch(() => ({})); const d = await store.getJSON('demandes/' + String(b.id || '').replace(/[^\w]/g, ''));
      if (!d) return json({ error: 'introuvable' }, 404);
      const p = b.patch || {};
      if (p.devis) {
        const lignes = (p.devis.lignes || []).slice(0, 40).map(l => ({ lib: clip(l.lib, 200), qte: +l.qte || 0, unite: clip(l.unite, 10) || 'u', pu: Math.round((+l.pu || 0) * 100) / 100 }));
        d.devis = { ...d.devis, lignes, duree: Math.max(15, Math.min(600, Math.round(+p.devis.duree || d.devis.duree || 60))), note: clip(p.devis.note, 1000) };
      }
      if (p.statut && ['nouvelle', 'devis_envoye', 'accepte', 'reserve', 'termine', 'refuse', 'annule'].includes(p.statut)) {
        if (p.statut === 'annule' || p.statut === 'refuse') await journal(d.clientId, p.statut === 'annule' ? 'Rendez-vous annulé' : 'Devis refusé', p.statut === 'refuse' ? { etape: 'pas intéressé' } : {});
        if (p.statut === 'termine') await journal(d.clientId, 'Intervention réalisée', { type: 'client', etape: 'client' });
        d.statut = p.statut;
      }
      if (p.rdv !== undefined) {
        if (p.rdv === null) { d.rdv = null; if (d.statut === 'reserve') d.statut = d.acceptation ? 'accepte' : 'devis_envoye'; }
        else if (/^\d{4}-\d{2}-\d{2}$/.test(p.rdv.date) && /^\d{2}:\d{2}$/.test(p.rdv.debut)) { d.rdv = { date: p.rdv.date, debut: p.rdv.debut, duree: Math.max(15, +p.rdv.duree || d.devis.duree) }; d.statut = 'reserve'; await journal(d.clientId, `Rendez-vous fixé le ${fmtDate(d.rdv.date)} à ${fmtHeure(d.rdv.debut)}`, { type: 'client', etape: 'rendez-vous réservé' }); }
      }
      if (p.client) for (const k of ['prenom', 'nom', 'tel', 'email', 'adresse', 'cp', 'ville']) if (p.client[k] !== undefined) d.client[k] = clip(p.client[k], 160);
      if (p.notes !== undefined) d.notes = clip(p.notes, 2000);
      d.maj = now().toISOString(); await store.setJSON('demandes/' + d.id, d);
      return json({ ok: true, demande: pourAdmin(d) });
    },
    'POST /api/admin/envoyer-devis': async (req) => {
      const b = await req.json().catch(() => ({})); const d = await store.getJSON('demandes/' + String(b.id || '').replace(/[^\w]/g, ''));
      if (!d) return json({ error: 'introuvable' }, 404);
      if (!d.devis?.lignes?.length) return json({ error: 'devis vide' }, 400);
      const e = await getEntreprise(), t = now(), auj = parisNow(t).date;
      if (!d.devis.num) {
        const an = auj.slice(0, 4), c = (await store.getJSON('meta/compteur')) || {}; const n = (c[an] || 0) + 1; c[an] = n;
        await store.setJSON('meta/compteur', c); d.devis.num = `D-${an}-${String(n).padStart(3, '0')}`;
      }
      if (!d.token) { d.token = jeton(); await store.setJSON('tokens/' + d.token, { id: d.id }); }
      d.devis.envoyeLe = auj; d.devis.validite = addDays(auj, e.validiteJours || 30);
      if (['nouvelle', 'refuse'].includes(d.statut)) d.statut = 'devis_envoye';
      await store.setJSON('demandes/' + d.id, d);
      const total = fmtEur(totalDevis(d.devis.lignes)), lien = `${SITE}/devis?t=${d.token}`;
      const ok = await envoyer({ to: d.client.email, replyTo: NOTIF, subject: `Votre devis OBS Habitat n° ${d.devis.num}`, html: gabarit(SITE, `Bonjour ${esc(d.client.prenom)}, voici votre devis`, `Montant : <b>${total}</b> (${esc(e.tva)})<br>Durée estimée de l'intervention : ${fmtDuree(d.devis.duree)}<br>Devis valable jusqu'au ${fmtDate(d.devis.validite)}.${d.devis.note ? `<br><br>${esc(d.devis.note).replace(/\n/g, '<br>')}` : ''}<br><br>En cliquant sur le bouton, vous pouvez consulter le devis détaillé, l'accepter et <b>choisir directement votre date d'intervention</b>.`, { url: lien, texte: 'Voir le devis et réserver ma date' }) });
      await journal(d.clientId, `Devis ${d.devis.num} envoyé (${total})`, { etape: 'devis envoyé' });
      return json({ ok: true, mail: ok, lien, demande: pourAdmin(d) });
    },
    'POST /api/admin/supprimer-demande': async (req) => {
      const b = await req.json().catch(() => ({})); const id = String(b.id || '').replace(/[^\w]/g, ''); const d = await store.getJSON('demandes/' + id);
      if (!d) return json({ ok: true });
      for (const k of d.photos || []) await store.del(k);
      if (d.token) await store.del('tokens/' + d.token);
      await store.del('demandes/' + id);
      if (d.clientId) { const c = await store.getJSON('clients/' + d.clientId); if (c) { c.demandes = (c.demandes || []).filter(x => x !== id); await store.setJSON('clients/' + c.id, c); } }
      return json({ ok: true });
    },
    'POST /api/admin/client': async (req) => {
      const b = await req.json().catch(() => ({})); const c0 = b.client || {}; const t = now().toISOString();
      let c = c0.id ? await store.getJSON('clients/' + String(c0.id).replace(/[^\w]/g, '')) : null;
      if (!c) c = { id: uid('c'), cree: t, historique: [], demandes: [] };
      for (const k of ['prenom', 'nom', 'entreprise', 'tel', 'email', 'adresse', 'cp', 'ville', 'source', 'etape', 'type', 'relance', 'notes']) if (c0[k] !== undefined) c[k] = clip(c0[k], k === 'notes' ? 3000 : 160);
      if (b.ajoutHistorique) c.historique = [...(c.historique || []), { le: t, texte: clip(b.ajoutHistorique, 500) }].slice(-50);
      c.maj = t; await store.setJSON('clients/' + c.id, c); return json({ ok: true, client: c });
    },
    'POST /api/admin/supprimer-client': async (req) => { const b = await req.json().catch(() => ({})); await store.del('clients/' + String(b.id || '').replace(/[^\w]/g, '')); return json({ ok: true }); },
    'POST /api/admin/planning': async (req) => {
      const b = await req.json().catch(() => ({})); const p = b.planning || {}; const cur = await getPlanning();
      const hh = /^\d{2}:\d{2}$/, dd = /^\d{4}-\d{2}-\d{2}$/;
      const jours = {}; for (const k of ['0', '1', '2', '3', '4', '5', '6']) { const v = (p.jours || cur.jours)[k]; jours[k] = Array.isArray(v) && hh.test(v[0]) && hh.test(v[1]) && v[0] < v[1] ? [v[0], v[1]] : null; }
      const off = (p.off || cur.off).filter(o => dd.test(o.du) && dd.test(o.au || o.du)).slice(0, 200).map(o => ({ id: o.id || uid('o'), du: o.du, au: o.au || o.du, motif: clip(o.motif, 80) }));
      const blocs = (p.blocs || cur.blocs).filter(o => dd.test(o.date) && hh.test(o.debut) && hh.test(o.fin) && o.debut < o.fin).slice(0, 300).map(o => ({ id: o.id || uid('b'), date: o.date, debut: o.debut, fin: o.fin, motif: clip(o.motif, 80) }));
      const n = (v, a, z, def) => Math.max(a, Math.min(z, Math.round(+v || def)));
      const planning = { jours, off, blocs, pas: n(p.pas, 15, 120, cur.pas), tampon: n(p.tampon ?? cur.tampon, 0, 120, cur.tampon), delaiJours: n(p.delaiJours ?? cur.delaiJours, 0, 14, cur.delaiJours), horizon: n(p.horizon, 7, 90, cur.horizon) };
      await store.setJSON('config/planning', planning); return json({ ok: true, planning });
    },
    'POST /api/admin/grille': async (req) => {
      const b = await req.json().catch(() => ({})); const g = b.grille || {}; const base = await getGrille();
      const num = (v, d) => { const x = +v; return Number.isFinite(x) && x >= 0 && x < 100000 ? Math.round(x * 100) / 100 : d; };
      const pick = (o, d) => Object.fromEntries(Object.keys(d).map(k => [k, num(o?.[k], d[k])]));
      const grille = {
        lavage: { ...base.lavage, prix: pick(g.lavage?.prix, base.lavage.prix), minutes: pick(g.lavage?.minutes, base.lavage.minutes), installation: num(g.lavage?.installation, base.lavage.installation), minimum: num(g.lavage?.minimum, base.lavage.minimum), extSeul: num(g.lavage?.extSeul, base.lavage.extSeul), carreaux: num(g.lavage?.carreaux, base.lavage.carreaux), remise: pick(g.lavage?.remise, base.lavage.remise) },
        film: { ...base.film, m2: pick(g.film?.m2, base.film.m2), minutesM2: num(g.film?.minutesM2, base.film.minutesM2), installation: num(g.film?.installation, base.film.installation), minimum: num(g.film?.minimum, base.film.minimum) },
        deplacement: clip(g.deplacement ?? base.deplacement, 200)
      };
      await store.setJSON('config/grille', grille); return json({ ok: true, grille });
    },
    'POST /api/admin/entreprise': async (req) => {
      const b = await req.json().catch(() => ({})); const e = b.entreprise || {};
      const out = {}; for (const k of ['assurance', 'paiement']) if (e[k] !== undefined) out[k] = clip(e[k], 300);
      if (e.validiteJours !== undefined) out.validiteJours = Math.max(7, Math.min(90, Math.round(+e.validiteJours) || 30));
      const cur = await store.getJSON('config/entreprise') || {}; await store.setJSON('config/entreprise', { ...cur, ...out }); return json({ ok: true, entreprise: await getEntreprise() });
    },
    'POST /api/admin/brouillon': async (req) => {
      const b = await req.json().catch(() => ({})); const d = await store.getJSON('demandes/' + String(b.id || '').replace(/[^\w]/g, ''));
      if (!d) return json({ error: 'introuvable' }, 404); return json({ ok: true, devis: brouillonDevis(d, await getGrille()) });
    },
    'GET /api/admin/creneaux': async (req, url) => {
      const duree = Math.max(15, Math.min(600, +url.searchParams.get('duree') || 60));
      return json({ jours: creneauxLibres({ ...(await getPlanning()), delaiJours: 0 }, rdvsDe(await demandes()), duree, parisNow(now()), url.searchParams.get('ignore') || undefined) });
    }
  };

  return async function handler(req) {
    const url = new URL(req.url); const path = url.pathname.replace(/\/+$/, '');
    const key = `${req.method} ${path}`; const fn = routes[key];
    if (!fn) return json({ error: 'route' }, 404);
    if (path.startsWith('/api/admin/') && path !== '/api/admin/login') {
      const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('auth');
      if (!verifier(SECRET, tok)) return json({ error: 'auth' }, 401);
    }
    try { return await fn(req, url); } catch (e) { console.error(e); return json({ error: 'serveur' }, 500); }
  };
}
