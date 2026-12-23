import express from 'express';
import cors from 'cors';
import { config } from './config/index.js';
import { ensureDbInitialized, initNeonDatabase } from './config/db.js';
import { requireAuth, requireRole } from './config/auth.js';
import authRoutes from './features/auth/routes/authRoutes.js';
import { createCustomerController, getCustomersController } from './features/auth/controllers/authController.js';
import orderRoutes from './features/orders/routes/orderRoutes.js';
import productRoutes from './features/products/routes/productRoutes.js';
import inventoryRoutes from './features/inventory/routes/inventoryRoutes.js';
import attendanceRoutes from './features/attendance/routes/attendanceRoutes.js';
import reportsRoutes from './features/reports/routes/reportsRoutes.js';
import categoryRoutes from './features/categories/routes/categoryRoutes.js';
import colorRoutes from './features/categories/routes/colorRoutes.js';
import sizeRoutes from './features/categories/routes/sizeRoutes.js';
import patternRoutes from './features/categories/routes/patternRoutes.js';
import settingsRoutes from './features/settings/routes/settingsRoutes.js';
import comboRoutes from './features/combos/routes/comboRoutes.js';
import paymentRoutes from './features/payments/routes/paymentRoutes.js';
import { razorpayWebhookController } from './features/payments/controllers/paymentController.js';

const app = express();

// Restrict CORS to explicit allowlist with credentials; otherwise allow non-credentialed Bearer token requests without reflecting arbitrary origins
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  : null;

if (config.env === 'production' && (!allowedOrigins || allowedOrigins.length === 0)) {
  console.warn('⚠️ CORS_ORIGINS is not set in production; disabling credentialed origin reflection.');
}

app.use(cors(
  allowedOrigins && allowedOrigins.length > 0
    ? {
        origin: (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
          } else {
            callback(new Error('Origin not allowed by CORS'));
          }
        },
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
        credentials: true
      }
    : {
        origin: '*',
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
        credentials: false
      }
));

// Razorpay webhook must be parsed as raw bytes before express.json() so HMAC signature verification sees exact request bytes
app.post(
  `${config.apiPrefix}/payments/webhook`,
  express.raw({ type: 'application/json', limit: '2mb' }),
  async (req, res, next) => {
    await ensureDbInitialized();
    next();
  },
  razorpayWebhookController
);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// 1. Health Check Endpoints (Responds INSTANTLY for Cloud Run Health Probes without waiting on DB)
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'Teepresso Modular Backend API', timestamp: new Date().toISOString() });
});

app.get('/', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'Teepresso Modular Backend API Root', timestamp: new Date().toISOString() });
});

// 2. Ensure DB schema initialization completes before serving API routes
app.use(config.apiPrefix, async (_req, _res, next) => {
  await ensureDbInitialized();
  next();
});

// 3. Register Feature Routes
app.use(`${config.apiPrefix}/auth`, authRoutes);
app.get(`${config.apiPrefix}/customers`, requireAuth, requireRole('admin', 'manager'), getCustomersController);
app.post(`${config.apiPrefix}/customers`, requireAuth, requireRole('admin', 'manager'), createCustomerController);
app.use(`${config.apiPrefix}/orders`, orderRoutes);
app.use(`${config.apiPrefix}/products`, productRoutes);
app.use(`${config.apiPrefix}/inventory`, inventoryRoutes);
app.use(`${config.apiPrefix}/attendance`, attendanceRoutes);
app.use(`${config.apiPrefix}/reports`, reportsRoutes);
app.use(`${config.apiPrefix}/categories`, categoryRoutes);
app.use(`${config.apiPrefix}/colors`, colorRoutes);
app.use(`${config.apiPrefix}/sizes`, sizeRoutes);
app.use(`${config.apiPrefix}/patterns`, patternRoutes);
app.use(`${config.apiPrefix}/settings`, settingsRoutes);
app.use(`${config.apiPrefix}/combos`, comboRoutes);
app.use(`${config.apiPrefix}/payments`, paymentRoutes);

// 4. Start Server IMMEDIATELY on process.env.PORT
const startServer = (portToTry: number) => {
  const srv = app.listen(portToTry, () => {
    console.log(`🚀 Teepresso Backend API listening on port ${portToTry}`);
    initNeonDatabase().catch((err) => console.error('Background DB initialization error:', err));
  });

  srv.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      if (config.env !== 'production' && process.env.ALLOW_PORT_HOP === 'true') {
        const nextPort = Number(portToTry) + 1;
        console.warn(`⚠️ Port ${portToTry} is currently busy or reserved. Automatically trying port ${nextPort}...`);
        startServer(nextPort);
      } else {
        console.error(`❌ Port ${portToTry} is already in use. Exiting.`);
        process.exit(1);
      }
    } else {
      console.error('Server error:', err);
      process.exit(1);
    }
  });

  return srv;
};

if (process.env.DISABLE_AUTO_LISTEN !== 'true') {
  startServer(Number(config.port));
}

export default app;
