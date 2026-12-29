// HawkSMP store: Tebex Headless API, public token only (the private key must never be in this repo).
const TOKEN = "140ws-0d15dc1eb93ee8ab2fea4854e02ca8d9c51b089c";
const API = "https://headless.tebex.io/api";
const SERVER = "hawksmp.net";

const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
// The server can only hand out cosmetics after its 3am restart on 30 December. Delete this and its use once that has passed.
const COSMETICS_FROM = Date.UTC(2026, 11, 30, 1, 30);
let categories = [];
let basket = null;
let money = (n) => String(n);

async function call(path, method = "GET", body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.detail || json.title || json.message || `Tebex error ${res.status}`), { status: res.status });
  return json.data ?? json;
}

function notice(text, error = false) {
  const n = $("notice");
  n.textContent = text;
  n.className = "notice" + (error ? " error" : "");
  n.hidden = false;
  clearTimeout(notice.t);
  if (!error) notice.t = setTimeout(() => (n.hidden = true), 6000);
}

/* ---------- catalogue ---------- */

async function loadStore() {
  try {
    categories = (await call(`/accounts/${TOKEN}/categories?includePackages=1`)).filter((c) => c.packages.length && (Date.now() > COSMETICS_FROM || !["Kill Effects", "Cosmetics"].includes(c.name)));
  } catch (e) {
    $("sections").innerHTML = "";
    return notice("The store couldn't load. Try again in a minute. (" + e.message + ")", true);
  }
  const cur = categories[0]?.packages[0]?.currency || "EUR";
  const fmt = new Intl.NumberFormat(undefined, { style: "currency", currency: cur });
  money = (n) => fmt.format(n);
  render();
  findUpgrades(); // not awaited: the page shouldn't wait for it
}

function render() {
  $("sections").replaceChildren(...(categories.length ? categories.map(section) : [Object.assign(document.createElement("p"), { className: "muted center", textContent: "Nothing for sale right now." })]));
}

/** One category = a heading with its tagline and a grid of cards, all on one page. */
function section(c) {
  const el = document.createElement("section");
  el.id = c.slug;
  el.className = "sec " + c.slug;
  el.innerHTML = `<div class="sec-head"><h2></h2><p></p></div><div class="grid"></div>`;
  el.querySelector("h2").textContent = c.name;
  el.querySelector("p").textContent = plain(c.description); // text only: the Tebex panel writes HTML
  el.querySelector(".grid").replaceChildren(...groupByName(c.packages.filter((p) => !UPGRADE.test(p.name))).map(card));
  return el;
}

function plain(html) {
  const d = document.createElement("div");
  d.innerHTML = html || "";
  return d.textContent.replace(/\s+/g, " ").trim();
}

// "VIP to VIP+ upgrade" packages: no card of their own, they are extra buttons on the card of the rank they give.
const UPGRADE = /^(.+) to (.+) upgrade$/i;
const upgradesTo = (rank) => categories.flatMap((c) => c.packages).filter((p) => p.name.match(UPGRADE)?.[2].toLowerCase() === rank.trim().toLowerCase());

// Upgrades are only shown to a logged-in player who can buy them. The public API can't say which rank someone has,
// but Tebex refuses an upgrade without its rank, so try each one in a throwaway basket.
let eligible = new Set();
async function findUpgrades() {
  const name = user();
  const found = new Set();
  const ups = categories.flatMap((c) => c.packages).filter((p) => UPGRADE.test(p.name));
  if (name && ups.length) {
    try {
      const here = location.origin + location.pathname;
      const probe = await call(`/accounts/${TOKEN}/baskets`, "POST", { username: name, complete_url: here, cancel_url: here });
      for (const u of ups) {
        try {
          await call(`/baskets/${probe.ident}/packages`, "POST", { package_id: u.id, quantity: 1 });
          found.add(u.id);
          await call(`/baskets/${probe.ident}/packages/remove`, "POST", { package_id: u.id });
        } catch {} // no rank to upgrade from
      }
    } catch {} // unknown name or Tebex down: show no upgrades
  }
  if (name !== user()) return; // someone else logged in meanwhile
  eligible = found;
  render();
}

// Ranks are monthly only: a one-time package with the same name as a subscription (a lifetime rank) is not shown.
function groupByName(packages) {
  const groups = new Map();
  for (const p of packages) groups.set(p.name, [...(groups.get(p.name) || []), p]);
  return [...groups.values()].map((g) => (g.some((p) => p.type === "subscription") ? g.filter((p) => p.type === "subscription") : g));
}

// [package, purchase type] pairs, monthly first. A "both" package is one price, buyable either way.
function options(pkgs) {
  const rank = ([, t]) => (t === "subscription" ? 0 : 1);
  return pkgs.flatMap((p) => (p.type === "both" ? [[p, "subscription"], [p, "single"]] : [[p, p.type]]))
    .sort((a, b) => rank(a) - rank(b));
}

// The panel descriptions are one sentence of comma-separated perks; show them as rows.
// shortcut: splits on commas and full stops, so a perk that contains a comma becomes two rows; write perks one per line in Tebex to fix.
function perks(html) {
  const d = document.createElement("div");
  d.innerHTML = (html || "").replace(/<\/(p|li|div)>|<br\s*\/?>/gi, "\n");
  return d.textContent.replace(/ /g, " ").split(/[\n,]+|\.\s+/)
    .map((s) => s.replace(/^(and|includes)\s+/i, "").replace(/\.$/, "").trim())
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1));
}

// Rank colours by package name: VIP green, VIP+ darker green, Hawk yellow. Other ranks fall back to the gold in the CSS.
const RANK_COLORS = { vip: "#4cd964", "vip+": "#1f9d4a", hawk: "#f2c516" };
// /string cooldown per rank (HawkString rank-cooldown-seconds); the default for everyone else is 30s.
const STRING_COOLDOWN = { vip: "25s", "vip+": "20s", hawk: "15s" };
// Tebex's customer portal: buyers log in with their checkout email and cancel monthly ranks there.
const MANAGE_SUBS = "https://checkout.tebex.io/payment-history/login";

// "4 homes" becomes "Homes ... 4" like the DonutSMP cards; other perks stay a plain label.
function perkRow(t) {
  const li = document.createElement("li");
  const m = t.match(/^(\d[\d,.]*)\s+(.+)$/);
  if (!m) return Object.assign(li, { textContent: t });
  li.append(Object.assign(document.createElement("span"), { textContent: m[2][0].toUpperCase() + m[2].slice(1) }), Object.assign(document.createElement("b"), { textContent: m[1] }));
  return li;
}

// Bigger shard packs: what the money would buy without the bonus, and the bonus.
const SHARD_BONUS = { "2750-shards": ["2,500", "+10%"], "6000-shards": ["5,000", "+20%"], "13000-shards": ["10,000", "+30%"], "35000-shards": ["25,000", "+40%"], "75000-shards": ["50,000", "+50%"] };

function card(pkgs) {
  const p = pkgs[0];
  const opts = options(pkgs);
  const isRank = opts.some(([, t]) => t === "subscription");
  const el = document.createElement("article");
  const slug = p.name.toLowerCase().replace(/,/g, "").replace(/[^a-z0-9]+/g, "-");
  const shards = p.name.match(/^([\d,]+) Shards$/i);
  el.className = "card" + (isRank ? " rank" : shards ? " item shards" : " item");
  const accent = isRank && RANK_COLORS[p.name.trim().toLowerCase()];
  if (accent) el.style.setProperty("--accent", accent);
  el.innerHTML = `<div class="img"></div><h3></h3><ul class="perks"></ul><div class="buy"></div>`;
  el.querySelector("h3").textContent = shards ? shards[1] : p.name;
  if (shards) {
    el.setAttribute("aria-label", p.name);
    const base = SHARD_BONUS[slug];
    const note = Object.assign(document.createElement("p"), { className: "bonus" });
    if (base) note.append(Object.assign(document.createElement("s"), { textContent: base[0] }), " " + base[1]);
    el.querySelector("h3").after(note);
    el.querySelector(".img").before(el.querySelector("h3"), note); // amount on top, like a coin shop
  }
  if (!isRank) {
    const img = new Image();
    img.src = `img/${slug}.png`; // made by us; a package without one shows the picture set in Tebex
    img.onerror = () => { img.onerror = null; p.image ? (img.src = p.image) : img.parentElement?.remove(); };
    img.alt = p.name;
    img.loading = "lazy";
    el.querySelector(".img").append(img);
  } else el.querySelector(".img").remove();
  if (isRank) el.querySelector(".perks").replaceChildren(...perks(p.description).map(perkRow));
  else if (!shards && plain(p.description)) el.querySelector(".perks").append(Object.assign(document.createElement("li"), { textContent: plain(p.description) }));
  const cd = isRank && STRING_COOLDOWN[p.name.trim().toLowerCase()];
  if (cd) {
    const li = document.createElement("li");
    li.append(Object.assign(document.createElement("span"), { textContent: "/string cooldown" }), Object.assign(document.createElement("b"), { textContent: cd }));
    el.querySelector(".perks").append(li);
  }

  for (const [pkg, type] of opts) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "price" + (type === "subscription" ? " main" : "");
    b.setAttribute("aria-label", `${type === "subscription" ? "Subscribe to" : "Buy"} ${pkg.name} for ${money(pkg.total_price)}`);
    if (pkg.discount > 0) b.append(Object.assign(document.createElement("s"), { textContent: money(pkg.total_price + pkg.discount) }));
    b.append(money(pkg.total_price), Object.assign(document.createElement("small"), { textContent: pkg.currency }));
    if (isRank) b.append(Object.assign(document.createElement("em"), { textContent: type === "subscription" ? "/month" : "one time" }));
    b.onclick = () => buy(pkg, type);
    el.querySelector(".buy").append(b);
  }
  const ups = isRank ? upgradesTo(p.name).filter((u) => eligible.has(u.id)) : [];
  if (ups.length) el.querySelector(".buy").append(Object.assign(document.createElement("p"), { className: "up-note", textContent: "Upgrade your monthly rank and pay the difference. It lasts until your current month ends." }));
  for (const u of ups) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "price up", onclick: () => buy(u, "single") });
    b.append(money(u.total_price), Object.assign(document.createElement("em"), { textContent: "upgrade from " + u.name.match(UPGRADE)[1] }));
    el.querySelector(".buy").append(b);
  }
  if (isRank) el.append(Object.assign(document.createElement("a"), { className: "manage", href: MANAGE_SUBS, target: "_blank", rel: "noopener", textContent: "Monthly? Cancel anytime: manage subscription" }));
  return el;
}

function button(text, kind, onclick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn " + kind;
  b.textContent = text;
  b.onclick = onclick;
  return b;
}

/* ---------- views ---------- */

function show(name) {
  document.querySelectorAll("[data-view]").forEach((el) => (el.hidden = el.dataset.view !== name));
  $("notice").hidden = true;
  window.scrollTo({ top: 0 });
  if (name === "login") { $("login-err").hidden = true; $("login-name").focus(); }
  if (name === "checkout") renderCheckout();
}
document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => show(b.dataset.go)));

/* ---------- who is buying: Minecraft name, then Discord ---------- */

// Public id of the Discord application (Developer Portal, OAuth2). Empty = the Discord step is skipped.
const DISCORD_CLIENT_ID = "1560353485042483320";

const user = () => store.get("hawk.user");
const discord = () => { try { return JSON.parse(store.get("hawk.discord")); } catch { return null; } };

let mode = "java";
document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => {
  mode = t.dataset.mode;
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
  $("login-name").maxLength = mode === "java" ? 16 : 15;
  $("login-name").placeholder = mode === "java" ? "Enter your username" : "Enter your Xbox gamertag";
  $("login-name").focus();
}));

// shortcut: only the name's shape is checked here; Tebex rejects a name that doesn't exist when the basket is made.
$("login-form").onsubmit = (e) => {
  e.preventDefault();
  const raw = $("login-name").value.trim().replace(/^\./, "");
  const ok = mode === "java" ? /^[A-Za-z0-9_]{3,16}$/.test(raw) : /^[A-Za-z0-9_ ]{1,15}$/.test(raw);
  if (!ok) {
    $("login-err").textContent = mode === "java" ? "Java names are 3 to 16 letters, numbers or underscores." : "Gamertags are up to 15 letters, numbers or spaces.";
    $("login-err").hidden = false;
    return;
  }
  const name = mode === "java" ? raw : "." + raw.replace(/ /g, "_"); // Geyser: Bedrock names start with a dot
  if (name !== user()) store.set("hawk.basket", null); // a basket belongs to one player
  store.set("hawk.user", name);
  showUser();
  findUpgrades();
  proceed();
};

function showUser() {
  $("user-btn").textContent = user() || "Log in";
}

$("discord-btn").onclick = () => {
  const state = crypto.randomUUID();
  sessionStorage.setItem("hawk.state", state);
  const q = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID, response_type: "token", scope: "identify", state,
    redirect_uri: location.origin + location.pathname,
  });
  location.href = "https://discord.com/oauth2/authorize?" + q;
};

// Discord sends the visitor back with the token in the URL fragment; swap it for their id and name, then drop it.
async function discordReturn() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has("access_token")) return;
  history.replaceState(null, "", location.pathname + location.search);
  if (h.get("state") !== sessionStorage.getItem("hawk.state")) return notice("Discord login didn't match, try again.", true);
  try {
    const r = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: "Bearer " + h.get("access_token") } });
    const u = await r.json();
    if (!u.id) throw new Error();
    store.set("hawk.discord", JSON.stringify({ id: u.id, name: u.global_name || u.username }));
    store.set("hawk.basket", null);
  } catch { notice("Couldn't read your Discord account, try again.", true); }
}

/* ---------- buying ---------- */

let pending = null; // the package the visitor clicked before logging in
const find = (id) => categories.flatMap((c) => c.packages).find((p) => p.id === id);

function buy(pkg, type) {
  pending = { id: pkg.id, type };
  sessionStorage.setItem("hawk.pending", JSON.stringify(pending));
  proceed();
}

async function proceed() {
  if (!user()) return show("login");
  if (DISCORD_CLIENT_ID && !discord()) return show("discord");
  const want = pending || JSON.parse(sessionStorage.getItem("hawk.pending") || "null");
  pending = null;
  sessionStorage.removeItem("hawk.pending");
  show("checkout"); // before adding: show() hides the notice, and a refusal from Tebex must stay readable
  if (want && find(want.id)) { await addToBasket(find(want.id), want.type); renderCheckout(); }
}

async function ensureBasket() {
  const owner = user() + "|" + (discord()?.id || "");
  const id = store.get("hawk.basket");
  if (id && store.get("hawk.owner") === owner) {
    try {
      const b = await call(`/accounts/${TOKEN}/baskets/${id}`);
      if (!b.complete) return (basket = b);
    } catch {}
  }
  const here = location.origin + location.pathname;
  const d = discord();
  basket = await call(`/accounts/${TOKEN}/baskets`, "POST", {
    username: user(),
    complete_url: here + "?done=1",
    cancel_url: here,
    complete_auto_redirect: true,
    ...(d && { custom: { discord_id: d.id, discord_name: d.name } }), // comes back on Tebex's payment webhook
  });
  store.set("hawk.basket", basket.ident);
  store.set("hawk.owner", owner);
  return basket;
}

async function addToBasket(p, type) {
  try {
    await ensureBasket();
    // shortcut: one of each package per order, no quantities; a second shard pack of the same size needs a second order.
    const lines = basket.packages || [];
    if (lines.some((x) => x.id === p.id)) return;
    const other = lines.find((x) => x.name === p.name); // monthly and lifetime of the same rank replace each other
    if (other) await remove(other.id, false);
    const body = { package_id: p.id, quantity: 1 };
    if (type === "subscription") body.type = "subscription";
    basket = await call(`/baskets/${basket.ident}/packages`, "POST", body);
  } catch (e) {
    const from = p.name.match(UPGRADE)?.[1];
    // Tebex only says "The product isn't purchasable" when the rank you upgrade from is missing
    notice(from && e.status === 400 ? `${user()} has no monthly ${from}, so there is nothing to upgrade. Buy the rank itself instead.` : e.message, true);
  }
}

async function remove(id, redraw = true) {
  try {
    basket = await call(`/baskets/${basket.ident}/packages/remove`, "POST", { package_id: id });
    if (redraw) renderCheckout();
  } catch (e) {
    notice(e.message, true);
  }
}

function renderCheckout() {
  const items = basket?.packages || [];
  $("cart-count").textContent = items.reduce((n, p) => n + p.in_basket.quantity, 0);
  const u = user();
  $("co-name").textContent = u || "";
  $("co-discord").textContent = discord() ? "Discord: " + discord().name : "";
  $("co-avatar").src = u && !u.startsWith(".") ? `https://mc-heads.net/avatar/${encodeURIComponent(u)}/96` : "favicon.png?v=2";
  $("co-total").textContent = basket && items.length ? `Total: ${money(basket.total_price)} ${basket.currency}` : "";
  $("co-lines").replaceChildren(...items.map((p) => {
    const li = document.createElement("li");
    const sub = p.in_basket.type === "subscription" || p.type === "subscription";
    li.innerHTML = `<div class="ln"><strong></strong><small class="muted"></small></div><span class="lp"></span><button class="x" type="button" aria-label="Remove"></button>`;
    li.querySelector("strong").textContent = p.name;
    li.querySelector("small").textContent = sub ? "Monthly subscription" : UPGRADE.test(p.name) ? "Until your current month ends" : / Shards$/i.test(p.name) ? "Added to your shards in game" : "Permanent";
    li.querySelector(".lp").textContent = money(p.in_basket.price) + (sub ? " /month" : "");
    li.querySelector(".x").textContent = "×";
    li.querySelector(".x").onclick = () => remove(p.id);
    return li;
  }));
  if (!items.length) $("co-lines").innerHTML = '<li class="muted empty">Your cart is empty.</li>';
  $("checkout").disabled = !items.length || !basket.links?.checkout;
}

/* ---------- page wiring ---------- */

$("cart-btn").onclick = () => show("checkout");
$("user-btn").onclick = () => show("login");
$("co-switch").onclick = () => show("login");
$("checkout").onclick = () => basket?.links?.checkout && (location.href = basket.links.checkout);
$("ip").onclick = async () => {
  try { await navigator.clipboard.writeText(SERVER); notice("Server address copied. See you in game!"); } catch {}
};

fetch(`https://api.mcsrvstat.us/3/${SERVER}`)
  .then((r) => r.json())
  .then((s) => { if (s.online && s.players.online) $("online").textContent = `${s.players.online} online`; })
  .catch(() => {});

if (new URLSearchParams(location.search).has("done")) {
  store.set("hawk.basket", null);
  history.replaceState(null, "", location.pathname);
  notice("Thank you! Your purchase goes through in a minute or two. Be online on the server to receive it.");
}

showUser();
loadStore().then(async () => {
  await discordReturn();
  const id = store.get("hawk.basket");
  if (id) {
    try { basket = await call(`/accounts/${TOKEN}/baskets/${id}`); if (basket.complete) { basket = null; store.set("hawk.basket", null); } } catch { basket = null; }
  }
  if (sessionStorage.getItem("hawk.pending")) return proceed(); // back from the Discord login: carry on to checkout
  renderCheckout();
});
