const express = require('express');
const multer = require('multer');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');
const { put, del } = require('@vercel/blob');
require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const app = express();
const PORT = process.env.PORT || 5000;

if (!process.env.DATABASE_URL) {
  console.error('CRITICAL ERROR: DATABASE_URL is missing. Check .env.local or the Vercel environment variables.');
}

// Created on first use so a missing variable returns an error response instead of crashing the function
let client;
const sql = (strings, ...values) => {
  client = client || neon(process.env.DATABASE_URL);
  return client(strings, ...values);
};

const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;

if (!ADMIN_USER || !ADMIN_PASS) {
  console.warn('WARNING: Admin credentials are not set. Admin login will fail.');
}

// --- Admin sessions: signed, expiring tokens (stateless, so they work on serverless) ---
const SESSION_MS = 12 * 60 * 60 * 1000;
const sign = (value) => crypto.createHmac('sha256', String(ADMIN_PASS)).update(value).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const createToken = () => {
  const expires = String(Date.now() + SESSION_MS);
  return `${expires}.${sign(expires)}`;
};

function requireAdmin(req, res, next) {
  const [expires, signature] = (req.headers.authorization || '').replace(/^Bearer /, '').split('.');
  if (ADMIN_PASS && expires && signature && safeEqual(signature, sign(expires)) && Number(expires) > Date.now()) {
    return next();
  }
  res.status(401).json({ error: 'Please log in again' });
}

app.set('trust proxy', 1);
app.use(helmet());

const tooMany = (what) => ({ error: `Too many ${what}, please try again later` });
app.use('/products', rateLimit({ windowMs: 15 * 60 * 1000, max: 300, message: tooMany('requests') }));
app.use('/login', rateLimit({ windowMs: 60 * 60 * 1000, max: 10, skipSuccessfulRequests: true, message: tooMany('login attempts') }));

app.use(cors());
app.use(express.json());

app.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (ADMIN_USER && ADMIN_PASS && safeEqual(email, ADMIN_USER) && safeEqual(password, ADMIN_PASS)) {
    return res.json({ success: true, token: createToken() });
  }
  res.status(401).json({ success: false, message: 'Invalid credentials' });
});

// Vercel caps request bodies at 4.5 MB
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const ID = /^\d{1,18}$/;

app.param('id', (req, res, next, id) => {
  if (!ID.test(id)) return res.status(400).json({ error: 'Invalid product ID' });
  next();
});

app.get('/products', async (req, res) => {
  const rows = await sql`
    SELECT id, created_at, name, price::float8 AS price, category, description, image
    FROM products WHERE deleted_at IS NULL ORDER BY created_at DESC`;
  res.json(rows);
});

app.get('/products/removed', requireAdmin, async (req, res) => {
  const rows = await sql`
    SELECT id, created_at, name, price::float8 AS price, category, description, image, deleted_at
    FROM products WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`;
  res.set('Cache-Control', 'private, no-store').json(rows);
});

// Returns { error } or the cleaned product fields
function readFields({ name, price, category, description }) {
  if (!name?.trim() || !price || !category?.trim()) return { error: 'Name, price, and category are required' };
  const priceNum = parseFloat(price);
  if (isNaN(priceNum) || priceNum <= 0) return { error: 'Invalid price. Must be a positive number.' };
  return { name: name.trim(), price: priceNum, category: category.trim(), description: description?.trim() || null };
}

async function storeImage(file) {
  const ext = IMAGE_TYPES[file.mimetype];
  const { url } = await put(`products/${Date.now()}.${ext}`, file.buffer, {
    access: 'public',
    contentType: file.mimetype,
    addRandomSuffix: true,
  });
  return url;
}

const badType = (file) => file && !IMAGE_TYPES[file.mimetype];
const TYPE_ERROR = 'Image must be JPG, PNG, WebP, GIF or AVIF';

app.post('/upload', requireAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Image is required' });
  const fields = readFields(req.body);
  if (fields.error) return res.status(400).json(fields);
  if (badType(req.file)) return res.status(400).json({ error: TYPE_ERROR });

  const url = await storeImage(req.file);
  const [product] = await sql`
    INSERT INTO products (name, price, category, image, description)
    VALUES (${fields.name}, ${fields.price}, ${fields.category}, ${url}, ${fields.description})
    RETURNING id, created_at, name, price::float8 AS price, category, description, image`;
  res.json({ message: 'Product uploaded successfully!', product });
});

// Edit details; the photo is only replaced when a new one is sent
app.patch('/products/:id', requireAdmin, upload.single('image'), async (req, res) => {
  const fields = readFields(req.body || {});
  if (fields.error) return res.status(400).json(fields);
  if (badType(req.file)) return res.status(400).json({ error: TYPE_ERROR });

  const url = req.file ? await storeImage(req.file) : null;
  const [product] = await sql`
    UPDATE products SET name = ${fields.name}, price = ${fields.price}, category = ${fields.category},
      description = ${fields.description}, image = COALESCE(${url}, image)
    WHERE id = ${req.params.id}
    RETURNING id, created_at, name, price::float8 AS price, category, description, image`;
  if (!product) return res.status(404).json({ error: 'Product not found' });
  res.json({ message: 'Product updated', product });
});

app.delete('/products/:id', requireAdmin, async (req, res) => {
  await sql`UPDATE products SET deleted_at = now() WHERE id = ${req.params.id}`;
  res.json({ message: 'Product moved to Removed section' });
});

app.post('/products/:id/restore', requireAdmin, async (req, res) => {
  await sql`UPDATE products SET deleted_at = NULL WHERE id = ${req.params.id}`;
  res.json({ message: 'Product restored successfully' });
});

app.post('/products/bulk-delete', requireAdmin, async (req, res) => {
  const { ids, password } = req.body || {};
  // 403, not 401: the session is still valid, only the confirmation password is wrong
  if (!safeEqual(password, ADMIN_PASS)) {
    return res.status(403).json({ error: 'Incorrect security password' });
  }
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => ID.test(id))) {
    return res.status(400).json({ error: 'No valid product IDs provided' });
  }

  // Only archived pieces can be removed permanently
  const removed = await sql`
    DELETE FROM products WHERE id = ANY(${ids}::bigint[]) AND deleted_at IS NOT NULL RETURNING image`;

  const blobs = removed.map((p) => p.image).filter((url) => url?.includes('.blob.vercel-storage.com/'));
  if (blobs.length) {
    await del(blobs).catch((err) => console.warn('Image cleanup failed:', err.message));
  }
  res.json({ message: `${removed.length} pieces permanently removed from archive` });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(413).json({ error: 'Image is too large (max 4 MB)' });
  }
  console.error(err.stack);
  res.status(500).json({ success: false, error: 'Something went wrong on the server' });
});

// Vercel imports the app; `npm start` runs it directly
module.exports = app;

if (require.main === module) {
  app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
}
