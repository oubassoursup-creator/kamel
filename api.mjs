// Point d'entrée Netlify : branche le stockage (Netlify Blobs) et l'envoi de mails (SMTP OVH) sur la logique métier.
import { getStore } from '@netlify/blobs';
import nodemailer from 'nodemailer';
import { makeApi } from '../../lib/core.mjs';

let api;
function init() {
  const s = getStore({ name: 'obs', consistency: 'strong' });
  const store = {
    getJSON: k => s.get(k, { type: 'json' }),
    setJSON: (k, v) => s.setJSON(k, v),
    list: async prefix => (await s.list({ prefix })).blobs.map(b => b.key),
    del: k => s.delete(k),
    getBin: k => s.get(k, { type: 'arrayBuffer' }),
    setBin: (k, buf, meta) => s.set(k, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { metadata: meta || {} })
  };
  const env = process.env;
  let mailer = null;
  if (env.SMTP_PASS) {
    const t = nodemailer.createTransport({
      host: env.SMTP_HOST || 'ssl0.ovh.net', port: +(env.SMTP_PORT || 465), secure: true,
      auth: { user: env.SMTP_USER || 'contact@obshabitat.fr', pass: env.SMTP_PASS }
    });
    const from = `"OBS Habitat" <${env.SMTP_USER || 'contact@obshabitat.fr'}>`;
    mailer = m => t.sendMail({ from, to: m.to, replyTo: m.replyTo, subject: m.subject, html: m.html, text: m.text });
  }
  return makeApi({ store, mailer, env });
}

export default async (req) => { api = api || init(); return api(req); };
export const config = { path: '/api/*' };
