const CATEGORIES = ['Necklace with Earrings', 'Bridal Collection', 'Necklace', 'Pendant with Earrings', 'Earrings', 'Bangle', 'Ring'];

const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupees = (value) => `₹${Number(value).toLocaleString('en-IN')}`;
const added = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

let token = sessionStorage.getItem('gk_admin_token');
let live = [];
let archived = [];
let view = 'live';
let editing = null; // product being edited, or null when adding
const selected = new Set();

/* ---------- Session ---------- */

function signOut() {
    sessionStorage.removeItem('gk_admin_token');
    location.reload();
}

/* Sends the session token; an expired session goes back to the sign-in screen */
async function api(path, options = {}) {
    const res = await fetch(path, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
    if (res.status === 401) signOut();
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || 'Something went wrong');
    return data;
}

function showApp() {
    $('#login').hidden = true;
    $('#app').hidden = false;
    refresh();
}

$('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').textContent = '';
    try {
        const res = await fetch('/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: $('#login-email').value, password: $('#login-password').value }),
        });
        if (!res.ok) {
            $('#login-error').textContent = res.status === 429 ? 'Too many attempts. Try again later.' : 'Email or password is incorrect.';
            return;
        }
        token = (await res.json()).token;
        sessionStorage.setItem('gk_admin_token', token);
        showApp();
    } catch {
        $('#login-error').textContent = 'No connection. Please try again.';
    }
});

/* ---------- List ---------- */

async function refresh() {
    try {
        // The public list is edge-cached; the admin view must always be current
        [live, archived] = await Promise.all([api(`/products?fresh=${Date.now()}`), api('/products/removed')]);
    } catch (err) {
        $('#list').innerHTML = `<p class="empty">Couldn't load products. ${esc(err.message)}</p>`;
        return;
    }
    const known = new Set(archived.map((p) => String(p.id)));
    selected.forEach((id) => known.has(id) || selected.delete(id));
    render();
}

function render() {
    $('#nav-live').textContent = $('#stat-live').textContent = live.length;
    $('#nav-archived').textContent = $('#stat-archived').textContent = archived.length;
    $('#stat-value').textContent = rupees(live.reduce((sum, p) => sum + p.price, 0));
    $('#stat-categories').textContent = new Set(live.map((p) => p.category)).size;
    $('#view-title').textContent = view === 'live' ? 'Products' : 'Archived';
    document.querySelectorAll('.nav button').forEach((b) =>
        b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));

    const term = $('#search').value.trim().toLowerCase();
    const category = $('#filter').value;
    const items = (view === 'live' ? live : archived).filter((p) =>
        p.name.toLowerCase().includes(term) && (!category || p.category === category));

    $('#list').innerHTML = items.length ? items.map((p) => {
        const id = esc(p.id);
        const actions = view === 'live'
            ? `<button type="button" class="text-btn" data-edit="${id}">Edit</button>
               <button type="button" class="text-btn danger" data-archive="${id}">Archive</button>`
            : `<button type="button" class="text-btn" data-restore="${id}">Restore</button>`;
        const check = view === 'archived'
            ? `<input type="checkbox" data-select="${id}" aria-label="Select ${esc(p.name)}" ${selected.has(String(p.id)) ? 'checked' : ''}>`
            : '';
        return `
            <div class="row ${view === 'live' ? 'no-check' : ''}">
                ${check}
                <img src="${esc(p.image)}" alt="" loading="lazy">
                <div class="info"><h3>${esc(p.name)}</h3><small>Added ${added(p.created_at)}</small></div>
                <span class="category">${esc(p.category)}</span>
                <span class="price">${rupees(p.price)}</span>
                <div class="row-actions">${actions}</div>
            </div>`;
    }).join('') : `<p class="empty">${term || category ? 'Nothing matches your search.' : view === 'live' ? 'No pieces yet. Add your first one.' : 'Nothing archived.'}</p>`;

    $('#bulk').hidden = view !== 'archived' || selected.size === 0;
    $('#selected-count').textContent = selected.size;
}

function toast(message, { error = false, action, onAction } = {}) {
    const el = document.createElement('div');
    el.className = `toast${error ? ' error' : ''}`;
    el.textContent = message;
    if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action;
        button.onclick = () => { el.remove(); onAction(); };
        el.appendChild(button);
    }
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 5000);
}

async function setArchived(id, archive, message) {
    try {
        await api(archive ? `/products/${id}` : `/products/${id}/restore`, { method: archive ? 'DELETE' : 'POST' });
        toast(message, archive ? { action: 'Undo', onAction: () => setArchived(id, false, 'Restored') } : {});
        refresh();
    } catch (err) {
        toast(err.message, { error: true });
    }
}

/* ---------- Add / edit ---------- */

function showPreview(src) {
    $('#preview').hidden = !src;
    $('#drop-hint').hidden = Boolean(src);
    if (src) $('#preview').src = src;
}

function openEditor(product) {
    editing = product;
    $('#product-form').reset();
    $('#editor-error').textContent = '';
    $('#editor-title').textContent = product ? 'Edit piece' : 'Add piece';
    $('#save').textContent = product ? 'Save changes' : 'Publish';
    if (product) {
        $('#name').value = product.name;
        $('#price').value = product.price;
        $('#category').value = product.category;
        $('#description').value = product.description || '';
    }
    showPreview(product?.image);
    $('#editor').showModal();
}

/* Uploads are capped at 4 MB, and phone photos are often bigger */
async function shrinkImage(file) {
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return file;
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1024 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

$('#image').addEventListener('change', () => {
    const file = $('#image').files[0];
    showPreview(file ? URL.createObjectURL(file) : editing?.image);
});
['dragenter', 'dragover'].forEach((type) => $('#drop').addEventListener(type, () => $('#drop').classList.add('over')));
['dragleave', 'drop'].forEach((type) => $('#drop').addEventListener(type, () => $('#drop').classList.remove('over')));

$('#product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('#image').files[0];
    if (!editing && !file) {
        $('#editor-error').textContent = 'Please choose a photo.';
        return;
    }

    const save = $('#save');
    const label = save.textContent;
    save.disabled = true;
    save.textContent = 'Saving…';
    $('#editor-error').textContent = '';

    try {
        const body = new FormData();
        ['name', 'price', 'category', 'description'].forEach((field) => body.append(field, $(`#${field}`).value));
        if (file) body.append('image', await shrinkImage(file));
        await api(editing ? `/products/${editing.id}` : '/upload', { method: editing ? 'PATCH' : 'POST', body });
        $('#editor').close();
        toast(editing ? 'Changes saved. The store updates within a few minutes.' : 'Published. It appears in the store within a few minutes.');
        refresh();
    } catch (err) {
        $('#editor-error').textContent = err.message;
    } finally {
        save.disabled = false;
        save.textContent = label;
    }
});

/* ---------- Permanent delete ---------- */

$('#bulk-delete').addEventListener('click', () => {
    $('#confirm-form').reset();
    $('#confirm-error').textContent = '';
    $('#confirm-body').textContent = `${selected.size} archived ${selected.size === 1 ? 'piece' : 'pieces'} and their photos will be removed. This cannot be undone.`;
    $('#confirm').showModal();
});

$('#confirm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        const data = await api('/products/bulk-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [...selected], password: $('#confirm-password').value }),
        });
        $('#confirm').close();
        selected.clear();
        toast(data.message);
        refresh();
    } catch (err) {
        $('#confirm-error').textContent = err.message;
    }
});

/* ---------- Events ---------- */

document.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    const { dataset } = el;
    if (dataset.close !== undefined) el.closest('dialog').close();
    else if (dataset.view) { view = dataset.view; render(); }
    else if (dataset.edit) openEditor(live.find((p) => String(p.id) === dataset.edit));
    else if (dataset.archive) setArchived(dataset.archive, true, 'Moved to archive');
    else if (dataset.restore) setArchived(dataset.restore, false, 'Restored to the store');
    else if (el.id === 'add') openEditor(null);
    else if (el.id === 'logout') signOut();
});

$('#list').addEventListener('change', (e) => {
    const id = e.target.dataset.select;
    if (!id) return;
    if (e.target.checked) selected.add(id);
    else selected.delete(id);
    render();
});

$('#search').addEventListener('input', render);
$('#filter').addEventListener('change', render);

const options = CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
$('#filter').insertAdjacentHTML('beforeend', options);
$('#category').insertAdjacentHTML('beforeend', options);

if (token) showApp();
