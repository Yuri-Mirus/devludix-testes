# DevLudix - Hub de Testes com Supabase + GitHub Pages

Site de testes da DevLudix com banco de dados online no Supabase.
O GitHub Pages hospeda o site. O Supabase guarda jogos, feedbacks, bugs, login dos devs e banners.

## O que já está configurado nesta pasta

- Site completo do testador e dos devs em `index.html`
- Integração com Supabase em `supabase-app.js`
- Arquivo de conexão em `config.js`
- Banco de dados completo em `supabase/schema.sql`:
  - tabela `games` para os jogos
  - tabela `feedbacks` para feedbacks e bugs
  - tabela `dev_users` com os e-mails autorizados dos devs
  - tabela `site_settings` para links do site
  - permissões de segurança RLS
  - bucket `banners` no Storage para upload de banner
  - estatísticas públicas de nota média sem expor contato de testador
  - jogo de exemplo para confirmar que conectou

## Passo 1: criar o projeto no Supabase

1. Entre em https://supabase.com e crie uma conta ou faça login.
2. Clique em **New project**.
3. Nome sugerido: `devludix`.
4. Crie uma senha forte para o banco e guarde. Essa senha não vai no site.
5. Escolha a região mais perto do Brasil, se aparecer.
6. Clique em **Create new project** e aguarde terminar de criar.

## Passo 2: criar as tabelas

1. Dentro do projeto, abra **SQL Editor** no menu lateral.
2. Clique em **New query**.
3. Abra o arquivo `supabase/schema.sql` desta pasta.
4. No final do arquivo, troque `dev1@exemplo.com` e `dev2@exemplo.com` pelos e-mails reais dos 2 devs. Troque também os nomes `Dev 1` e `Dev 2`.
5. Copie o arquivo inteiro, cole no SQL Editor e clique em **Run**.
6. Se aparecer sucesso, confira em **Table Editor** se surgiram `games`, `feedbacks`, `dev_users` e `site_settings`.

## Passo 3: criar o login dos 2 devs

1. No Supabase, abra **Authentication > Users**.
2. Clique em **Add user > Create new user**.
3. Cadastre o e-mail e a senha do primeiro dev.
4. Repita para o segundo dev.
5. Os e-mails precisam ser exatamente os mesmos colocados na tabela `dev_users` no passo 2.

Se criar um usuário depois e ele não conseguir entrar no painel, rode no SQL Editor:

```sql
insert into public.dev_users (email, name)
values ('email-do-dev@exemplo.com', 'Nome do Dev')
on conflict (email) do update set name = excluded.name;
```

## Passo 4: conectar o site ao Supabase

1. No Supabase, abra **Project Settings > API**.
2. Copie a **Project URL**.
3. Copie a chave **anon public**.
4. Abra o arquivo `config.js` desta pasta.
5. Cole os dois valores:

```js
window.DEVLUDIX_CONFIG = {
  SUPABASE_URL: "https://seuprojeto.supabase.co",
  SUPABASE_ANON_KEY: "cole-a-chave-anon-public-aqui",
  REPO_URL: "",
  COMMUNITY_URL: ""
};
```

A chave `anon public` pode ficar no GitHub Pages. Ela só permite o que as permissões do banco deixam.
**Nunca** coloque a chave `service_role` no site, no GitHub ou em print.

Atalho: se abrir o site antes de preencher o `config.js`, a Área Dev mostra uma tela para colar a URL e a chave, testar neste navegador e baixar um `config.js` já pronto para substituir na pasta.

## Passo 5: publicar no GitHub Pages

1. Crie um repositório no GitHub, por exemplo `devludix-testes`.
2. Envie o conteúdo desta pasta para a raiz do repositório, mantendo a estrutura:

```text
index.html
config.js
supabase-app.js
.nojekyll
README.md
assets/
  banner-devludix.webp
  arte-principal-horizontal.jpg
  arte-principal-vertical.jpg
  icone-devludix.jpg
supabase/
  schema.sql
  atualizacao-devs.sql
```

3. No repositório, abra **Settings > Pages**.
4. Em **Build and deployment**, escolha **Deploy from a branch**.
5. Selecione a branch `main` e a pasta `/ (root)`, depois salve.
6. Aguarde alguns minutos. O link fica parecido com:
   `https://SEU-USUARIO.github.io/devludix-testes/`

## Passo 6: testar se ficou 100%

Faça nesta ordem:

1. Abra o site publicado. O jogo de exemplo **Neon Runner (exemplo)** precisa aparecer. Isso prova que o site leu do Supabase.
2. Envie um feedback de teste como testador.
3. Abra **Área Dev** e entre com o e-mail e a senha de um dev.
4. Confira se o feedback apareceu em **Feedbacks e bugs**.
5. Adicione um jogo novo com banner enviado do aparelho.
6. Abra o site em outro navegador ou no celular. O jogo novo precisa estar lá.
7. Entre com o segundo dev e confira se ele vê o mesmo jogo e o mesmo feedback.
8. Apague ou edite o jogo de exemplo e o feedback de teste.

## Como funciona a segurança

- Qualquer pessoa pode ver os jogos e enviar feedback, sem conta.
- Só e-mail logado e autorizado em `dev_users` pode adicionar, editar e apagar jogos.
- Só dev autorizado pode ler feedbacks, porque ali pode ter contato do testador.
- Só dev autorizado pode enviar banner para o Storage.
- A nota média pública vem de uma função do banco que devolve só números, sem expor os feedbacks.

## Problemas comuns

**O site mostra modo de demonstração**
O `config.js` ainda está com os textos de exemplo, ou a URL/chave foram coladas erradas.

**O jogo de exemplo não aparece**
Confira se o SQL rodou sem erro e se a Project URL e a chave anon são do mesmo projeto.

**Login diz e-mail ou senha inválidos**
O usuário ainda não foi criado em **Authentication > Users**, ou a senha está diferente.

**Entrou, mas diz e-mail sem permissão de dev**
O e-mail existe no login, mas falta adicionar na tabela `dev_users`. Use o SQL do passo 3.

**Feedback não envia**
Confira se o jogo foi cadastrado pelo painel depois da conexão com o Supabase. Jogo antigo salvo só no navegador não existe no banco.

**Banner não sobe**
Confira se o SQL criou o bucket `banners` em **Storage** e se você está logado com e-mail autorizado.

## Atualização: conta de cada dev, quem publicou e campo Outro

Se o Supabase já estava configurado, faça nesta ordem:

1. Abra **Supabase > SQL Editor > New query**.
2. Cole o arquivo `supabase/atualizacao-devs.sql` inteiro e clique em **Run**.
3. Suba os arquivos novos desta pasta no GitHub, principalmente `index.html` e `supabase-app.js`.
4. Teste com os dois devs.

O que mudou:

- **Cada dev só mexe na própria conta**: em Configurações só aparecem o nome, o e-mail e a senha do dev logado. O banco também bloqueia alterar o nome do outro dev. A senha pede a senha atual e só troca a da própria conta.
- **Todo projeto mostra quem publicou**: aparece no card, nos detalhes e na tabela da Área Dev. Quem publica é definido automaticamente pelo login e não pode ser trocado na edição. Se o outro dev editar, aparece separado como última edição.
- **Selecionou Outro, escreve o que é**: vale para onde jogou, performance, tipo de bug e estilo do jogo. O campo abre na hora e o envio não continua sem preencher.

Instalação nova não precisa rodar a atualização separada, porque o `schema.sql` já vem com essas regras.
