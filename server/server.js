const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const bodyParser = require('body-parser');
const cors = require('cors');
const crypto = require('crypto');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;
const USERS_FILE = path.join(__dirname, 'users.json');
const TRANSACTIONS_FILE = path.join(__dirname, 'transactions.json');
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const MERCHANT_PHONE = '0530480910';
const BOOKS = {
  'divine-tools': { amount: 1200, file: 'DIVINE TOOLS FOR EFFECTIVE CHRISTIANITY(A5).pdf' },
  'all-for-your-good': { amount: 1000, file: 'ALL FOR YOUR GOOD.pdf' }
};

app.use(cors());

function loadTransactions() {
  try { return JSON.parse(fs.readFileSync(TRANSACTIONS_FILE, 'utf8') || '[]'); } catch (e) { return []; }
}

function saveTransactions(transactions) {
  fs.writeFileSync(TRANSACTIONS_FILE, JSON.stringify(transactions, null, 2));
}

function paystackRequest(method, endpoint, body) {
  return new Promise((resolve, reject) => {
    const request = https.request({
      hostname: 'api.paystack.co', path: endpoint, method,
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' }
    }, response => {
      let data = '';
      response.on('data', chunk => { data += chunk; });
      response.on('end', () => {
        try { resolve({ status: response.statusCode, body: JSON.parse(data) }); }
        catch (e) { reject(e); }
      });
    });
    request.on('error', reject);
    if (body) request.write(JSON.stringify(body));
    request.end();
  });
}

function completeTransaction(transaction) {
  if (transaction.status === 'success') return transaction;
  transaction.status = 'success';
  transaction.customerMessage = 'Payment successful';
  return transaction;
}

function getTransactionForUser(userId, transactionId) {
  return loadTransactions().find(item => item.id === transactionId && item.userId === userId);
}

// Paystack signs webhooks with HMAC-SHA512. Keep this route before JSON parsing.
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!PAYSTACK_SECRET_KEY) return res.sendStatus(503);
  const signature = req.headers['x-paystack-signature'];
  const expected = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY).update(req.body).digest('hex');
  const receivedSignature = Buffer.from(String(signature || ''), 'utf8');
  const expectedSignature = Buffer.from(expected, 'utf8');
  if (receivedSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(receivedSignature, expectedSignature)) return res.sendStatus(401);
  const event = JSON.parse(req.body.toString('utf8'));
  if (event.event === 'charge.success' && event.data?.reference) {
    const transactions = loadTransactions();
    const transaction = transactions.find(item => item.reference === event.data.reference);
    if (transaction) { completeTransaction(transaction); saveTransactions(transactions); }
  }
  res.sendStatus(200);
});

app.use(bodyParser.json());

function loadUsers() {
  try {
    const raw = fs.readFileSync(USERS_FILE, 'utf8');
    return JSON.parse(raw || '[]');
  } catch (e) {
    return [];
  }
}

function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

app.post('/api/signup', async (req, res) => {
  const { name, email, password, phone, address } = req.body || {};
  if (!email || !password || !name) return res.status(400).json({ error: 'Missing fields' });

  const users = loadUsers();
  if (users.find(u => u.email === email)) return res.status(409).json({ error: 'User exists' });

  const hash = await bcrypt.hash(password, 10);
  const user = { id: Date.now().toString(), name, email, passwordHash: hash, phone: phone || '', address: address || '', lockedBooks: [] };
  users.push(user);
  saveUsers(users);

  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Missing fields' });

  const users = loadUsers();
  const user = users.find(u => u.email === email);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, lockedBooks: user.lockedBooks || [] } });
});

function authenticateToken(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth) return res.status(401).json({ error: 'No token' });
  const parts = auth.split(' ');
  if (parts.length !== 2) return res.status(401).json({ error: 'Bad token' });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

app.get('/api/me', authenticateToken, (req, res) => {
  const users = loadUsers();
  const user = users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user: { id: user.id, name: user.name, email: user.email, lockedBooks: user.lockedBooks || [] } });
});

app.post('/api/payments/initialize', authenticateToken, async (req, res) => {
  const { bookId, paymentMethod } = req.body || {};
  const book = BOOKS[bookId];
  if (!book) return res.status(400).json({ error: 'Unknown book' });
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Payment gateway is not configured' });

  const normalizedMethod = String(paymentMethod || 'card').toLowerCase();
  const allowedChannels = normalizedMethod === 'momo' ? ['mobile_money'] : ['card'];

  const users = loadUsers();
  const user = users.find(item => item.id === req.user.id);
  const reference = `book_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
  const transaction = { id: crypto.randomUUID(), reference, userId: req.user.id, email: user.email, bookId, amount: book.amount, status: 'pending', createdAt: new Date().toISOString(), paymentMethod: normalizedMethod };
  try {
    const result = await paystackRequest('POST', '/transaction/initialize', {
      email: user.email, amount: book.amount, currency: 'GHS', reference,
      callback_url: process.env.PAYMENT_CALLBACK_URL || undefined,
      channels: allowedChannels,
      metadata: { bookId, merchantPhone: MERCHANT_PHONE, customerPhone: user.phone || '', paymentMethod: normalizedMethod }
    });
    if (!result.body.status) return res.status(502).json({ error: 'Unable to start payment' });
    const transactions = loadTransactions();
    transactions.push(transaction);
    saveTransactions(transactions);
    res.json({ authorizationUrl: result.body.data.authorization_url, reference, transactionId: transaction.id, merchantPhone: MERCHANT_PHONE, paymentMethod: normalizedMethod });
  } catch (error) { res.status(502).json({ error: 'Payment gateway unavailable' }); }
});

app.get('/api/payments/:reference/verify', authenticateToken, async (req, res) => {
  const transaction = loadTransactions().find(item => item.reference === req.params.reference && item.userId === req.user.id);
  if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
  if (transaction.status !== 'success') {
    if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Payment gateway is not configured' });
    const result = await paystackRequest('GET', `/transaction/verify/${encodeURIComponent(transaction.reference)}`);
    if (!result.body.status || result.body.data.status !== 'success') return res.status(402).json({ error: 'Payment is not complete' });
    const transactions = loadTransactions();
    const current = transactions.find(item => item.id === transaction.id);
    completeTransaction(current);
    saveTransactions(transactions);
    return res.json({ status: current.status, message: current.customerMessage });
  }
  res.json({ status: transaction.status, message: transaction.customerMessage });
});

const readerAccessTokens = new Map();

app.get('/api/access/:bookId', authenticateToken, (req, res) => {
  const book = BOOKS[req.params.bookId];
  if (!book) return res.status(404).json({ error: 'Book not found' });

  const accessToken = crypto.randomBytes(32).toString('hex');
  readerAccessTokens.set(accessToken, {
    userId: req.user.id,
    bookId: req.params.bookId,
    expiresAt: Date.now() + 15 * 60 * 1000
  });
  res.json({ accessToken, expiresIn: 900 });
});

app.get('/api/books/:bookId/pdf', (req, res) => {
  const book = BOOKS[req.params.bookId];
  const access = readerAccessTokens.get(String(req.query.accessToken || ''));

  if (!book || !access || access.bookId !== req.params.bookId || access.expiresAt <= Date.now()) {
    if (access) readerAccessTokens.delete(String(req.query.accessToken));
    return res.status(403).json({ error: 'Book access is locked' });
  }

  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(__dirname, '..', 'pdf', book.file));
});

// Lock a book to the authenticated user
app.post('/api/lock', authenticateToken, (req, res) => {
  const { bookId } = req.body || {};
  if (!bookId) return res.status(400).json({ error: 'Missing bookId' });
  const users = loadUsers();
  const user = users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  user.lockedBooks = user.lockedBooks || [];
  if (!user.lockedBooks.includes(bookId)) user.lockedBooks.push(bookId);
  saveUsers(users);
  res.json({ ok: true, lockedBooks: user.lockedBooks });
});

// Get all locked books (with owner info)
app.get('/api/locks', (req, res) => {
  const users = loadUsers();
  const locks = [];
  users.forEach(u => {
    (u.lockedBooks || []).forEach(bid => locks.push({ bookId: bid, lockedBy: u.id, lockedByName: u.name }));
  });
  res.json({ locks });
});

// Check lock for a specific book
app.get('/api/book/:bookId', (req, res) => {
  const bookId = req.params.bookId;
  const users = loadUsers();
  for (const u of users) {
    if ((u.lockedBooks || []).includes(bookId)) {
      return res.json({ lockedBy: u.id, lockedByName: u.name });
    }
  }
  res.json({ lockedBy: null });
});

// Never expose the protected PDF directory through the public static middleware.
app.use('/pdf', (req, res) => res.status(404).send('Not found'));
// optional: serve static files from parent directory so you can run server and open site
app.use('/', express.static(path.join(__dirname, '..')));

app.listen(PORT, () => console.log(`Auth server running on http://localhost:${PORT}`));
