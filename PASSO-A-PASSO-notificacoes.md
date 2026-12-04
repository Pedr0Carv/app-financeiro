# Pei! · como ligar as notificações com o app fechado

Fluxo: o **app** monta a agenda de avisos e salva no Supabase → todo dia, entre 9h e 10h, o **Apps Script** chama a **Edge Function** → a função envia os avisos do dia para os celulares e computadores, salva um backup no Drive e mantém o projeto ativo.

## 1. Banco (Supabase → SQL Editor)
Rode `migracao-08-debito-notificacoes.sql` uma vez.

## 2. Site (GitHub)
Suba `index.html` e `sw.js` como sempre.

## 3. Edge Function (Supabase → Edge Functions)
1. **Deploy a new function → Via Editor**.
2. Nome: `pei-rotina` (exatamente assim).
3. Apague o exemplo, cole todo o `edge-function-pei-rotina.ts` e clique em **Deploy**.
4. Nos detalhes da função, desligue **Verify JWT** (Enforce JWT verification). Quem protege a função é o token do passo 5.

## 4. Apps Script (script.google.com)
1. **Novo projeto**, nome `Pei! rotina`. Apague o conteúdo e cole o `apps-script-pei.gs`.
2. **Configurações do projeto** (engrenagem):
   - Fuso horário: `(GMT-03:00) Horário de Brasília`.
   - **Propriedades do script**: adicione
     - `SUPABASE_URL` = a URL do projeto (ex.: `https://xxxx.supabase.co`)
     - `SUPABASE_PUBLISHABLE_KEY` = a chave publicável (a mesma que está no `index.html`)
3. No editor, escolha a função `configurar` e clique em **Executar**. Autorize o acesso (Drive e conexões externas).
   Ela cria a propriedade `PEI_TOKEN` e agenda a rotina diária.

## 5. Token (Supabase → Edge Functions → Secrets)
1. Copie o valor de `PEI_TOKEN` nas Propriedades do script.
2. No Supabase, crie o secret `PEI_TOKEN` com esse mesmo valor.
3. Não cole o token no chat nem no GitHub.

## 6. Conferir
1. No Apps Script, execute `testar`.
2. O registro deve mostrar algo como `{"hoje":"...","avisos":0,...}` e a lista de tabelas do backup.
3. Essa primeira execução também cria as chaves das notificações.

## 7. Ligar em cada aparelho
1. No app, abra **Perfil → Notificações → Neste aparelho**, ligue e permita.
2. Toque em **Enviar teste**; a notificação deve chegar em segundos.
3. **iPhone**: o app precisa estar na tela inicial (Safari → Compartilhar → Adicionar à Tela de Início) e você deve abrir por esse ícone. Funciona no iOS 16.4 ou mais novo.
4. Cada pessoa liga no próprio aparelho. Ao sair da conta, o aparelho para de receber os avisos dela.

## Bom saber
- Os avisos são refeitos sempre que alguém abre o app. Se você paga uma conta, o aviso dela some.
- Com mais de 3 avisos no mesmo dia, eles chegam juntos numa notificação só.
- O backup fica na pasta **Pei! backups** do seu Drive, com os últimos 30 dias. Ele tem os dados de **todas as pessoas cadastradas** no app, então não compartilhe essa pasta.
- Se a rotina falhar, o Google manda um email avisando. Para ver o erro, abra **Execuções** no Apps Script.
