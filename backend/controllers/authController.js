import crypto from 'crypto';
import bcryptjs from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import db from '../models/db.js';
import { generateTokens } from '../middleware/auth.js';
import { loadUserPermissions } from '../middleware/rbac.js';
import { validatePasswordPolicy } from '../utils/passwordPolicy.js';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Precomputed 12-round bcrypt hash used for constant-time comparison when email is unknown
const DUMMY_PASSWORD_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEeO6v7b0V5b2c5z5h8Z7b9K2x6m3n9y6W2';

const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

if (!JWT_REFRESH_SECRET) {
  throw new Error('JWT_REFRESH_SECRET must be defined in .env');
}

// SameSite=None (+ Secure=true) is required for cross-site cookie delivery when
// the frontend (Vercel) and backend (Render) are on different domains.
// SameSite=Strict would silently drop the cookie on every cross-site fetch,
// breaking token refresh in real browsers even though HttpOnly/Secure are correct.
// In development we use 'lax' so http://localhost still works without HTTPS.
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',       // required for SameSite=None
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days in ms
};

/**
 * Handle user login
 */
export const login = async (req, res, next) => {
  // Check validation results
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { email, password } = req.body;

  try {
    // 1. Fetch user by email
    const userQueryText = `
      SELECT u.id, u.name, u.email, u.password_hash, u.is_active, u.must_change_password, u.department_id, d.name AS department_name
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.email = $1
    `;
    const userResult = await db.query(userQueryText, [email]);
    const user = userResult.rows[0] || null;

    // 2. Always run bcrypt.compare so response and timing do not reveal unknown emails
    const hashToCompare = user ? user.password_hash : DUMMY_PASSWORD_HASH;
    const isPasswordValid = await bcryptjs.compare(password, hashToCompare);

    if (!user || !isPasswordValid) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    // 3. Check if user account is active AFTER password verification
    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_PENDING_APPROVAL',
        message: 'Your account is pending admin approval. An administrator must approve your account and assign a role before you can access the system.'
      });
    }

    // 4. Fetch user roles
    const rolesQueryText = `
      SELECT r.name 
      FROM roles r
      JOIN user_roles ur ON r.id = ur.role_id
      WHERE ur.user_id = $1
    `;
    const rolesResult = await db.query(rolesQueryText, [user.id]);
    const roles = rolesResult.rows.map((r) => r.name);

    // 5. Fetch user permissions
    const permissions = await loadUserPermissions(user.id);

    // 6. Generate access & refresh tokens
    const { accessToken, refreshToken } = generateTokens({
      id: user.id,
      email: user.email,
      name: user.name,
      department_id: user.department_id,
      roles,
      permissions,
      must_change_password: Boolean(user.must_change_password)
    });

    // 7. Store SHA-256 hash of the refresh token in the database (expires in 7 days)
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const tokenHash = hashToken(refreshToken);
    const insertTokenText = `
      INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, $3)
    `;
    await db.query(insertTokenText, [user.id, tokenHash, expiresAt]);

    // 8. Set httpOnly cookie for refresh token
    res.cookie('refreshToken', refreshToken, COOKIE_OPTIONS);

    // 9. Return accessToken and sanitized user info
    return res.status(200).json({
      success: true,
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        department_id: user.department_id,
        department_name: user.department_name,
        must_change_password: Boolean(user.must_change_password),
        roles,
        permissions
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Refresh expired access token
 */
export const refresh = async (req, res, next) => {
  const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  if (!refreshToken) {
    return res.status(400).json({ success: false, message: 'Refresh token is required.' });
  }

  try {
    // 1. Verify token signature
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    } catch (err) {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token.' });
    }

    // 2. Verify token exists in database by hash
    const presentedHash = hashToken(refreshToken);
    const tokenQueryText = `
      SELECT id, user_id, revoked_at, expires_at FROM refresh_tokens
      WHERE token_hash = $1
    `;
    const tokenResult = await db.query(tokenQueryText, [presentedHash]);

    if (tokenResult.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid or revoked refresh token.' });
    }

    const tokenRecord = tokenResult.rows[0];

    // Reuse detection: if a revoked token is presented again, revoke ALL tokens of that user
    if (tokenRecord.revoked_at !== null) {
      await db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [tokenRecord.user_id]
      );
      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
      });
      return res.status(401).json({ success: false, message: 'Refresh token reuse detected. All sessions revoked.' });
    }

    if (new Date(tokenRecord.expires_at) <= new Date()) {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token.' });
    }

    // 3. Fetch latest user details and verify active status
    const userQueryText = `
      SELECT u.id, u.name, u.email, u.is_active, u.must_change_password, u.department_id, d.name AS department_name
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = $1
    `;
    const userResult = await db.query(userQueryText, [tokenRecord.user_id]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = userResult.rows[0];

    if (!user.is_active) {
      return res.status(403).json({ success: false, message: 'User account has been deactivated.' });
    }

    // 4. Fetch latest user roles & permissions
    const rolesQueryText = `
      SELECT r.name 
      FROM roles r
      JOIN user_roles ur ON r.id = ur.role_id
      WHERE ur.user_id = $1
    `;
    const rolesResult = await db.query(rolesQueryText, [user.id]);
    const roles = rolesResult.rows.map((r) => r.name);

    const permissions = await loadUserPermissions(user.id);

    // 5. Rotate refresh token: revoke presented token, issue new pair, store new hash, set cookie
    const tokens = generateTokens({
      id: user.id,
      email: user.email,
      name: user.name,
      department_id: user.department_id,
      roles,
      permissions,
      must_change_password: Boolean(user.must_change_password)
    });

    await db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [tokenRecord.id]);
    const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [user.id, hashToken(tokens.refreshToken), newExpiresAt]
    );

    res.cookie('refreshToken', tokens.refreshToken, COOKIE_OPTIONS);

    return res.status(200).json({
      success: true,
      accessToken: tokens.accessToken
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Revoke refresh token and logout
 */
export const logout = async (req, res, next) => {
  const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  try {
    if (refreshToken) {
      // Revoke the refresh token in DB by hash
      const revokeQueryText = `
        UPDATE refresh_tokens
        SET revoked_at = NOW()
        WHERE token_hash = $1
      `;
      await db.query(revokeQueryText, [hashToken(refreshToken)]);
    }

    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',       // required for SameSite=None
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    });

    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get current authenticated user details
 */
export const me = async (req, res, next) => {
  try {
    const userId = req.user.id;

    // Fetch user details
    const userQueryText = `
      SELECT u.id, u.name, u.email, u.is_active, u.department_id, d.name AS department_name
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = $1
    `;
    const userResult = await db.query(userQueryText, [userId]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = userResult.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_PENDING_APPROVAL',
        message: 'Your account is pending admin approval.'
      });
    }

    // Fetch roles
    const rolesQueryText = `
      SELECT r.name 
      FROM roles r
      JOIN user_roles ur ON r.id = ur.role_id
      WHERE ur.user_id = $1
    `;
    const rolesResult = await db.query(rolesQueryText, [user.id]);
    const roles = rolesResult.rows.map((r) => r.name);

    // Fetch permissions
    const permissions = await loadUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        department_id: user.department_id,
        department_name: user.department_name,
        roles,
        permissions
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Handle user registration
 */
export const register = async (req, res, next) => {
  try {
    // Check validation results
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { name, email, password } = req.body;

    const policy = validatePasswordPolicy(password);
    if (!policy.valid) {
      return res.status(400).json({ success: false, message: policy.message });
    }

    // 1. Check if email already exists
    const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existingUser.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Email already exists.' });
    }

    // 2. Hash password with bcryptjs saltRounds 12
    const hashedPassword = await bcryptjs.hash(password, 12);

    // 3. Insert new user into users table with is_active = false (pending approval)
    const insertUserText = `
      INSERT INTO users (name, email, password_hash, is_active)
      VALUES ($1, $2, $3, false)
      RETURNING id, name, email;
    `;
    const userResult = await db.query(insertUserText, [name, email, hashedPassword]);
    const newUser = userResult.rows[0];

    // 4. Return success message (no tokens, pending approval)
    return res.status(201).json({
      success: true,
      code: 'ACCOUNT_PENDING_APPROVAL',
      message: 'Your account has been created and is pending admin approval. You will be notified once an administrator approves your account.',
      userId: newUser.id,
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    next(error);
  }
};

/**
 * Change password for authenticated user
 * POST /api/auth/change-password
 */
export const changePassword = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { current_password, new_password } = req.body;
  const userId = req.user.id;

  try {
    const userRes = await db.query(`SELECT id, password_hash FROM users WHERE id = $1`, [userId]);
    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const isMatch = await bcryptjs.compare(current_password, userRes.rows[0].password_hash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    const policy = validatePasswordPolicy(new_password);
    if (!policy.valid) {
      return res.status(400).json({ success: false, message: policy.message });
    }

    const newHash = await bcryptjs.hash(new_password, 12);
    await db.query(
      `UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2`,
      [newHash, userId]
    );

    // Revoke ALL refresh tokens of this user
    await db.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully. Please log in again.'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Cleanup refresh tokens expired for more than 7 days
 */
export const cleanupExpiredRefreshTokens = async () => {
  try {
    await db.query(`DELETE FROM refresh_tokens WHERE expires_at < NOW() - INTERVAL '7 days'`);
  } catch (error) {
    console.error('Failed to cleanup expired refresh tokens:', error.message);
  }
};

export default { login, refresh, logout, me, register, changePassword, cleanupExpiredRefreshTokens };

