import dotenv from 'dotenv';
dotenv.config();

import crypto from 'crypto';
import db from './models/db.js';
import logger from './utils/logger.js';
import pinoHttp from 'pino-http';
import rateLimit from 'express-rate-limit';

// Startup Environment Variable Validation
const requiredEnvVars = [
  'DATABASE_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'SUPABASE_URL',
  'CLIENT_URL'
];

const missingEnvVars = requiredEnvVars.filter((varName) => !process.env[varName]);
if (!process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SERVICE_KEY) {
  missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY)');
}

if (missingEnvVars.length > 0) {
  console.error('❌ FATAL: Missing required environment variables:');
  missingEnvVars.forEach((varName) => console.error(`   - ${varName}`));
  console.error('Please configure these variables in your environment or .env file before starting the application.');
  process.exit(1);
}

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

// Import central error handler
import { errorHandler } from './middleware/errorHandler.js';
import { cleanupExpiredRefreshTokens } from './controllers/authController.js';

// Import all routes
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import salesRoutes from './routes/salesRoutes.js';
import purchaseRoutes from './routes/purchaseRoutes.js';
import storeRoutes from './routes/storeRoutes.js';
import productionRoutes from './routes/productionRoutes.js';
import maintenanceRoutes from './routes/maintenanceRoutes.js';
import qaRoutes from './routes/qaRoutes.js';
import qcRoutes from './routes/qcRoutes.js';
import dispatchRoutes from './routes/dispatchRoutes.js';
import hrRoutes from './routes/hrRoutes.js';
import designRoutes from './routes/designRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';

const app = express();

// Set security HTTP headers with Content Security Policy
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: ["'self'", "https:"],
        fontSrc: ["'self'", "https:", "data:"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: []
      }
    }
  })
);

// Trust proxy configuration (1 in production by default, false in development)
const trustProxyEnv = process.env.TRUST_PROXY;
const trustProxyValue =
  trustProxyEnv !== undefined
    ? trustProxyEnv === 'true'
      ? 1
      : trustProxyEnv === 'false'
        ? false
        : Number.isNaN(Number(trustProxyEnv))
          ? trustProxyEnv
          : Number(trustProxyEnv)
    : process.env.NODE_ENV === 'production'
      ? 1
      : false;
app.set('trust proxy', trustProxyValue);

// Request ID & structured HTTP logging
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const existingId = req.headers['x-request-id'];
      const id = existingId && typeof existingId === 'string' ? existingId : crypto.randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    }
  })
);

// Enable CORS
const corsOptions = {
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true
};
app.use(cors(corsOptions));

// Parse incoming JSON, URL-encoded requests, and cookies
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// General API rate limiter: 300 requests per 15 min per IP
const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', generalApiLimiter);

// Health & readiness check routes (never expose err.message)
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(500).json({ status: 'error' });
  }
});

app.get('/ready', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(500).json({ status: 'error' });
  }
});

// Mount API Routes
app.use('/api/auth', authRoutes);
app.use('/api', userRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/purchase', purchaseRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/production', productionRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/qa', qaRoutes);
app.use('/api/qc', qcRoutes);
app.use('/api/dispatch', dispatchRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/design', designRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingsRoutes);

// Base route for server status verification
app.get('/', (req, res) => {
  res.status(200).json({ success: true, message: 'ERP Backend API Server is running.' });
});

// Catch-all 404 Route Handler
app.use((req, res, next) => {
  const err = new Error('API Endpoint Not Found');
  err.name = 'NotFoundError';
  err.statusCode = 404;
  next(err);
});

// Global Error Handler Middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

let server = null;
if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    logger.info({ port: PORT }, 'Server running');
    cleanupExpiredRefreshTokens();
    setInterval(cleanupExpiredRefreshTokens, 24 * 60 * 60 * 1000).unref();
  });
}

const shutdown = (signal) => {
  logger.info({ signal }, 'Received shutdown signal, closing server gracefully');
  if (!server) {
    db.pool.end().finally(() => process.exit(0));
    return;
  }
  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    try {
      await db.pool.end();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      logger.error({ err: err.message }, 'Error closing database pool');
      process.exit(1);
    }
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason instanceof Error ? reason.message : String(reason) }, 'Unhandled Rejection');
  if (typeof logger.flush === 'function') logger.flush();
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'Uncaught Exception');
  if (typeof logger.flush === 'function') logger.flush();
  process.exit(1);
});

export default app;
