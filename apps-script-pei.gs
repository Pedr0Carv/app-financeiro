// Pei! · rotina diária no Google Apps Script
// Todo dia entre 9h e 10h: manda as notificações do dia, salva um backup no Drive e mantém o Supabase ativo.
// Propriedades do script (Configurações do projeto > Propriedades do script):
//   SUPABASE_URL              ex.: https://xxxx.supabase.co
//   SUPABASE_PUBLISHABLE_KEY  a chave publicável (a mesma que está no index.html)
//   PEI_TOKEN                 criada pela função configurar(); copie para o secret de mesmo nome no Supabase
const P = PropertiesService.getScriptProperties();
const PASTA = 'Pei! backups';
const MANTER = 30;

// Rode uma vez: cria o token (se ainda não existir) e agenda a rotina diária
function configurar() {
  if (!P.getProperty('PEI_TOKEN')) P.setProperty('PEI_TOKEN', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'rotinaDiaria').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('rotinaDiaria').timeBased().everyDays(1).atHour(9).inTimezone('America/Sao_Paulo').create();
  console.log('Pronto. Copie o PEI_TOKEN das Propriedades do script para os secrets da Edge Function no Supabase.');
}

function rotinaDiaria() {
  console.log('Notificações: ' + chamar('rotina'));
  salvarBackup(chamar('backup'));
}

// Use para conferir a configuração sem esperar o horário (também cria as chaves das notificações na primeira vez)
function testar() {
  console.log('Notificações: ' + chamar('rotina'));
  const b = JSON.parse(chamar('backup'));
  console.log('Backup: ' + Object.entries(b.tabelas).map(([t, l]) => t + ' ' + (Array.isArray(l) ? l.length : 'erro')).join(', '));
}

function chamar(acao) {
  const url = P.getProperty('SUPABASE_URL'), chave = P.getProperty('SUPABASE_PUBLISHABLE_KEY'), token = P.getProperty('PEI_TOKEN');
  if (!url || !chave || !token) throw new Error('Faltam propriedades do script: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e PEI_TOKEN.');
  const r = UrlFetchApp.fetch(url.replace(/\/$/, '') + '/functions/v1/pei-rotina', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-pei-token': token, apikey: chave },
    payload: JSON.stringify({ acao })
  });
  if (r.getResponseCode() !== 200) throw new Error(acao + ' falhou (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
  return r.getContentText();
}

// Um arquivo por dia; guarda os últimos 30 e manda os mais antigos para a lixeira
function salvarBackup(json) {
  const it = DriveApp.getFoldersByName(PASTA), pasta = it.hasNext() ? it.next() : DriveApp.createFolder(PASTA);
  const nome = 'pei-backup-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd') + '.json';
  const igual = pasta.getFilesByName(nome);
  while (igual.hasNext()) igual.next().setTrashed(true);
  pasta.createFile(nome, json, 'application/json');
  const arquivos = [], todos = pasta.getFiles();
  while (todos.hasNext()) arquivos.push(todos.next());
  arquivos.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(MANTER).forEach(f => f.setTrashed(true));
}
