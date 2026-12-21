import express from 'express';
import { body } from 'express-validator';
import rateLimit from 'express-rate-limit';
import { login, refresh, logout, me, register, changePassword } from '../controllers/authController.js';
import { verifyToken } from '../middleware/auth.js';

import { registerUuidParams } from '../middleware/validateUuid.js';

const router = express.Router();
registerUuidParams(router);

// Rate limiting for sensitive authentication endpoints (10 attempts / 15 mins in prod)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'production' ? 10 : 1000,
  message: {
    success: false,
    message: 'Too many authentication attempts from this IP. Please try again after 15 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60,
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false
});
// Input validation rules
const loginValidation = [
  body('email')
    .isEmail()
    .withMessage('Must be a valid email address.')
    .normalizeEmail(),
  body('password')
    .notEmpty()
    .withMessage('Password is required.')
];

const registerValidation = [
  body('name')
    .notEmpty()
    .withMessage('Name is required.')
    .trim(),
  body('email')
    .isEmail()
    .withMessage('Must be a valid email address.')
    .normalizeEmail(),
  body('password')
    .isLength({ min: 10 })
    .withMessage('Password must be at least 10 characters long.')
];

const tokenValidation = (req, res, next) => {
  const token = req.cookies?.refreshToken || req.body?.refreshToken;
  if (!token) {
    return res.status(400).json({ success: false, message: 'Refresh token is required.' });
  }
  next();
};

const changePasswordValidation = [
  body('current_password').notEmpty().withMessage('Current password is required.'),
  body('new_password').notEmpty().withMessage('New password is required.')
];

// Auth Routes
router.post('/login', authLimiter, loginValidation, login);
router.post('/register', authLimiter, registerValidation, register);
router.post('/refresh', refreshLimiter, tokenValidation, refresh);
router.post('/logout', refreshLimiter, logout);
router.get('/me', verifyToken, me);
router.post('/change-password', verifyToken, changePasswordValidation, changePassword);

export default router;
