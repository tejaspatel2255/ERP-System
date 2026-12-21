import crypto from 'crypto';

const COMMON_PASSWORDS = new Set([
  '123456',
  '123456789',
  '12345678',
  'password',
  'qwerty',
  '1234567',
  '111111',
  '123123',
  '1234567890',
  '12345',
  '000000',
  'admin123',
  'welcome123',
  'welcome@123',
  'admin@123',
  'password1',
  'qwerty123',
  'abc123',
  'letmein',
  'iloveyou'
]);

/**
 * Validate password against security policy:
 * - Minimum 10 characters
 * - At least one letter
 * - At least one digit
 * - Not in the 20 most common passwords
 * @param {string} password
 * @returns {{ valid: boolean, message?: string }}
 */
export const validatePasswordPolicy = (password) => {
  if (typeof password !== 'string' || password.length < 10) {
    return { valid: false, message: 'Password must be at least 10 characters long.' };
  }
  if (!/[a-zA-Z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one digit.' };
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return { valid: false, message: 'Password is too common. Please choose a stronger password.' };
  }
  return { valid: true };
};

/**
 * Generate a random 16-character temporary password using crypto.randomBytes.
 * Guarantees at least one letter and one digit.
 * @returns {string}
 */
export const generateTempPassword = () => {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(16);
  let pwd = '';
  for (let i = 0; i < 16; i++) {
    pwd += charset[bytes[i] % charset.length];
  }
  // Ensure policy compliance (at least one letter and one digit)
  if (!/[a-zA-Z]/.test(pwd)) {
    pwd = 'A' + pwd.slice(1);
  }
  if (!/[0-9]/.test(pwd)) {
    pwd = pwd.slice(0, 15) + '7';
  }
  return pwd;
};
