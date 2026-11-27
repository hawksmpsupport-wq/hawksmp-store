// HawkSMP store: Tebex Headless API, public token only (the private key must never be in this repo).
const TOKEN = "140ws-0d15dc1eb93ee8ab2fea4854e02ca8d9c51b089c";
const API = "https://headless.tebex.io/api";
const SERVER = "hawksmp.net";

const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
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
    categories = (await call(`/accounts/${TOKEN}/categories?includePackages=1`)).filter((c) => c.packages.length);
  } catch (e) {
    $("sections").innerHTML = "";
    return notice("The store couldn't load. Try again in a minute. (" + e.message + ")", true);
  }
  const cur = categories[0]?.packages[0]?.currency || "EUR";
  const fmt = new Intl.NumberFormat(undefined, { style: "currency", currency: cur });
  money = (n) => fmt.format(n);
  $("sections").replaceChildren(...(categories.length ? categories.map(section) : [Object.assign(document.createElement("p"), { className: "muted center", textContent: "Nothing for sale right now." })]));
}

/** One category = a heading with its tagline and a grid of cards, all on one page. */
function section(c) {
  const el = document.createElement("section");
  el.id = c.slug;
  el.innerHTML = `<div class="sec-head"><h2></h2><p></p></div><div class="grid"></div>`;
  el.querySelector("h2").textContent = c.name;
  el.querySelector("p").textContent = plain(c.description); // text only: the Tebex panel writes HTML
  el.querySelector(".grid").replaceChildren(...groupByName(c.packages).map(card));
  return el;
}

function plain(html) {
  const d = document.createElement("div");
  d.innerHTML = html || "";
  return d.textContent.replace(/\s+/g, " ").trim();
}

// A rank sold monthly and for life is two Tebex packages with the same name: one subscription, one single.
function groupByName(packages) {
  const groups = new Map();
  for (const p of packages) groups.set(p.name, [...(groups.get(p.name) || []), p]);
  return [...groups.values()];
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

// "4 homes" becomes "Homes ... 4" like the DonutSMP cards; other perks stay a plain label.
function perkRow(t) {
  const li = document.createElement("li");
  const m = t.match(/^(\d[\d,.]*)\s+(.+)$/);
  if (!m) return Object.assign(li, { textContent: t });
  li.append(Object.assign(document.createElement("span"), { textContent: m[2][0].toUpperCase() + m[2].slice(1) }), Object.assign(document.createElement("b"), { textContent: m[1] }));
  return li;
}

function card(pkgs) {
  const p = pkgs[0];
  const opts = options(pkgs);
  const isRank = opts.some(([, t]) => t === "subscription");
  const el = document.createElement("article");
  el.className = "card" + (isRank ? " rank" : " item");
  const accent = isRank && RANK_COLORS[p.name.trim().toLowerCase()];
  if (accent) el.style.setProperty("--accent", accent);
  el.innerHTML = `<div class="img"></div><h3></h3><ul class="perks"></ul><div class="buy"></div>`;
  el.querySelector("h3").textContent = p.name;
  if (!isRank && p.image) {
    const img = new Image();
    img.src = p.image;
    img.alt = p.name;
    img.loading = "lazy";
    el.querySelector(".img").append(img);
  } else el.querySelector(".img").remove();
  el.querySelector(".perks").replaceChildren(...perks(p.description).map(perkRow));

  for (const [pkg, type] of opts) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "price" + (type === "subscription" ? " main" : "");
    b.setAttribute("aria-label", `${type === "subscription" ? "Subscribe to" : "Buy"} ${pkg.name} for ${money(pkg.total_price)}`);
    if (pkg.discount > 0) b.append(Object.assign(document.createElement("s"), { textContent: money(pkg.total_price + pkg.discount) }));
    b.append(money(pkg.total_price), Object.assign(document.createElement("small"), { textContent: pkg.currency }));
    if (isRank) b.append(Object.assign(document.createElement("em"), { textContent: type === "subscription" ? "/month" : "one time" }));
    b.onclick = () => add(pkg, type);
    el.querySelector(".buy").append(b);
  }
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

/* ---------- username + basket ---------- */

function askUsername() {
  return new Promise((resolve) => {
    const d = $("login");
    $("login-name").value = store.get("hawk.user") || "";
    d.onclose = () => {
      const name = $("login-name").value.trim();
      if (d.returnValue !== "ok" || !name) return resolve(null);
      if (name !== store.get("hawk.user")) store.set("hawk.basket", null); // a basket belongs to one player
      store.set("hawk.user", name);
      showUser();
      resolve(name);
    };
    d.showModal();
  });
}

function showUser() {
  const u = store.get("hawk.user");
  $("user-btn").textContent = u || "Log in";
  $("cart-user").textContent = u ? `Buying for ${u}` : "";
}

async function ensureBasket() {
  const user = store.get("hawk.user") || (await askUsername());
  if (!user) return null;
  const id = store.get("hawk.basket");
  if (id) {
    try {
      const b = await call(`/accounts/${TOKEN}/baskets/${id}`);
      if (!b.complete) return (basket = b);
    } catch {}
  }
  const here = location.origin + location.pathname;
  basket = await call(`/accounts/${TOKEN}/baskets`, "POST", {
    username: user,
    complete_url: here + "?done=1",
    cancel_url: here,
    complete_auto_redirect: true,
  });
  store.set("hawk.basket", basket.ident);
  return basket;
}

async function add(p, type) {
  try {
    if (!(await ensureBasket())) return;
    // shortcut: every package is a rank bought once, so no quantities; allow them when keys or items are sold.
    const lines = basket.packages || [];
    if (lines.some((x) => x.id === p.id)) { openCart(); return notice("That is already in your cart."); }
    const other = lines.find((x) => x.name === p.name); // monthly and lifetime of the same rank replace each other
    if (other) await remove(other.id);
    const body = { package_id: p.id, quantity: 1 };
    if (type === "subscription") body.type = "subscription";
    basket = await call(`/baskets/${basket.ident}/packages`, "POST", body);
    renderCart();
    openCart();
  } catch (e) {
    notice(e.message, true);
  }
}

async function setQty(id, quantity) {
  try {
    basket = await call(`/baskets/${basket.ident}/packages/${id}`, "PUT", { quantity });
    renderCart();
  } catch (e) {
    notice(e.message, true);
  }
}

async function remove(id) {
  try {
    basket = await call(`/baskets/${basket.ident}/packages/remove`, "POST", { package_id: id });
    renderCart();
  } catch (e) {
    notice(e.message, true);
  }
}

function renderCart() {
  const items = basket?.packages || [];
  $("cart-count").textContent = items.reduce((n, p) => n + p.in_basket.quantity, 0);
  $("cart-lines").replaceChildren(...items.map((p) => {
    const li = document.createElement("li");
    li.innerHTML = `<img alt=""><div class="grow"><strong></strong><div class="muted"></div></div>`;
    li.querySelector("img").src = p.image || "favicon.png";
    li.querySelector("strong").textContent = p.name + (p.in_basket.quantity > 1 ? ` ×${p.in_basket.quantity}` : "")
      + (p.type === "subscription" || p.in_basket.type === "subscription" ? " (monthly)" : "");
    li.querySelector(".muted").textContent = money(p.in_basket.price);
    if (p.in_basket.quantity > 1) li.append(button("−1", "link", () => setQty(p.id, p.in_basket.quantity - 1)));
    li.append(button("Remove", "link danger", () => remove(p.id)));
    return li;
  }));
  if (!items.length) $("cart-lines").innerHTML = '<li class="muted">Your cart is empty.</li>';
  $("cart-total").textContent = basket ? money(basket.total_price) : "–";
  $("checkout").disabled = !items.length || !basket.links?.checkout;
}

const openCart = () => { $("cart").classList.add("open"); $("cart").setAttribute("aria-hidden", "false"); };
const closeCart = () => { $("cart").classList.remove("open"); $("cart").setAttribute("aria-hidden", "true"); };

/* ---------- page wiring ---------- */

const glow = document.body.appendChild(Object.assign(document.createElement("div"), { className: "cursor-glow" }));
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  glow.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
  glow.style.opacity = 1;
});
document.documentElement.addEventListener("mouseleave", () => (glow.style.opacity = 0));

$("cart-btn").onclick = openCart;
$("user-btn").onclick = askUsername;
$("checkout").onclick = () => basket?.links?.checkout && (location.href = basket.links.checkout);
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => (b.closest("dialog") ? b.closest("dialog").close() : closeCart())));
document.addEventListener("keydown", (e) => e.key === "Escape" && closeCart());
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
  const id = store.get("hawk.basket");
  if (!id) return renderCart();
  try { basket = await call(`/accounts/${TOKEN}/baskets/${id}`); if (basket.complete) { basket = null; store.set("hawk.basket", null); } } catch { basket = null; }
  renderCart();
});
