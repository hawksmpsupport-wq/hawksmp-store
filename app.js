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
    $("grid").innerHTML = "";
    return notice("The store couldn't load. Try again in a minute. (" + e.message + ")", true);
  }
  const cur = categories[0]?.packages[0]?.currency || "EUR";
  const fmt = new Intl.NumberFormat(undefined, { style: "currency", currency: cur });
  money = (n) => fmt.format(n);
  $("tabs").replaceChildren(...categories.map((c, i) => {
    const b = document.createElement("button");
    b.className = "tab";
    b.type = "button";
    b.role = "tab";
    b.textContent = c.name;
    b.onclick = () => showCategory(i);
    return b;
  }));
  const wanted = categories.findIndex((c) => c.slug === location.hash.slice(1));
  showCategory(Math.max(0, wanted));
}

function showCategory(i) {
  const c = categories[i];
  if (!c) return ($("grid").innerHTML = '<p class="muted">Nothing for sale right now.</p>');
  [...$("tabs").children].forEach((t, j) => t.setAttribute("aria-selected", i === j));
  history.replaceState(null, "", "#" + c.slug);
  $("cat-desc").innerHTML = c.description || ""; // HTML written in the Tebex panel
  $("grid").replaceChildren(...groupByName(c.packages).map(card));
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

function card(pkgs) {
  const p = pkgs[0];
  const el = document.createElement("article");
  el.className = "card";
  el.innerHTML = `<div class="img"></div><div class="head"><h3></h3></div><div class="opts"></div>`;
  if (p.image) {
    const img = new Image();
    img.src = p.image;
    img.alt = "";
    img.loading = "lazy";
    el.querySelector(".img").append(img);
  }
  el.querySelector("h3").textContent = p.name;
  el.querySelector(".head").append(button("Perks", "link", () => openInfo(p)));

  const opts = options(pkgs);
  const hasMonthly = opts.some(([, t]) => t === "subscription");
  for (const [pkg, type] of opts) {
    const row = document.createElement("div");
    row.className = "opt";
    row.innerHTML = `<span class="label"></span><span class="price"></span>`;
    row.querySelector(".label").textContent = type === "subscription" ? "Monthly" : hasMonthly ? "Lifetime" : "";
    const price = row.querySelector(".price");
    if (pkg.discount > 0) price.append(Object.assign(document.createElement("s"), { textContent: money(pkg.total_price + pkg.discount) }));
    price.append(money(pkg.total_price));
    if (type === "subscription") price.append(Object.assign(document.createElement("small"), { textContent: "/mo" }));
    row.append(button(type === "subscription" ? "Subscribe" : "Buy", "primary", () => add(pkg, type)));
    el.querySelector(".opts").append(row);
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

function openInfo(p) {
  $("info-title").textContent = p.name;
  $("info-body").innerHTML = p.description || "<p>No description yet.</p>"; // HTML written in the Tebex panel
  $("info").showModal();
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
    const body = { package_id: p.id, quantity: 1 };
    if (type === "subscription") body.type = "subscription";
    basket = await call(`/baskets/${basket.ident}/packages`, "POST", body);
    renderCart();
    openCart();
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
