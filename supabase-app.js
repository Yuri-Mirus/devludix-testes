/* ============================================================
   DEVLUDIX + SUPABASE
   Camada de integração: substitui o armazenamento local da
   versão anterior por banco de dados online no Supabase.
   Jogos: leitura pública, escrita só dos devs autorizados.
   Feedbacks: envio público, leitura só dos devs.
   Banners: upload para o Storage, bucket "banners".
   ============================================================ */

let sb = null;
let supabaseConfigured = false;
let authUser = null;
let currentDevProfile = null;
let gameStatsMap = {};
let publicStats = null;
let realtimeChannel = null;

function getSupabaseConfig() {
  const cfg = window.DEVLUDIX_CONFIG || {};
  let url = (cfg.SUPABASE_URL || "").trim();
  let key = (cfg.SUPABASE_ANON_KEY || "").trim();
  if (!isValidSupabaseConfig(url, key)) {
    try {
      const local = JSON.parse(localStorage.getItem("devludix_supabase_config") || "null");
      if (local && isValidSupabaseConfig(local.url, local.key)) {
        url = local.url.trim();
        key = local.key.trim();
      }
    } catch (e) {}
  }
  return { url, key, repoUrl: cfg.REPO_URL || "", communityUrl: cfg.COMMUNITY_URL || "" };
}
function isValidSupabaseConfig(url, key) {
  return /^https:\/\/.+\.supabase\.co\/?$/.test((url || "").trim()) &&
    (key || "").trim().length > 30 &&
    !(key || "").includes("COLE_AQUI");
}
function requireSupabase() {
  if (!supabaseConfigured || !sb) {
    toast("Supabase ainda não configurado. Cole a URL e a chave anon no config.js ou na Área Dev.");
    return false;
  }
  return true;
}
function requireDev() {
  if (!requireSupabase()) return false;
  if (!currentDevProfile) {
    toast("Entre na Área Dev com um e-mail autorizado para fazer isso.");
    showView("dev");
    return false;
  }
  return true;
}
function dbError(error, action) {
  console.error(action, error);
  toast("Erro ao " + action + ": " + (error && error.message ? error.message : "tente de novo"));
}

/* ---------- Conversão banco <-> site ---------- */
function gameFromDb(g) {
  return {
    id: g.id, name: g.name, genre: g.genre, status: g.status, version: g.version,
    platform: g.platform, owner: g.publisher_name || g.owner,
    publisherEmail: g.publisher_email || "", publisherName: g.publisher_name || g.owner || "DevLudix",
    updatedByEmail: g.updated_by_email || "", updatedByName: g.updated_by_name || "",
    short: g.short_description, long: g.long_description,
    banner: g.banner_url, playUrl: g.play_url, downloadUrl: g.download_url, trailerUrl: g.trailer_url,
    deadline: g.deadline || "", focus: g.focus, controls: g.controls, requirements: g.requirements,
    knownBugs: g.known_bugs, changelog: g.changelog, featured: g.featured, accepting: g.accepting,
    createdAt: new Date(g.created_at).getTime()
  };
}
function gameToDb(g) {
  return {
    name: g.name, genre: g.genre, status: g.status, version: g.version, platform: g.platform,
    owner: g.publisherName || g.owner,
    publisher_email: g.publisherEmail || "", publisher_name: g.publisherName || g.owner || "",
    updated_by_email: g.updatedByEmail || "", updated_by_name: g.updatedByName || "",
    short_description: g.short, long_description: g.long, banner_url: g.banner,
    play_url: g.playUrl, download_url: g.downloadUrl, trailer_url: g.trailerUrl,
    deadline: g.deadline || null, focus: g.focus, controls: g.controls, requirements: g.requirements,
    known_bugs: g.knownBugs, changelog: g.changelog, featured: g.featured, accepting: g.accepting
  };
}
function feedbackFromDb(f) {
  return {
    id: f.id, gameId: f.game_id, createdAt: new Date(f.created_at).getTime(),
    status: f.status, devNote: f.dev_note, tester: f.tester, contact: f.contact,
    version: f.version, device: f.device, browser: f.browser, time: f.time_played,
    recommend: f.recommend, ratings: f.ratings || {}, difficulty: f.difficulty,
    performanceText: f.performance_text, comment: f.comment, best: f.best, worst: f.worst,
    suggestions: f.suggestions, bug: f.bug
  };
}
function feedbackToDb(f) {
  return {
    game_id: f.gameId, tester: f.tester, contact: f.contact, version: f.version,
    device: f.device, browser: f.browser, time_played: f.time, recommend: f.recommend,
    ratings: f.ratings, difficulty: f.difficulty, performance_text: f.performanceText,
    comment: f.comment, best: f.best, worst: f.worst, suggestions: f.suggestions,
    bug: f.bug, status: "Novo", dev_note: ""
  };
}
function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");
}

/* ---------- Estatísticas públicas sem expor feedbacks ---------- */
function feedbacksOf(id) {
  const real = state.feedbacks.filter(f => f.gameId === id);
  if (real.length) return real;
  const count = gameStatsMap[id] ? Number(gameStatsMap[id].feedback_count) : 0;
  return Array.from({ length: count }, () => ({ ratings: {} }));
}
function avgRating(id) {
  if (gameStatsMap[id] && gameStatsMap[id].avg_rating) return Number(gameStatsMap[id].avg_rating);
  const fs = state.feedbacks.filter(f => f.gameId === id && f.ratings && f.ratings.geral);
  if (!fs.length) return 0;
  return fs.reduce((a, f) => a + Number(f.ratings.geral), 0) / fs.length;
}
function renderStats() {
  const total = currentDevProfile ? state.feedbacks.length :
    (publicStats ? Number(publicStats.total_feedbacks) : state.feedbacks.length);
  const avg = publicStats && publicStats.avg_rating ? Number(publicStats.avg_rating).toFixed(1) : "-";
  const openBugs = publicStats ? Number(publicStats.open_bugs) :
    state.feedbacks.filter(f => f.bug && f.status !== "Corrigido" && f.status !== "Ignorado").length;
  const html = `<div class="stat"><b>${state.games.length}</b><span>Jogos no catálogo</span></div>
  <div class="stat"><b>${total}</b><span>Feedbacks recebidos</span></div>
  <div class="stat"><b>${avg}</b><span>Nota média geral</span></div>
  <div class="stat"><b>${openBugs}</b><span>Bugs em aberto</span></div>`;
  const home = document.getElementById("homeStats");
  if (home) home.innerHTML = html;
  const dev = document.getElementById("devStats");
  if (dev) dev.innerHTML = html;
}
function saveState() { /* Agora quem salva é o Supabase. */ }

/* ---------- Carregar dados ---------- */
async function loadSupabaseData() {
  if (!sb) return;
  const [gamesRes, settingsRes, gameStatsRes, publicStatsRes] = await Promise.all([
    sb.from("games").select("*").order("featured", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("site_settings").select("*"),
    sb.rpc("get_game_stats"),
    sb.rpc("get_public_stats")
  ]);
  if (gamesRes.error) { dbError(gamesRes.error, "carregar os jogos"); }
  else state.games = gamesRes.data.map(gameFromDb);

  if (!settingsRes.error && settingsRes.data) {
    settingsRes.data.forEach(row => {
      if (row.key === "repo_url" && row.value) state.settings.repoUrl = row.value;
      if (row.key === "community_url" && row.value) state.settings.communityUrl = row.value;
    });
  }
  const cfg = getSupabaseConfig();
  if (!state.settings.repoUrl && cfg.repoUrl) state.settings.repoUrl = cfg.repoUrl;
  if (!state.settings.communityUrl && cfg.communityUrl) state.settings.communityUrl = cfg.communityUrl;

  gameStatsMap = {};
  if (!gameStatsRes.error && gameStatsRes.data) {
    gameStatsRes.data.forEach(row => { gameStatsMap[row.game_id] = row; });
  }
  if (!publicStatsRes.error && publicStatsRes.data && publicStatsRes.data.length) {
    publicStats = publicStatsRes.data[0];
  }

  if (currentDevProfile) {
    const [feedbacksRes, devsRes] = await Promise.all([
      sb.from("feedbacks").select("*").order("created_at", { ascending: false }),
      sb.from("dev_users").select("*").order("created_at", { ascending: true })
    ]);
    if (feedbacksRes.error) dbError(feedbacksRes.error, "carregar os feedbacks");
    else state.feedbacks = feedbacksRes.data.map(feedbackFromDb);
    if (!devsRes.error && devsRes.data.length) {
      state.settings.devs = devsRes.data.map(d => ({ id: d.email, name: d.name, user: d.email, pass: "" }));
    }
  } else {
    state.feedbacks = [];
  }

  renderGames();
  renderFooter();
  fillFeedbackGames();
  if (document.getElementById("view-dev").classList.contains("active")) renderDev();
  if (document.getElementById("view-mine").classList.contains("active")) renderMine();
}

async function refreshDevProfile() {
  currentDevProfile = null;
  currentDev = "";
  if (!sb || !authUser) return;
  const { data, error } = await sb.from("dev_users")
    .select("*").ilike("email", authUser.email).maybeSingle();
  if (!error && data) {
    currentDevProfile = data;
    currentDev = data.email;
  }
}

function showSetupBanner() {
  if (document.getElementById("supabaseSetupBanner")) return;
  const div = document.createElement("div");
  div.id = "supabaseSetupBanner";
  div.className = "wrap";
  div.style.paddingTop = "16px";
  div.innerHTML = `<div class="notice"><b>Modo de demonstração:</b> o Supabase ainda não foi conectado neste site.
  Rode o arquivo <b>supabase/schema.sql</b> no SQL Editor do Supabase e cole a Project URL e a chave anon no <b>config.js</b>.
  <button class="btn small" style="margin-left:10px" onclick="showView('dev')">Configurar agora</button></div>`;
  const main = document.querySelector("main");
  main.parentNode.insertBefore(div, main);
}

async function initSupabase() {
  const cfg = getSupabaseConfig();
  if (!isValidSupabaseConfig(cfg.url, cfg.key) || !window.supabase) {
    supabaseConfigured = false;
    showSetupBanner();
    renderGames();
    return;
  }
  supabaseConfigured = true;
  sb = window.supabase.createClient(cfg.url.replace(/\/$/, ""), cfg.key);

  const { data } = await sb.auth.getSession();
  authUser = data.session ? data.session.user : null;
  await refreshDevProfile();
  await loadSupabaseData();

  sb.auth.onAuthStateChange(async (event, session) => {
    const newEmail = session && session.user ? session.user.email : "";
    const oldEmail = authUser ? authUser.email : "";
    authUser = session ? session.user : null;
    if (newEmail !== oldEmail) {
      await refreshDevProfile();
      await loadSupabaseData();
    }
  });

  if (realtimeChannel) sb.removeChannel(realtimeChannel);
  let reloadTimer = null;
  const scheduleReload = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(loadSupabaseData, 600);
  };
  realtimeChannel = sb.channel("devludix-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "games" }, scheduleReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "feedbacks" }, scheduleReload)
    .on("postgres_changes", { event: "*", schema: "public", table: "site_settings" }, scheduleReload)
    .subscribe();
}

/* ---------- Configuração pela tela (teste local) ---------- */
function saveLocalSupabaseConfig(ev) {
  ev.preventDefault();
  const url = document.getElementById("setupUrl").value.trim();
  const key = document.getElementById("setupKey").value.trim();
  if (!isValidSupabaseConfig(url, key)) {
    toast("Confira a URL e a chave anon. A URL termina com .supabase.co e a chave é a anon public, não a service_role.");
    return;
  }
  localStorage.setItem("devludix_supabase_config", JSON.stringify({ url, key }));
  toast("Conexão salva neste navegador. Recarregando...");
  setTimeout(() => location.reload(), 700);
}
function downloadReadyConfig() {
  const url = document.getElementById("setupUrl").value.trim();
  const key = document.getElementById("setupKey").value.trim();
  if (!isValidSupabaseConfig(url, key)) {
    toast("Cole primeiro a Project URL e a chave anon válidas.");
    return;
  }
  const content = `window.DEVLUDIX_CONFIG = {\n  SUPABASE_URL: ${JSON.stringify(url)},\n  SUPABASE_ANON_KEY: ${JSON.stringify(key)},\n  REPO_URL: "",\n  COMMUNITY_URL: ""\n};\n`;
  download("config.js", content, "text/javascript");
  toast("config.js baixado. Substitua o config.js da pasta por este e suba no GitHub.");
}

/* ---------- Login dos devs pelo Supabase Auth ---------- */
function renderDev() {
  const loginBox = document.getElementById("devLogin");
  const panel = document.getElementById("devPanel");

  if (!supabaseConfigured) {
    panel.style.display = "none";
    loginBox.style.display = "block";
    loginBox.innerHTML = `<div class="card" style="max-width:640px;margin:0 auto">
      <h2>Conectar o Supabase</h2>
      <p class="sub">Antes de entrar, conecte o banco de dados. No Supabase, rode <b>supabase/schema.sql</b> no SQL Editor, crie os 2 devs em <b>Authentication &gt; Users</b> e autorize os e-mails deles no final do SQL.</p>
      <form onsubmit="saveLocalSupabaseConfig(event)" style="margin-top:18px">
        <label>Project URL</label>
        <input id="setupUrl" required placeholder="https://seuprojeto.supabase.co" style="margin-bottom:13px">
        <label>Chave anon public</label>
        <input id="setupKey" required placeholder="Cole a chave anon public, nunca a service_role" style="margin-bottom:16px">
        <div class="actions">
          <button class="btn" type="submit">Testar neste navegador</button>
          <button class="btn ghost" type="button" onclick="downloadReadyConfig()">Baixar config.js pronto</button>
        </div>
      </form>
      <div class="notice" style="margin-top:16px">Para valer para todo mundo no GitHub Pages, o <b>config.js</b> preenchido precisa estar dentro da pasta do site. O botão acima gera esse arquivo pronto para você substituir.</div>
    </div>`;
    return;
  }

  if (authUser && !currentDevProfile) {
    panel.style.display = "none";
    loginBox.style.display = "block";
    loginBox.innerHTML = `<div class="card" style="max-width:560px;margin:0 auto">
      <h2>E-mail sem permissão de dev</h2>
      <p class="sub">Você entrou como <b style="color:#fff">${esc(authUser.email)}</b>, mas esse e-mail não está na tabela <b>dev_users</b> do Supabase.</p>
      <p class="sub">Rode no SQL Editor, trocando pelo e-mail certo:</p>
      <pre style="background:#08082a;border:1px solid var(--line);border-radius:13px;padding:14px;overflow:auto">insert into public.dev_users (email, name)
values ('${esc(authUser.email)}', 'Dev')
on conflict (email) do update set name = excluded.name;</pre>
      <div class="actions"><button class="btn" onclick="location.reload()">Já autorizei, recarregar</button>
      <button class="btn ghost" onclick="logoutDev()">Sair</button></div>
    </div>`;
    return;
  }

  loginBox.style.display = currentDevProfile ? "none" : "block";
  panel.style.display = currentDevProfile ? "block" : "none";

  if (!currentDevProfile) {
    loginBox.innerHTML = `<div class="card" style="max-width:520px;margin:0 auto">
      <img src="assets/icone-devludix.jpg" alt="" style="width:84px;height:84px;object-fit:cover;border-radius:20px;display:block;margin:0 auto 14px">
      <h2 style="text-align:center">Área dos Devs</h2>
      <p class="sub" style="text-align:center;margin:8px auto 18px">Login real pelo Supabase. Só os e-mails autorizados dos 2 devs entram no painel.</p>
      <form onsubmit="loginDev(event)">
        <label>E-mail do dev</label>
        <input id="loginUser" type="email" required autocomplete="username" placeholder="seuemail@exemplo.com" style="margin-bottom:13px">
        <label>Senha</label>
        <input id="loginPass" type="password" required autocomplete="current-password" placeholder="Senha criada no Supabase" style="margin-bottom:16px">
        <button class="btn" style="width:100%">Entrar no painel</button>
      </form>
      <div class="notice" style="margin-top:16px">Os usuários são criados no Supabase em <b>Authentication &gt; Users &gt; Add user</b>. Testador não precisa de conta.</div>
    </div>`;
    return;
  }

  document.getElementById("devWelcome").textContent =
    "Logado como " + currentDevProfile.name + " (" + currentDevProfile.email + "). Jogos e feedbacks agora ficam no Supabase e sincronizam para todo mundo.";
  renderStats();
  renderDevTabs();
}
async function loginDev(ev) {
  ev.preventDefault();
  if (!requireSupabase()) return;
  const email = document.getElementById("loginUser").value.trim();
  const password = document.getElementById("loginPass").value;
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) { toast("Não deu para entrar: " + error.message); return; }
  authUser = data.user;
  await refreshDevProfile();
  await loadSupabaseData();
  if (currentDevProfile) toast("Bem-vindo, " + currentDevProfile.name + "!");
  renderDev();
}
async function logoutDev() {
  if (sb) await sb.auth.signOut();
  authUser = null;
  currentDevProfile = null;
  currentDev = "";
  state.feedbacks = [];
  await loadSupabaseData();
  renderDev();
  toast("Você saiu da área dev.");
}
async function updateMyDevName(ev) {
  ev.preventDefault();
  if (!requireDev()) return;
  const name = document.getElementById("myDevName").value.trim();
  if (!name) { toast("Escreva seu nome de dev."); return; }
  // O filtro pelo próprio e-mail + a política do banco impedem
  // alterar o nome do outro dev, mesmo mexendo no código da página.
  const { data, error } = await sb.from("dev_users")
    .update({ name })
    .ilike("email", currentDevProfile.email)
    .select("*")
    .maybeSingle();
  if (error) {
    dbError(error, "salvar seu nome");
    toast("Se o banco ainda não foi atualizado, rode supabase/atualizacao-devs.sql no SQL Editor.");
    return;
  }
  if (!data) { toast("Não foi possível salvar. Confira se a atualização do banco foi rodada."); return; }
  currentDevProfile = data;
  state.settings.devs = [{ id: data.email, name: data.name, user: data.email, pass: "" }];
  renderDev();
  toast("Seu nome foi atualizado. O nome do outro dev não foi mexido.");
}
async function changeDevPassword(ev) {
  ev.preventDefault();
  if (!requireDev()) return;
  const currentPassword = document.getElementById("currentDevPassword").value;
  const password = document.getElementById("newDevPassword").value;
  const confirmPassword = document.getElementById("confirmDevPassword").value;
  if (password.length < 8) { toast("Use uma senha com pelo menos 8 caracteres."); return; }
  if (password !== confirmPassword) { toast("A nova senha e a confirmação não são iguais."); return; }
  // Confirma a senha atual da própria conta antes de trocar.
  const { error: loginError } = await sb.auth.signInWithPassword({
    email: currentDevProfile.email,
    password: currentPassword
  });
  if (loginError) { toast("Senha atual incorreta. Nada foi alterado."); return; }
  const { error } = await sb.auth.updateUser({ password });
  if (error) { dbError(error, "trocar a senha"); return; }
  ev.target.reset();
  toast("Sua senha foi trocada. A senha do outro dev continua a mesma.");
}

/* ---------- Resumo e configurações ---------- */
function renderDevResumo() {
  const box = document.getElementById("tab-resumo");
  const byStatus = s => state.feedbacks.filter(f => f.status === s).length;
  box.innerHTML = `<div class="grid" style="grid-template-columns:1fr 1fr">
  <div class="card"><h3 style="margin-top:0">Nota média por jogo</h3>
  ${state.games.length ? state.games.map(g => {
    const a = avgRating(g.id);
    return `<div class="bar-row"><span>${esc(g.name)}</span><div class="bar"><i style="width:${a / 5 * 100}%"></i></div><b>${a ? a.toFixed(1) : "-"}</b></div>`;
  }).join("") : "<p class='sub'>Nenhum jogo cadastrado.</p>"}
  </div>
  <div class="card"><h3 style="margin-top:0">Fila de feedback</h3>
  ${["Novo", "Lido", "Em correção", "Corrigido", "Ignorado"].map(s =>
    `<div class="bar-row"><span>${s}</span><div class="bar"><i style="width:${state.feedbacks.length ? byStatus(s) / state.feedbacks.length * 100 : 0}%"></i></div><b>${byStatus(s)}</b></div>`).join("")}
  <p class="sub">Bugs críticos em aberto: <b style="color:#fff">${state.feedbacks.filter(f => f.bug && f.bug.severity.startsWith("Crítica") && f.status !== "Corrigido").length}</b></p>
  </div></div>
  <div class="notice success" style="margin-top:16px"><b>Banco online ativo:</b> jogos, feedbacks, bugs e banners ficam no Supabase. Jogo que um dev adiciona aparece para o outro dev e para os testadores, sem precisar atualizar o GitHub Pages.</div>`;
}
function renderDevConfig() {
  const s = state.settings;
  const me = currentDevProfile || { name: "", email: "" };
  document.getElementById("tab-config").innerHTML = `
  <form class="card" onsubmit="updateMyDevName(event)"><h3 style="margin-top:0">Minha conta dev</h3>
    <p class="sub">Aqui só aparece a <b style="color:#fff">sua</b> conta. Você não consegue ver nem alterar nome, e-mail ou senha do outro dev, e ele também não consegue mexer nos seus.</p>
    <div class="form-grid" style="margin-top:16px">
      <div><label>Meu nome de dev</label><input id="myDevName" required value="${esc(me.name)}" placeholder="Nome que aparece nos seus projetos"></div>
      <div><label>Meu e-mail</label><input value="${esc(me.email)}" readonly style="opacity:.75" title="O e-mail de login não pode ser trocado por aqui"></div>
    </div>
    <button class="btn" style="margin-top:16px">Salvar meu nome</button>
    <p class="sub" style="font-size:13px">Trocar seu nome atualiza sua conta. Projetos já publicados mantêm o nome registrado na publicação.</p>
  </form>

  <form class="card" style="margin-top:16px" onsubmit="changeDevPassword(event)"><h3 style="margin-top:0">Trocar minha senha</h3>
    <div class="form-grid">
      <div><label>Senha atual</label><input id="currentDevPassword" type="password" required autocomplete="current-password"></div>
      <div><label>Nova senha</label><input id="newDevPassword" type="password" required autocomplete="new-password" placeholder="Mínimo 8 caracteres"></div>
      <div><label>Confirmar nova senha</label><input id="confirmDevPassword" type="password" required autocomplete="new-password"></div>
    </div>
    <button class="btn ghost" style="margin-top:16px">Trocar minha senha</button>
  </form>

  <div class="card" style="margin-top:16px"><h3 style="margin-top:0">Conexão com o Supabase</h3>
    <p class="sub">Status: <b style="color:#fff">${supabaseConfigured ? "conectado" : "não conectado"}</b><br>
    Conta logada: <b style="color:#fff">${esc(me.name)} (${esc(me.email)})</b></p>
  </div>

  <form class="card" style="margin-top:16px" onsubmit="saveSettings(event)"><h3 style="margin-top:0">Links do site</h3>
    <p class="sub">Estes links são do site inteiro, compartilhados pelos dois devs. Não são configurações pessoais.</p>
    <div class="form-grid" style="margin-top:14px">
      <div><label>Link do repositório no GitHub</label><input id="cfgRepo" type="url" placeholder="https://github.com/usuario/repositorio" value="${esc(s.repoUrl)}"></div>
      <div><label>Link da comunidade/grupo</label><input id="cfgCommunity" type="url" placeholder="https://..." value="${esc(s.communityUrl)}"></div>
    </div>
    <button class="btn" style="margin-top:16px">Salvar links do site</button>
  </form>

  <div class="card" style="margin-top:16px"><h3 style="margin-top:0">Backup</h3>
    <p class="sub">O banco já fica online no Supabase. O backup serve como cópia de segurança e para importar jogos e feedbacks de uma versão antiga.</p>
    <div class="actions">
      <button class="btn small" onclick="exportBackup()">Exportar backup completo</button>
      <label class="btn ghost small" style="margin:0">Importar backup para o Supabase<input type="file" accept="application/json" style="display:none" onchange="importBackup(event)"></label>
      <button class="btn ghost small" onclick="exportGamesCode()">Exportar só os jogos</button>
    </div>
    <hr style="border-color:var(--line);margin:20px 0">
    <div class="actions"><button class="btn danger small" onclick="clearFeedbacks()">Apagar todos os feedbacks do banco</button></div>
  </div>`;
}
async function saveSettings(ev) {
  ev.preventDefault();
  if (!requireDev()) return;
  const rows = [
    { key: "repo_url", value: document.getElementById("cfgRepo").value.trim() },
    { key: "community_url", value: document.getElementById("cfgCommunity").value.trim() }
  ];
  const { error } = await sb.from("site_settings").upsert(rows);
  if (error) { dbError(error, "salvar as configurações"); return; }
  state.settings.repoUrl = rows[0].value;
  state.settings.communityUrl = rows[1].value;
  renderFooter();
  toast("Links salvos no Supabase.");
}
function exportBackup() {
  download("devludix-backup-supabase.json", JSON.stringify({
    games: state.games, feedbacks: state.feedbacks,
    settings: { repoUrl: state.settings.repoUrl, communityUrl: state.settings.communityUrl }
  }, null, 2), "application/json");
}
async function importBackup(ev) {
  if (!requireDev()) return;
  const file = ev.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.games)) throw new Error("formato");
    if (!confirm("Importar " + data.games.length + " jogo(s) e " + ((data.feedbacks || []).length) + " feedback(s) para o Supabase?")) return;
    const idMap = {};
    for (const g of data.games) {
      const { data: inserted, error } = await sb.from("games").insert(gameToDb(g)).select("id").single();
      if (error) throw error;
      idMap[g.id] = inserted.id;
    }
    for (const f of (data.feedbacks || [])) {
      const copy = { ...f, gameId: idMap[f.gameId] || (isUuid(f.gameId) ? f.gameId : null) };
      if (!copy.gameId) continue;
      const row = feedbackToDb(copy);
      row.status = f.status || "Novo";
      row.dev_note = f.devNote || "";
      const { error } = await sb.from("feedbacks").insert(row);
      if (error) throw error;
    }
    await loadSupabaseData();
    toast("Backup importado para o Supabase.");
  } catch (e) {
    dbError(e, "importar o backup");
  }
}
async function clearFeedbacks() {
  if (!requireDev()) return;
  if (!confirm("Apagar TODOS os feedbacks do banco de dados? Isso vale para todo mundo e não tem volta.")) return;
  const { error } = await sb.from("feedbacks").delete()
    .neq("id", "00000000-0000-0000-0000-000000000000");
  if (error) { dbError(error, "apagar os feedbacks"); return; }
  await loadSupabaseData();
  toast("Feedbacks apagados do banco.");
}
function resetSite() {
  toast("Na versão com Supabase não existe restaurar de fábrica pelo site. Gerencie os dados no painel ou direto no Supabase.");
}

/* ---------- Feedback do testador ---------- */
function getMyFeedbacks() {
  try { return JSON.parse(localStorage.getItem("devludix_my_feedbacks") || "[]"); }
  catch (e) { return []; }
}
function setMyFeedbacks(list) {
  localStorage.setItem("devludix_my_feedbacks", JSON.stringify(list));
}
async function submitFeedback(ev) {
  ev.preventDefault();
  if (!requireSupabase()) return;
  const gameId = document.getElementById("fbGame").value;
  if (!isUuid(gameId)) { toast("Selecione um jogo válido do catálogo."); return; }
  if (!ratingValues.geral) { toast("Dê pelo menos a nota geral em estrelas."); return; }
  const hasBug = document.getElementById("fbHasBug").checked;
  const deviceValue = specifiedOtherValue("fbDevice", "fbDeviceOther", "onde você jogou");
  if (!deviceValue) return;
  const performanceValue = specifiedOtherValue("fbPerformanceText", "fbPerformanceOther", "performance");
  if (!performanceValue) return;
  const bugTypeValue = hasBug ? specifiedOtherValue("bugType", "bugTypeOther", "tipo de bug") : "";
  if (hasBug && !bugTypeValue) return;
  const f = {
    id: uid(), gameId, createdAt: Date.now(), status: "Novo", devNote: "",
    tester: document.getElementById("fbTester").value.trim(),
    contact: document.getElementById("fbContact").value.trim(),
    version: document.getElementById("fbVersion").value.trim(),
    device: deviceValue,
    browser: document.getElementById("fbBrowser").value.trim(),
    time: document.getElementById("fbTime").value,
    recommend: document.getElementById("fbRecommend").value,
    ratings: { ...ratingValues },
    difficulty: document.getElementById("fbDifficulty").value,
    performanceText: performanceValue,
    comment: document.getElementById("fbComment").value.trim(),
    best: document.getElementById("fbBest").value.trim(),
    worst: document.getElementById("fbWorst").value.trim(),
    suggestions: document.getElementById("fbSuggestions").value.trim(),
    bug: hasBug ? {
      title: document.getElementById("bugTitle").value.trim(),
      severity: document.getElementById("bugSeverity").value,
      type: bugTypeValue,
      frequency: document.getElementById("bugFrequency").value,
      steps: document.getElementById("bugSteps").value.trim(),
      expected: document.getElementById("bugExpected").value.trim(),
      actual: document.getElementById("bugActual").value.trim(),
      media: document.getElementById("bugMedia").value.trim()
    } : null
  };
  const btn = ev.target.querySelector('button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = "Enviando..."; }
  const { error } = await sb.from("feedbacks").insert(feedbackToDb(f));
  if (btn) { btn.disabled = false; btn.textContent = "Enviar feedback"; }
  if (error) { dbError(error, "enviar o feedback"); return; }

  const mine = getMyFeedbacks();
  mine.unshift(f);
  setMyFeedbacks(mine);
  localStorage.setItem("devludix_tester", f.tester);

  document.getElementById("feedbackSuccess").innerHTML = `<div class="notice success" style="margin-bottom:16px">
    <b>Feedback enviado, valeu ${esc(f.tester)}!</b><br>
    Ele já caiu no banco de dados da DevLudix e os devs conseguem ver no painel deles, de qualquer aparelho.
    <br><br><button class="btn ghost small" onclick="copyFeedback('${f.id}')">Copiar feedback</button>
    <button class="btn ghost small" onclick="showView('mine')">Ver meus feedbacks</button></div>`;
  ev.target.reset();
  ["fbDeviceOtherWrap", "fbPerformanceOtherWrap", "bugTypeOtherWrap"].forEach(id => {
    const wrap = document.getElementById(id);
    if (wrap) wrap.style.display = "none";
  });
  ratingValues = {};
  renderRatings();
  toggleBugFields();
  fillFeedbackGames();
  await loadSupabaseData();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function copyFeedback(id) {
  const f = state.feedbacks.find(x => x.id === id) || getMyFeedbacks().find(x => x.id === id);
  if (!f) return;
  navigator.clipboard?.writeText(feedbackToText(f))
    .then(() => toast("Feedback copiado."))
    .catch(() => toast("Não deu para copiar automaticamente."));
}
function renderMine() {
  const box = document.getElementById("myFeedbacks");
  const mine = getMyFeedbacks();
  if (!mine.length) {
    box.innerHTML = `<div class="card empty"><b>Nenhum feedback ainda</b>Quando você avaliar um jogo, uma cópia aparece aqui neste navegador.</div>`;
    return;
  }
  box.innerHTML = mine.map(f => {
    const g = gameById(f.gameId);
    return `<div class="card" style="margin-bottom:13px">
    <div class="badges"><span class="badge">${esc(g ? g.name : "Jogo")}</span><span class="badge pink">Enviado aos devs</span>
    ${f.bug ? `<span class="badge yellow">Bug: ${esc(f.bug.severity)}</span>` : ""}</div>
    <h3 style="margin:11px 0 5px">${esc(f.tester)} <span style="color:var(--yellow)">${starsText(f.ratings.geral)}</span></h3>
    <p class="sub" style="margin:0">${esc(f.comment)}</p>
    <p class="meta" style="margin-top:10px"><span>${fmtDate(f.createdAt)}</span><span>${esc(f.device)} • ${esc(f.time)}</span></p>
    <div class="actions" style="margin-top:12px"><button class="btn ghost small" onclick="copyFeedback('${f.id}')">Copiar</button>
    <button class="btn danger small" onclick="deleteMyFeedback('${f.id}')">Apagar cópia local</button></div></div>`;
  }).join("");
}
function deleteMyFeedback(id) {
  if (!confirm("Apagar só a cópia deste navegador? O feedback já enviado continua com os devs.")) return;
  setMyFeedbacks(getMyFeedbacks().filter(f => f.id !== id));
  renderMine();
  toast("Cópia local apagada.");
}
function exportMyFeedbacks() {
  const list = currentDevProfile ? state.feedbacks : getMyFeedbacks();
  download("devludix-feedbacks.json", JSON.stringify(list, null, 2), "application/json");
}

/* ---------- Gestão de feedbacks pelos devs ---------- */
async function deleteFeedback(id) {
  if (!requireDev()) return;
  if (!confirm("Apagar este feedback do banco de dados para todo mundo?")) return;
  const { error } = await sb.from("feedbacks").delete().eq("id", id);
  if (error) { dbError(error, "apagar o feedback"); return; }
  await loadSupabaseData();
  toast("Feedback apagado do banco.");
}
async function setFeedbackStatus(id, status) {
  if (!requireDev()) return;
  const { error } = await sb.from("feedbacks").update({ status }).eq("id", id);
  if (error) { dbError(error, "atualizar o status"); return; }
  const f = state.feedbacks.find(x => x.id === id);
  if (f) f.status = status;
  renderStats();
  renderDevResumo();
  toast("Status atualizado para " + status + ".");
}
async function saveDevNote(id) {
  if (!requireDev()) return;
  const note = document.getElementById("note-" + id).value.trim();
  const { error } = await sb.from("feedbacks").update({ dev_note: note }).eq("id", id);
  if (error) { dbError(error, "salvar a anotação"); return; }
  const f = state.feedbacks.find(x => x.id === id);
  if (f) f.devNote = note;
  toast("Anotação salva no banco.");
}

/* ---------- Jogos pelos devs ---------- */
async function uploadBannerBlob(blob) {
  const path = "games/" + Date.now() + "-" + Math.random().toString(36).slice(2, 9) + ".jpg";
  const { error } = await sb.storage.from("banners").upload(path, blob, {
    contentType: "image/jpeg", cacheControl: "31536000", upsert: false
  });
  if (error) throw error;
  return sb.storage.from("banners").getPublicUrl(path).data.publicUrl;
}
function handleBannerFile(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  if (!requireDev()) return;
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const max = 1280;
    const scale = Math.min(1, max / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(async blob => {
      URL.revokeObjectURL(url);
      if (!blob) { toast("Não deu para processar essa imagem."); return; }
      toast("Enviando banner para o Supabase...");
      try {
        const publicUrl = await uploadBannerBlob(blob);
        document.getElementById("gBannerUrl").value = publicUrl;
        setBannerPreview(publicUrl);
        toast("Banner enviado. Agora salve o jogo.");
      } catch (e) {
        dbError(e, "enviar o banner");
      }
    }, "image/jpeg", 0.85);
  };
  img.src = url;
}
async function saveGame(ev) {
  ev.preventDefault();
  if (!requireDev()) return;
  const id = document.getElementById("gId").value;
  const val = f => document.getElementById(f).value.trim();
  const genreValue = specifiedGenreValue();
  if (!genreValue) return;
  const existingGame = isUuid(id) ? gameById(id) : null;
  let banner = bannerData || "assets/arte-principal-horizontal.jpg";
  if (banner.startsWith("data:")) {
    try {
      const blob = await (await fetch(banner)).blob();
      banner = await uploadBannerBlob(blob);
    } catch (e) {
      dbError(e, "enviar o banner");
      return;
    }
  }
  const game = {
    name: val("gName"), genre: genreValue, status: val("gStatus"), version: val("gVersion"),
    platform: val("gPlatform"),
    // Novo projeto: publica quem está logado. Edição: mantém quem publicou.
    owner: existingGame ? (existingGame.publisherName || existingGame.owner) : currentDevProfile.name,
    publisherEmail: existingGame ? (existingGame.publisherEmail || "") : currentDevProfile.email,
    publisherName: existingGame ? (existingGame.publisherName || existingGame.owner || "DevLudix") : currentDevProfile.name,
    updatedByEmail: currentDevProfile.email,
    updatedByName: currentDevProfile.name,
    short: val("gShort"), long: val("gLong"),
    banner, playUrl: val("gPlayUrl"), downloadUrl: val("gDownloadUrl"), trailerUrl: val("gTrailerUrl"),
    deadline: val("gDeadline"), focus: val("gFocus"), controls: val("gControls"),
    requirements: val("gRequirements"), knownBugs: val("gKnownBugs"), changelog: val("gChangelog"),
    featured: document.getElementById("gFeatured").checked,
    accepting: document.getElementById("gAccepting").checked
  };
  let result;
  if (isUuid(id)) result = await sb.from("games").update(gameToDb(game)).eq("id", id);
  else result = await sb.from("games").insert(gameToDb(game));
  if (result.error) { dbError(result.error, "salvar o jogo"); return; }
  closeModal("gameFormModal");
  await loadSupabaseData();
  toast(isUuid(id) ? "Jogo atualizado no Supabase." : "Jogo publicado para todo mundo.");
}
async function duplicateGame(id) {
  if (!requireDev()) return;
  const g = gameById(id);
  if (!g) return;
  const copy = {
    ...g, name: g.name + " (cópia)",
    owner: currentDevProfile.name,
    publisherEmail: currentDevProfile.email,
    publisherName: currentDevProfile.name,
    updatedByEmail: currentDevProfile.email,
    updatedByName: currentDevProfile.name
  };
  const { error } = await sb.from("games").insert(gameToDb(copy));
  if (error) { dbError(error, "duplicar o jogo"); return; }
  await loadSupabaseData();
  toast("Jogo duplicado no banco.");
}
async function deleteGame(id) {
  if (!requireDev()) return;
  const g = gameById(id);
  if (!g) return;
  if (!confirm("Apagar o jogo " + g.name + " do banco para todo mundo? Os feedbacks dele continuam salvos, sem jogo vinculado.")) return;
  const { error } = await sb.from("games").delete().eq("id", id);
  if (error) { dbError(error, "apagar o jogo"); return; }
  await loadSupabaseData();
  toast("Jogo apagado do banco.");
}

/* ---------- Início ---------- */
initSupabase();
