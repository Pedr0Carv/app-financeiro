// @ts-nocheck
// Pei! · Edge Function "pei-rotina" (Supabase)
// Recebe POST com JSON { acao }:
//   rotina → envia as notificações do dia (Apps Script, header x-pei-token)
//   backup → devolve um JSON com todas as tabelas (Apps Script, header x-pei-token)
//   teste  → envia uma notificação de teste para os aparelhos de quem pediu (botão no app)
import { createClient } from 'npm:@supabase/supabase-js@2';

const APP = 'https://pedr0carv.github.io/app-financeiro/';
const TABELAS = ['perfis', 'categorias', 'cartoes', 'contas_recorrentes', 'pagamentos', 'lancamentos', 'faturas_pagas', 'pessoas', 'a_receber', 'entradas', 'notas_conta'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

// A chave secreta vem do próprio Supabase (variáveis automáticas da função); nunca fica no código
function chaveServico() {
  try { const j = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); if (j.default) return j.default; } catch { /* projeto com chaves antigas */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}
const db = createClient(Deno.env.get('SUPABASE_URL'), chaveServico(), { auth: { persistSession: false, autoRefreshToken: false } });

// ---------- Web Push (RFC 8291 e VAPID RFC 8292) só com WebCrypto ----------
const te = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - t.length % 4) % 4)), c => c.charCodeAt(0));
const junta = (...ps) => { const r = new Uint8Array(ps.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of ps) { r.set(p, o); o += p.length; } return r; };
const hkdf = async (salt, ikm, info, bytes) => new Uint8Array(await crypto.subtle.deriveBits(
  { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));

// Par de chaves do servidor: criado na primeira execução. A privada fica em pei_config (o app não lê);
// a pública vai para pei_publico, que o app usa para ligar as notificações no aparelho.
async function chavesVapid() {
  const { data, error } = await db.from('pei_config').select('chave, valor').in('chave', ['vapid_publica', 'vapid_privada']);
  if (error) throw error;
  const m = Object.fromEntries(data.map(x => [x.chave, x.valor]));
  if (!m.vapid_publica || !m.vapid_privada) {
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    m.vapid_publica = b64u(await crypto.subtle.exportKey('raw', par.publicKey));
    m.vapid_privada = JSON.stringify(await crypto.subtle.exportKey('jwk', par.privateKey));
    const r = await db.from('pei_config').insert([{ chave: 'vapid_publica', valor: m.vapid_publica }, { chave: 'vapid_privada', valor: m.vapid_privada }]);
    if (r.error) throw r.error;
  }
  await db.from('pei_publico').upsert({ chave: 'vapid_publica', valor: m.vapid_publica });
  return { publica: m.vapid_publica, privada: await crypto.subtle.importKey('jwk', JSON.parse(m.vapid_privada), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) };
}

async function jwtVapid(endpoint, v) {
  const parte = o => b64u(te.encode(JSON.stringify(o)));
  const corpo = parte({ typ: 'JWT', alg: 'ES256' }) + '.' + parte({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP });
  return corpo + '.' + b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.privada, te.encode(corpo)));
}

// Cifra a mensagem só para aquele aparelho (aes128gcm): nem o Google nem a Apple conseguem ler
async function cifrar(texto, p256dh, auth) {
  const ua = deB64u(p256dh), salt = crypto.getRandomValues(new Uint8Array(16));
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(deB64u(auth), ecdh, junta(te.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const chave = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cifra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, chave, junta(te.encode(texto), new Uint8Array([2]))));
  return junta(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, cifra);
}

async function enviar(insc, msg, v) {
  const r = await fetch(insc.endpoint, {
    method: 'POST',
    headers: { Authorization: `vapid t=${await jwtVapid(insc.endpoint, v)}, k=${v.publica}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' },
    body: await cifrar(JSON.stringify(msg), insc.p256dh, insc.auth)
  });
  await r.body?.cancel();
  return r.status;
}

// Envia para todos os aparelhos; aparelho que respondeu 404/410 desinstalou ou trocou de navegador
async function enviarPara(inscs, msgs, v, mortas) {
  let ok = 0, falhas = 0;
  for (const s of inscs) for (const m of msgs) {
    try {
      const st = await enviar(s, m, v);
      if (st === 404 || st === 410) { mortas.push(s.id); break; }
      if (st < 300) ok++; else { falhas++; console.error('push', st, new URL(s.endpoint).host); }
    } catch (e) { falhas++; console.error('push', e?.message); }
  }
  return { ok, falhas };
}

const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const emPartes = (lista, n = 200) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

async function rotina() {
  const v = await chavesVapid(), hoje = hojeSP();
  const { data: itens, error } = await db.from('agenda_push').select('id, user_id, chave, titulo, corpo, aba').eq('quando', hoje).is('enviado_em', null).order('chave').limit(10000);
  if (error) throw error;
  const porPessoa = {};
  for (const x of itens) (porPessoa[x.user_id] ||= []).push(x);
  const ids = Object.keys(porPessoa), inscs = [];
  for (const parte of emPartes(ids)) {
    const r = await db.from('push_inscricoes').select('id, user_id, endpoint, p256dh, auth').in('user_id', parte);
    if (r.error) throw r.error;
    inscs.push(...r.data);
  }
  let enviados = 0, falhas = 0;
  const mortas = [];
  for (const u of ids) {
    const xs = porPessoa[u];
    // Mais de 3 avisos no mesmo dia viram um só, para não encher o celular
    const msgs = xs.length > 3
      ? [{ titulo: `Pei! · ${xs.length} avisos para hoje`, corpo: xs.map(x => x.titulo).join(' · ').slice(0, 280), aba: 'resumo', tag: 'pei-' + hoje }]
      : xs.map(x => ({ titulo: x.titulo, corpo: x.corpo, aba: x.aba || 'resumo', tag: x.chave }));
    const r = await enviarPara(inscs.filter(s => s.user_id === u), msgs, v, mortas);
    enviados += r.ok; falhas += r.falhas;
  }
  for (const parte of emPartes(mortas)) await db.from('push_inscricoes').delete().in('id', parte);
  const agora = new Date().toISOString();
  for (const parte of emPartes(itens.map(x => x.id))) await db.from('agenda_push').update({ enviado_em: agora }).in('id', parte);
  await db.from('agenda_push').delete().lt('quando', hoje);
  // Registro da execução: também mantém o projeto ativo (o plano gratuito pausa após 7 dias parado)
  await db.from('pei_config').upsert({ chave: 'ultima_rotina', valor: agora, atualizado_em: agora });
  return { hoje, avisos: itens.length, pessoas: ids.length, enviados, falhas, aparelhos_removidos: mortas.length };
}

async function backup() {
  const out = { gerado_em: new Date().toISOString(), tabelas: {} };
  for (const t of TABELAS) {
    const linhas = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await db.from(t).select('*').order(t === 'perfis' ? 'user_id' : 'id').range(i, i + 999);
      if (error) { out.tabelas[t] = { erro: error.message }; break; }
      linhas.push(...data);
      if (data.length < 1000) { out.tabelas[t] = linhas; break; }
    }
  }
  return out;
}

async function teste(req) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data?.user) return resposta({ erro: 'Entre na sua conta para testar.' }, 401);
  const v = await chavesVapid(), mortas = [];
  const { data: inscs } = await db.from('push_inscricoes').select('id, endpoint, p256dh, auth').eq('user_id', data.user.id);
  const r = await enviarPara(inscs || [], [{ titulo: 'Teste do Pei!', corpo: 'Tudo certo: as notificações chegam neste aparelho, mesmo com o app fechado.', aba: 'perfil', tag: 'pei-teste' }], v, mortas);
  if (mortas.length) await db.from('push_inscricoes').delete().in('id', mortas);
  return resposta({ enviados: r.ok });
}

const resposta = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let acao = '';
  try { acao = (await req.json()).acao; } catch { /* corpo vazio */ }
  try {
    if (acao === 'teste') return await teste(req);
    const token = Deno.env.get('PEI_TOKEN');
    if (!token || req.headers.get('x-pei-token') !== token) return resposta({ erro: 'Token inválido' }, 401);
    if (acao === 'rotina') return resposta(await rotina());
    if (acao === 'backup') return resposta(await backup());
    return resposta({ erro: 'Ação desconhecida' }, 400);
  } catch (e) {
    console.error(e);
    return resposta({ erro: String(e?.message || e) }, 500);
  }
});
