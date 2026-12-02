# Book App Auth Server

A minimal Node/Express server for authentication used by the frontend.

Setup:

```bash
cd server
npm install
npm start
```

The server exposes:
- `POST /api/signup` { name, email, password, phone, address } => { token, user }
- `POST /api/login` { email, password } => { token, user }
- `GET /api/me` with `Authorization: Bearer <token>` => { user }
- `POST /api/payments/initialize` with `Authorization: Bearer <token>` => Paystack mobile-money checkout
- `POST /api/payments/webhook` => verifies Paystack's signed successful-payment callback
- `GET /api/payments/:reference/verify` with `Authorization: Bearer <token>` => confirms payment and returns the OTP message
- `POST /api/access/verify-otp` with `Authorization: Bearer <token>` => consumes the OTP and returns a short-lived reader token
- `GET /api/books/:bookId/pdf` with `Authorization: Bearer <token>` and `accessToken` => inline protected PDF response

For local setup, configure the gateway secret and a strong JWT secret before starting the server:

```bash
set PAYSTACK_SECRET_KEY=sk_test_your_key
set JWT_SECRET=replace_with_a_long_random_secret
npm start
```

Configure the Paystack webhook URL as `https://your-domain.example/api/payments/webhook`. The mobile-money metadata targets merchant phone `0530480910`; the gateway account must be configured for the applicable Ghana mobile-money channels.

This is a development server storing users in `users.json`. Do not use in production without securing the secret and using a proper database.
