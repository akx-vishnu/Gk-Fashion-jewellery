/**
 * GK Fashion Jewellery - storefront
 */
const WHATSAPP = '919487724818';
const CATEGORY_LABELS = {
    'Necklace with Earrings': 'Necklace & Earring Sets',
    'Bridal Collection': 'Bridal Collection',
    'Necklace': 'Necklaces',
    'Pendant with Earrings': 'Pendant Sets',
    'Earrings': 'Earrings',
    'Bangle': 'Bangles',
    'Ring': 'Rings',
};

const $ = (selector) => document.querySelector(selector);
const label = (category) => CATEGORY_LABELS[category] || category || 'Jewellery';
const rupees = (value) => `₹${Number(value).toLocaleString('en-IN')}`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const whatsappLink = (text) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;

let products = [];
let cart = readCart();
let activeCategory = 'all';

function readCart() {
    try {
        const saved = JSON.parse(localStorage.getItem('gk_cart'));
        return Array.isArray(saved) ? saved : [];
    } catch {
        return [];
    }
}

/* ---------- Bag ---------- */

function saveCart() {
    localStorage.setItem('gk_cart', JSON.stringify(cart));
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const badge = $('#cart-count');
    if (badge) {
        badge.textContent = count;
        badge.hidden = count === 0;
    }
    renderCart();
}

/* Keep the bag in step with the catalogue: drop sold pieces, refresh prices and photos */
function syncCart() {
    const byId = new Map(products.map((p) => [String(p.id), p]));
    const gone = cart.filter((item) => !byId.has(String(item.id)));
    cart = cart
        .filter((item) => byId.has(String(item.id)))
        .map((item) => {
            const p = byId.get(String(item.id));
            return { id: String(p.id), name: p.name, price: p.price, image: p.image, quantity: item.quantity };
        });
    saveCart();
    if (gone.length) toast(`No longer available: ${gone.map((i) => i.name).join(', ')}`);
}

function addToCart(id) {
    const p = products.find((x) => String(x.id) === id);
    if (!p) return;
    const item = cart.find((x) => String(x.id) === id);
    if (item) item.quantity += 1;
    else cart.push({ id, name: p.name, price: p.price, image: p.image, quantity: 1 });
    saveCart();
    toast(`Added to your bag: ${p.name}`);
}

function changeQuantity(id, delta) {
    const item = cart.find((x) => String(x.id) === id);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) cart = cart.filter((x) => x !== item);
    saveCart();
}

function cartTotal() {
    return cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

function renderCart() {
    const list = $('#cart-items');
    if (!list) return;

    $('#cart-footer').hidden = cart.length === 0;
    if (!cart.length) {
        list.innerHTML = `<div class="empty"><p>Your bag is empty.</p>
            <a class="btn" href="/new-arrivals">Browse the collection</a></div>`;
        return;
    }

    list.innerHTML = cart.map((item) => `
        <div class="cart-item">
            <img src="${esc(item.image)}" alt="">
            <div>
                <p class="cart-name">${esc(item.name)}</p>
                <p class="price">${rupees(item.price * item.quantity)}</p>
                <div class="stepper">
                    <button type="button" data-qty="-1" data-id="${esc(item.id)}" aria-label="Decrease quantity">−</button>
                    <span>${item.quantity}</span>
                    <button type="button" data-qty="1" data-id="${esc(item.id)}" aria-label="Increase quantity">+</button>
                </div>
            </div>
            <button type="button" class="link" data-qty="-${item.quantity}" data-id="${esc(item.id)}">Remove</button>
        </div>`).join('');
    $('#cart-total').textContent = rupees(cartTotal());
}

function checkout() {
    if (!cart.length) return;
    const lines = cart.map((i) => `*${i.name}* (Qty: ${i.quantity}) - ${rupees(i.price * i.quantity)}`);
    const message = `Hello GK Fashion Jewellery, I'd like to order:\n\n${lines.join('\n')}\n\n*Total estimate:* ${rupees(cartTotal())}\n\nPlease let me know about availability and shipping.`;
    window.open(whatsappLink(message), '_blank', 'noopener');
}

/* ---------- Product views ---------- */

function productCard(p, index) {
    const id = esc(p.id);
    return `
        <article class="card">
            <button type="button" class="card-media" data-view="${id}" aria-label="View ${esc(p.name)}">
                <span><img src="${esc(p.image)}" alt="${esc(p.name)} - ${esc(label(p.category))}" loading="${index < 4 ? 'eager' : 'lazy'}"></span>
            </button>
            <h3><button type="button" data-view="${id}">${esc(p.name)}</button></h3>
            <p class="price">${rupees(p.price)}</p>
            <button type="button" class="link" data-add="${id}">Add to bag</button>
        </article>`;
}

function openProduct(id) {
    const p = products.find((x) => String(x.id) === id);
    if (!p) return;
    const ask = `Hello GK Fashion Jewellery, is "${p.name}" (${rupees(p.price)}) available?\n${p.image}`;
    $('#product-view').innerHTML = `
        <button type="button" class="close" data-close aria-label="Close">×</button>
        <img src="${esc(p.image)}" alt="${esc(p.name)}">
        <div class="view-body">
            <p class="eyebrow">${esc(label(p.category))}</p>
            <h2>${esc(p.name)}</h2>
            <p class="price">${rupees(p.price)}</p>
            ${p.description ? `<p class="muted">${esc(p.description)}</p>` : ''}
            <button type="button" class="btn" data-add="${esc(p.id)}">Add to bag</button>
            <a class="btn btn-outline" href="${esc(whatsappLink(ask))}" target="_blank" rel="noopener">Ask on WhatsApp</a>
            <p class="note">Shipping is confirmed on WhatsApp.</p>
        </div>`;
    $('#product-view').showModal();
}

/* Shop page */
function renderShop() {
    const grid = $('#product-container');
    if (!grid) return;

    const term = $('#product-search').value.trim().toLowerCase();
    const sort = $('#sort').value;
    const list = products.filter((p) =>
        (activeCategory === 'all' || p.category === activeCategory) &&
        `${p.name} ${p.description || ''} ${label(p.category)}`.toLowerCase().includes(term));
    if (sort === 'low') list.sort((a, b) => a.price - b.price);
    if (sort === 'high') list.sort((a, b) => b.price - a.price);

    $('#page-title').textContent = activeCategory === 'all' ? 'New arrivals' : label(activeCategory);
    $('#result-count').textContent = `${list.length} ${list.length === 1 ? 'piece' : 'pieces'}`;
    grid.innerHTML = list.length
        ? list.map(productCard).join('')
        : `<div class="empty"><p>Nothing matches that yet.</p>
            <a class="btn" href="${esc(whatsappLink('Hello GK Fashion Jewellery, I am looking for something specific.'))}" target="_blank" rel="noopener">Ask us on WhatsApp</a></div>`;

    document.querySelectorAll('.chip').forEach((chip) =>
        chip.setAttribute('aria-pressed', String(chip.dataset.category === activeCategory)));
}

function renderChips() {
    const chips = $('#chips');
    if (!chips) return;
    const available = Object.keys(CATEGORY_LABELS).filter((c) => products.some((p) => p.category === c));
    chips.innerHTML = ['all', ...available].map((c) =>
        `<button type="button" class="chip" data-category="${esc(c)}">${c === 'all' ? 'All' : esc(label(c))}</button>`).join('');
}

/* Home page */
function renderHome() {
    const latest = $('#latest');
    if (!latest) return;
    latest.innerHTML = products.slice(0, 4).map(productCard).join('');

    $('#category-grid').innerHTML = Object.keys(CATEGORY_LABELS)
        .map((category) => ({ category, items: products.filter((p) => p.category === category) }))
        .filter(({ items }) => items.length)
        .map(({ category, items }) => `
            <a class="tile" href="/new-arrivals?category=${encodeURIComponent(category)}">
                <div class="tile-media"><div><img src="${esc(items[0].image)}" alt="" loading="lazy"></div></div>
                <h3>${esc(label(category))}</h3>
                <p>${items.length} ${items.length === 1 ? 'piece' : 'pieces'}</p>
            </a>`).join('');
}

async function loadProducts() {
    const targets = [$('#product-container'), $('#latest')].filter(Boolean);
    try {
        const response = await fetch('/products');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        products = await response.json();
    } catch (err) {
        console.error('Failed to fetch products:', err);
        targets.forEach((el) => {
            el.innerHTML = `<div class="empty"><p>We couldn't load the collection.</p>
                <button type="button" class="btn" data-retry>Try again</button></div>`;
        });
        return;
    }
    syncCart();
    renderChips();
    renderShop();
    renderHome();
}

/* ---------- Reviews ---------- */

let quote = 0;
function showQuote(step) {
    const quotes = document.querySelectorAll('.quotes figure');
    quote = (quote + step + quotes.length) % quotes.length;
    quotes.forEach((el, i) => el.classList.toggle('active', i === quote));
    $('#quote-count').textContent = `${quote + 1} / ${quotes.length}`;
}

/* ---------- Shell ---------- */

function toast(message) {
    const container = $('#toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3000);
}

function mountOverlays() {
    document.body.insertAdjacentHTML('beforeend', `
        <dialog id="cart-drawer" aria-label="Your bag">
            <div class="drawer-head">
                <h2>Your bag</h2>
                <button type="button" class="close" data-close aria-label="Close">×</button>
            </div>
            <div id="cart-items" class="drawer-body"></div>
            <div id="cart-footer" class="drawer-foot">
                <div class="total"><span>Total</span><strong id="cart-total"></strong></div>
                <p class="note">Shipping extra, if any. You pay only after we confirm on WhatsApp.</p>
                <button type="button" class="btn btn-whatsapp" data-checkout>Order on WhatsApp</button>
            </div>
        </dialog>
        <dialog id="product-view"></dialog>
        <div id="toast-container" role="status"></div>`);
}

document.addEventListener('click', (e) => {
    // A click on the backdrop lands on the dialog element itself
    if (e.target.tagName === 'DIALOG') return e.target.close();

    const el = e.target.closest('button, a');
    if (!el) return;
    const { dataset } = el;

    if (dataset.close !== undefined) el.closest('dialog').close();
    else if (dataset.quote) showQuote(Number(dataset.quote));
    else if (dataset.view) openProduct(dataset.view);
    else if (dataset.add) {
        const view = el.closest('#product-view');
        addToCart(dataset.add);
        if (view) {
            view.close();
            $('#cart-drawer').showModal();
        }
    } else if (dataset.qty) changeQuantity(dataset.id, Number(dataset.qty));
    else if (dataset.category) {
        activeCategory = dataset.category;
        renderShop();
        // Keep the results in view when filtering from further down the page
        const collection = $('.collection');
        if (collection && collection.getBoundingClientRect().top < 0) collection.scrollIntoView();
    } else if (dataset.checkout !== undefined) checkout();
    else if (dataset.retry !== undefined) loadProducts();
    else if (el.id === 'cart-button') $('#cart-drawer').showModal();
    else if (el.id === 'menu-button') {
        const open = $('#nav-menu').classList.toggle('open');
        el.setAttribute('aria-expanded', String(open));
        $('.site-header').classList.toggle('menu-open', open);
    } else if (el.closest('#nav-menu')) {
        $('#nav-menu').classList.remove('open');
        $('#menu-button').setAttribute('aria-expanded', 'false');
        $('.site-header').classList.remove('menu-open');
    }
});

mountOverlays();
saveCart();

const onScroll = () => $('.site-header')?.classList.toggle('scrolled', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

const params = new URLSearchParams(location.search);
activeCategory = params.get('category') || 'all';
if ($('#product-search')) {
    $('#product-search').value = params.get('q') || '';
    $('#product-search').addEventListener('input', renderShop);
    $('#sort').addEventListener('change', renderShop);
}
loadProducts();
