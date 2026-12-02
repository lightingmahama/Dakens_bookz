window.API_BASE = window.API_BASE || (window.location.protocol === 'file:' ? 'http://localhost:3000' : 'https://dboks-2.onrender.com');

// DOM Elements
const overlay = document.getElementById('formOverlay');
const form = document.getElementById('autoForm');
const ghanaRadio = document.querySelector('.ghana');
const americaRadio = document.querySelector('.america');
const readPromptOverlay = document.getElementById('readPromptOverlay');
const continuePromptOverlay = document.getElementById('continuePromptOverlay');
const contactLockOverlay = document.getElementById('contactLockOverlay');
const readerModal = document.getElementById('readerModal');
const readerFrame = document.getElementById('readerFrame');
const readerTitle = document.getElementById('readerTitle');
const cancelReadBtn = document.getElementById('cancelReadBtn');
const continueReadBtn = document.getElementById('continueReadBtn');
const closeReaderBtn = document.getElementById('closeReaderBtn');
const contactContinueBtn = document.getElementById('contactContinueBtn');
const cancelContactLockBtn = document.getElementById('cancelContactLockBtn');
const confirmContactBtn = document.getElementById('confirmContactBtn');
const complaintForm = document.getElementById('complaintForm');

let pendingBookUrl = '';
let pendingBookTitle = '';
let pendingBookId = null;
let continueTimer = null;
let isLocked = false;
let lockedBooks = {}; // { [bookId]: true }
let globalLocks = {}; // { [bookId]: { lockedBy, lockedByName } }
let pendingPaymentCard = null;
let selectedPaymentMethod = 'card';

// Configuration
const EXCHANGE_RATE = 12; // 1 USD = 12 GHS

// Book pricing data
const books = [
    { selector: '.result', usdPrice: 12.00 },
    { selector: '.result2', usdPrice: 10.00 },
    { selector: '.result3', usdPrice: 15.50 },
    { selector: '.price', usdPrice: 13.00 },
    { selector: '.result5', usdPrice: 11.99 }
];

/**
 * Updates book prices based on selected currency
 */
function updatePrices() {
    if (!ghanaRadio || !americaRadio) {
        console.warn('Currency radio buttons not found');
        return;
    }

    books.forEach(book => {
        const element = document.querySelector(book.selector);
        if (!element) {
            console.warn(`Element with selector ${book.selector} not found`);
            return;
        }

        if (ghanaRadio.checked) {
            // Convert to Ghana Cedis
            const ghsPrice = (book.usdPrice * EXCHANGE_RATE).toFixed(2);
            element.textContent = `GH₵ ${ghsPrice}`;
        } else {
            // Show USD
            element.textContent = `$${book.usdPrice.toFixed(2)}`;
        }
    });
}

/**
 * Toggles the form overlay visibility
 */
function toggleForm() {
    if (!overlay) {
        console.error('Form overlay element not found');
        return;
    }

    const isVisible = overlay.style.display === 'flex';
    overlay.style.display = isVisible ? 'none' : 'flex';
}

function showReadPrompt(bookUrl, bookTitle) {
    pendingBookUrl = bookUrl;
    pendingBookTitle = bookTitle || 'Book Reader';
    if (!readPromptOverlay) {
        console.error('Read prompt overlay not found');
        return;
    }
    readPromptOverlay.classList.remove('hidden');
}

function hideReadPrompt() {
    if (readPromptOverlay) {
        readPromptOverlay.classList.add('hidden');
    }
}

function showContinuePrompt() {
    if (continuePromptOverlay) {
        continuePromptOverlay.classList.remove('hidden');
    }
}

function hideContinuePrompt() {
    if (continuePromptOverlay) {
        continuePromptOverlay.classList.add('hidden');
    }
}

function showContactLockPrompt() {
    if (contactLockOverlay) {
        contactLockOverlay.classList.remove('hidden');
    }
}

function hideContactLockPrompt() {
    if (contactLockOverlay) {
        contactLockOverlay.classList.add('hidden');
    }
}

async function openReader(bookId, title) {
    if (!readerModal || !readerFrame || !readerTitle) {
        console.error('Reader modal elements not found');
        return;
    }

    if (!authToken) {
        toggleForm();
        alert('Please log in before opening this book.');
        return;
    }

    try {
        const response = await fetch(`${window.API_BASE}/api/access/${encodeURIComponent(bookId)}`, {
            headers: { Authorization: `Bearer ${authToken}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to open book');

        readerTitle.textContent = title || 'Reading Now';
        readerFrame.src = `${window.API_BASE}/api/books/${encodeURIComponent(bookId)}/pdf?accessToken=${encodeURIComponent(data.accessToken)}#toolbar=0&navpanes=0`;
        readerModal.classList.remove('hidden');
    } catch (error) {
        alert(error.message);
    }
}

function openPaymentModal(card) {
    if (!card) return;
    pendingPaymentCard = card;
    const title = card.querySelector('h3')?.textContent || 'Book';
    const price = card.querySelector('p')?.textContent || card.dataset.price || '$0.00';
    const paymentBookTitle = document.getElementById('paymentBookTitle');
    const paymentBookPrice = document.getElementById('paymentBookPrice');
    const paymentModal = document.getElementById('paymentModal');

    if (paymentBookTitle) paymentBookTitle.textContent = title;
    if (paymentBookPrice) paymentBookPrice.textContent = price;
    if (paymentModal) paymentModal.classList.remove('hidden');
}

function closePaymentModal() {
    const paymentModal = document.getElementById('paymentModal');
    if (paymentModal) paymentModal.classList.add('hidden');
    pendingPaymentCard = null;
}

async function startPurchase(card, paymentMethod = selectedPaymentMethod) {
    if (!authToken) { closePaymentModal(); toggleForm(); return; }
    if (!card) return;
    try {
        const response = await fetch(`${window.API_BASE}/api/payments/initialize`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
            body: JSON.stringify({ bookId: card.dataset.bookId, paymentMethod })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to start payment');
        closePaymentModal();
        window.location.href = data.authorizationUrl;
    } catch (error) { alert(error.message); }
}

async function verifyReturnedPayment() {
    const reference = new URLSearchParams(window.location.search).get('reference');
    if (!reference || !authToken) return;
    try {
        const response = await fetch(`${window.API_BASE}/api/payments/${encodeURIComponent(reference)}/verify`, { headers: { Authorization: `Bearer ${authToken}` } });
        const data = await response.json();
        if (response.ok && data.message) alert(`Payment successful. ${data.message}`);
        window.history.replaceState({}, document.title, window.location.pathname);
    } catch (error) { console.error('Payment verification failed', error); }
}

function closeReader() {
    if (readerModal) {
        readerModal.classList.add('hidden');
    }

    if (readerFrame) {
        readerFrame.src = '';
    }

    clearTimeout(continueTimer);
}

// Persistence helpers
function persistLockedBooks() {
    try {
        localStorage.setItem('lockedBooks', JSON.stringify(lockedBooks));
    } catch (e) {
        console.error('Failed to persist locked books', e);
    }
}

function loadLockedBooks() {
    try {
        const raw = localStorage.getItem('lockedBooks');
        if (raw) lockedBooks = JSON.parse(raw) || {};
    } catch (e) {
        console.error('Failed to load locked books', e);
    }
}

function updateLockedUI() {
    document.querySelectorAll('.book-card').forEach(card => {
        const id = card.dataset.bookId;
        const lock = globalLocks[id];
        if (lock && lock.lockedBy) {
            // locked by someone
            card.classList.add('locked');
            const btn = card.querySelector('.download-btn');
            if (btn) {
                // if locked by current user, allow access; otherwise disable
                if (currentUser && lock.lockedBy === currentUser.id) {
                    btn.style.pointerEvents = '';
                    btn.style.opacity = '1';
                } else {
                    btn.style.pointerEvents = 'none';
                    btn.style.opacity = '0.6';
                }
            }
        } else {
            card.classList.remove('locked');
            const btn = card.querySelector('.download-btn');
            if (btn) {
                btn.style.pointerEvents = '';
                btn.style.opacity = '';
            }
        }
    });
}

function loadGlobalLocks() {
    return fetch(`${window.API_BASE}/api/locks`).then(r => r.json()).then(data => {
        const locks = data.locks || [];
        globalLocks = {};
        locks.forEach(l => { globalLocks[l.bookId] = { lockedBy: l.lockedBy, lockedByName: l.lockedByName }; });
        updateLockedUI();
    }).catch(() => {
        // ignore errors; keep local behavior
    });
}

function lockBookServer(bookId) {
    if (!authToken) return Promise.resolve();
    return fetch(`${window.API_BASE}/api/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + authToken },
        body: JSON.stringify({ bookId })
    }).then(r => r.json()).then(() => loadGlobalLocks()).catch(err => console.error('Failed to lock book', err));
}

// --- Simple client-side authentication (device-level) ---
let currentUser = null;
let authToken = null;
let authMode = 'signup'; // or 'login'

function persistUser(user) {
    try {
        localStorage.setItem('bookAppUser', JSON.stringify(user));
    } catch (e) {
        console.error('Failed to persist user', e);
    }
}

function loadUser() {
    try {
        // Try server token first
        authToken = localStorage.getItem('authToken');
        if (authToken) {
            // verify with server
            return fetch(`${window.API_BASE}/api/me`, {
                headers: { 'Authorization': 'Bearer ' + authToken }
            }).then(res => {
                if (!res.ok) throw new Error('token invalid');
                return res.json();
            }).then(data => {
                currentUser = data.user;
            }).catch(() => {
                // fallback to local user
                const raw = localStorage.getItem('bookAppUser');
                if (raw) currentUser = JSON.parse(raw);
            });
        } else {
            const raw = localStorage.getItem('bookAppUser');
            if (raw) currentUser = JSON.parse(raw);
            return Promise.resolve();
        }
    } catch (e) {
        console.error('Failed to load user', e);
        return Promise.resolve();
    }
}

function setUserUI() {
    const userGreeting = document.getElementById('userGreeting');
    const logoutBtn = document.getElementById('logoutBtn');
    const getStartedBtn = document.getElementById('getStartedBtn');
    if (currentUser && userGreeting && logoutBtn) {
        userGreeting.textContent = `Hello, ${currentUser.name}`;
        userGreeting.style.display = 'inline-block';
        logoutBtn.style.display = 'inline-block';
        if (getStartedBtn) getStartedBtn.style.display = 'none';
    } else if (userGreeting && logoutBtn) {
        userGreeting.style.display = 'none';
        logoutBtn.style.display = 'none';
        if (getStartedBtn) getStartedBtn.style.display = 'inline-block';
    }
}

function logout() {
    currentUser = null;
    try { localStorage.removeItem('bookAppUser'); } catch (e) {}
    try { localStorage.removeItem('authToken'); authToken = null; } catch (e) {}
    setUserUI();
    // show signup overlay so user can sign up again
    if (overlay) overlay.style.display = 'flex';
}

/**
 * Handles form submission
 * @param {Event} e - The submit event
 */
function handleFormSubmit(e) {
    e.preventDefault();

    // Basic form validation
    const requiredFields = form.querySelectorAll('input[required], textarea[required]');
    let isValid = true;

    requiredFields.forEach(field => {
        if (!field.value.trim()) {
            field.style.borderColor = '#e74c3c';
            isValid = false;
        } else {
            field.style.borderColor = '#2ecc71';
        }
    });

    if (!isValid) {
        alert('Please fill in all required fields.');
        return;
    }

    // Here you would typically send the form data to a server
    console.log('Form submitted successfully');

    // Hide the overlay
    overlay.style.display = 'none';
    // Call server signup/login depending on authMode
    const name = document.getElementById('name')?.value || '';
    const email = document.getElementById('email')?.value || '';
    const phone = document.getElementById('phone')?.value || '';
    const address = document.getElementById('address')?.value || '';
    const password = document.getElementById('password')?.value || '';

    const payload = authMode === 'signup' ? { name, email, phone, address, password } : { email, password };
    const endpoint = authMode === 'signup' ? `${window.API_BASE}/api/signup` : `${window.API_BASE}/api/login`;

    fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }).then(res => res.json()).then(data => {
        if (data.error) {
            alert(data.error);
            if (overlay) overlay.style.display = 'flex';
            return;
        }
        try { if (data.token) { localStorage.setItem('authToken', data.token); authToken = data.token; } } catch (e) {}
        currentUser = data.user || { name, email };
        persistUser(currentUser);
        setUserUI();
    }).catch(err => {
        console.error('Auth request failed', err);
        // fallback to client-side persistence
        const user = { name, email, phone, address, createdAt: new Date().toISOString() };
        currentUser = user;
        persistUser(user);
        setUserUI();
    });

    // Reset form
    form.reset();

    // Reset border colors
    requiredFields.forEach(field => {
        field.style.borderColor = '';
    });
}

/**
 * Initializes the application
 */
function init() {
    if (overlay) {
        overlay.style.display = 'none';
    }

    // Set up event listeners
    if (ghanaRadio && americaRadio) {
        ghanaRadio.addEventListener('change', updatePrices);
        americaRadio.addEventListener('change', updatePrices);
    }

    if (form) {
        form.addEventListener('submit', handleFormSubmit);
    }

    if (complaintForm) {
        complaintForm.addEventListener('submit', event => {
            event.preventDefault();
            const complaint = new FormData(complaintForm);
            const subject = `[Dakens Books Complaint] ${complaint.get('subject').trim()}`;
            const body = [
                `Name: ${complaint.get('name').trim()}`,
                `Email: ${complaint.get('email').trim()}`,
                '',
                'Complaint:',
                complaint.get('message').trim()
            ].join('\n');
            const gmailUrl = new URL('https://mail.google.com/mail/');
            gmailUrl.search = new URLSearchParams({
                view: 'cm',
                fs: '1',
                to: 'mahamalighting@gmail.com',
                su: subject,
                body
            }).toString();

            window.open(gmailUrl.toString(), '_blank', 'noopener,noreferrer');
            const status = document.getElementById('complaintStatus');
            if (status) {
                status.textContent = 'A Gmail draft is ready. Review it and press Send to submit your complaint.';
            }
        });
    }

    const menuToggle = document.getElementById('menuToggle');
    const navMenu = document.getElementById('navMenu');
    if (menuToggle && navMenu) {
        menuToggle.addEventListener('click', () => {
            const open = navMenu.classList.toggle('open');
            menuToggle.setAttribute('aria-expanded', String(open));
        });
        navMenu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
            navMenu.classList.remove('open');
            menuToggle.setAttribute('aria-expanded', 'false');
        }));
    }

    if (cancelReadBtn) {
        cancelReadBtn.addEventListener('click', hideReadPrompt);
    }

    if (closeReaderBtn) {
        closeReaderBtn.addEventListener('click', closeReader);
    }

    if (contactContinueBtn) {
        contactContinueBtn.addEventListener('click', () => {
            hideContinuePrompt();
            showContactLockPrompt();
        });
    }

    if (cancelContactLockBtn) {
        cancelContactLockBtn.addEventListener('click', hideContactLockPrompt);
    }

    if (confirmContactBtn) {
        // Do not unlock books via the UI; just hide the prompt
        confirmContactBtn.addEventListener('click', () => {
            hideContactLockPrompt();
        });
    }

    const paymentModal = document.getElementById('paymentModal');
    const closePaymentModalBtn = document.getElementById('closePaymentModalBtn');
    const cancelPaymentBtn = document.getElementById('cancelPaymentBtn');
    const confirmPaymentBtn = document.getElementById('confirmPaymentBtn');

    if (closePaymentModalBtn) {
        closePaymentModalBtn.addEventListener('click', closePaymentModal);
    }

    if (cancelPaymentBtn) {
        cancelPaymentBtn.addEventListener('click', closePaymentModal);
    }

    if (confirmPaymentBtn) {
        confirmPaymentBtn.addEventListener('click', () => startPurchase(pendingPaymentCard, selectedPaymentMethod));
    }

    document.querySelectorAll('.payment-option').forEach(button => {
        button.addEventListener('click', () => {
            selectedPaymentMethod = button.dataset.payment || 'card';
            document.querySelectorAll('.payment-option').forEach(option => option.classList.toggle('selected', option === button));
        });
    });

    if (paymentModal) {
        paymentModal.addEventListener('click', (event) => {
            if (event.target === paymentModal) {
                closePaymentModal();
            }
        });
    }

    const readButtons = document.querySelectorAll('.download-btn');
    if (readButtons.length) {
        readButtons.forEach(button => {
            button.addEventListener('click', event => {
                event.preventDefault();

                const card = button.closest('.book-card');
                const bookId = card ? card.dataset.bookId : null;

                // If this specific book is locked by someone else, show contact prompt
                const gLock = globalLocks[bookId];
                if (bookId && gLock && gLock.lockedBy && (!currentUser || gLock.lockedBy !== currentUser.id)) {
                    showContactLockPrompt();
                    return;
                }
                // Fallback to local device lock
                if (bookId && lockedBooks[bookId]) {
                    showContactLockPrompt();
                    return;
                }

                const title = card ? card.querySelector('h3')?.textContent : 'Book Reader';
                pendingBookId = bookId;
                openReader(bookId, title);
            });
        });
    }

    document.querySelectorAll('.purchase-btn').forEach(button => {
        button.addEventListener('click', () => {
            const card = button.closest('.book-card');
            const purchaseUrl = card?.dataset.purchaseUrl;

            if (purchaseUrl) {
                window.open(purchaseUrl, '_blank', 'noopener,noreferrer');
                return;
            }

            openPaymentModal(card);
        });
    });

    // Show overlay after page load
    // Load user (may call server) then set UI and decide whether to show overlay
    loadUser().then(() => {
        setUserUI();
        verifyReturnedPayment();
        if (!currentUser && overlay) {
            setTimeout(() => {
                overlay.style.display = 'flex';
            }, 2000);
        }
        loadGlobalLocks();
    });

    // Hook up get started and logout buttons
    const getStartedBtn = document.getElementById('getStartedBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    if (getStartedBtn) getStartedBtn.addEventListener('click', toggleForm);
    if (logoutBtn) logoutBtn.addEventListener('click', logout);

    // Auth mode toggle
    const toggleLink = document.getElementById('toggleAuthMode');
    const authSubmitBtn = document.getElementById('authSubmitBtn');
    const formTitle = document.querySelector('#formOverlay h2');
    if (toggleLink) {
        toggleLink.addEventListener('click', (ev) => {
            ev.preventDefault();
            authMode = authMode === 'signup' ? 'login' : 'signup';
            if (authMode === 'login') {
                authSubmitBtn.textContent = 'Login';
                if (formTitle) formTitle.textContent = 'Login';
                toggleLink.textContent = 'Sign up';
            } else {
                authSubmitBtn.textContent = 'Sign Up';
                if (formTitle) formTitle.textContent = 'Sign Up';
                toggleLink.textContent = 'Login';
            }
        });
    }

    // Initialize prices
    updatePrices();

    // Load persisted locks and update UI
    loadLockedBooks();
    updateLockedUI();

    // Initialize Typed.js
    if (typeof Typed !== 'undefined') {
        new Typed('.auto-typed', {
            strings: ['Great books', 'Divine reads', 'Vocabulary building'],
            typeSpeed: 100,
            backSpeed: 100,
            loop: true,
            showCursor: true,
            cursorChar: '|'
        });
    } else {
        console.warn('Typed.js library not loaded');
    }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', init);
