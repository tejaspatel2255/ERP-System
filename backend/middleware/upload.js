import { createClient } from '@supabase/supabase-js';
import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';

// Initialize Supabase Client
let supabase = null;
if (supabaseUrl && supabaseServiceKey) {
  try {
    supabase = createClient(supabaseUrl, supabaseServiceKey);
  } catch (err) {
    console.error('Failed to initialize Supabase Client:', err.message);
  }
}

const storage = multer.memoryStorage();

/**
 * Validate file content using magic bytes against its extension
 * @param {Object} file - Multer file object
 * @param {boolean} allowDwg - Whether .dwg files are permitted
 */
export const validateMagicBytes = (file, allowDwg = false) => {
  if (!file || !file.buffer) {
    const err = new Error('No file provided.');
    err.statusCode = 400;
    throw err;
  }

  const ext = path.extname(file.originalname).toLowerCase();
  const buf = file.buffer;

  let valid = false;
  if (ext === '.pdf') {
    valid = buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
  } else if (ext === '.png') {
    valid = buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  } else if (ext === '.jpg' || ext === '.jpeg') {
    valid = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  } else if (ext === '.dwg' && allowDwg) {
    valid = buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'AC10';
  }

  if (!valid) {
    const err = new Error(`File content does not match the ${ext} extension.`);
    err.statusCode = 400;
    throw err;
  }
};

/**
 * Create a shared multer upload instance with per-route size limit
 */
export const createUpload = ({ maxSizeMB = 5, allowDwg = false } = {}) => {
  const allowedExtensions = allowDwg
    ? ['.pdf', '.jpg', '.jpeg', '.png', '.dwg']
    : ['.pdf', '.jpg', '.jpeg', '.png'];

  const allowedMimeTypes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'application/pdf'
  ];
  if (allowDwg) {
    allowedMimeTypes.push('application/acad', 'application/x-acad', 'application/dwg', 'image/vnd.dwg', 'application/octet-stream');
  }

  const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isValidExt = allowedExtensions.includes(ext);
    const isValidMime = allowedMimeTypes.includes(file.mimetype);

    if (isValidExt && isValidMime) {
      cb(null, true);
    } else {
      const err = new Error(
        allowDwg
          ? 'Invalid file type. Only PDF, PNG, JPG, and DWG files are allowed.'
          : 'Invalid file type. Only JPG, PNG, and PDF files are allowed.'
      );
      err.statusCode = 400;
      cb(err, false);
    }
  };

  return multer({
    storage,
    limits: { fileSize: maxSizeMB * 1024 * 1024 },
    fileFilter
  });
};

// Default multer upload instance (5MB size limit)
export const upload = createUpload({ maxSizeMB: 5, allowDwg: false });

/**
 * Upload a file buffer to a private Supabase Storage Bucket and return the object path
 * @param {string} bucket - Name of the Supabase bucket
 * @param {Object} file - Express multer file object containing buffer and mimetype
 * @param {Object} options - Optional { allowDwg: boolean }
 * @returns {Promise<string>} Object path in the bucket
 */
export const uploadToSupabase = async (bucket, file, { allowDwg = false } = {}) => {
  validateMagicBytes(file, allowDwg);

  // Sanitize filename (letters, digits, dot, dash, underscore only) and prefix with UUID
  const sanitized = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = `${crypto.randomUUID()}-${sanitized}`;

  if (!supabase) {
    const err = new Error('Storage service is not configured.');
    err.statusCode = 502;
    throw err;
  }

  const { error } = await supabase.storage
    .from(bucket)
    .upload(fileName, file.buffer, {
      contentType: file.mimetype,
      upsert: false
    });

  if (error) {
    const err = new Error(`Storage upload failed: ${error.message}`);
    err.statusCode = 502;
    throw err;
  }

  return fileName;
};

/**
 * Generate a 1-hour signed URL for a private Supabase Storage object
 * @param {string} bucket - Name of the Supabase bucket
 * @param {string} objectPath - Stored object path
 * @param {number} expiresIn - Expiration in seconds (default 3600 = 1 hour)
 * @returns {Promise<string|null>}
 */
export const getSignedUrl = async (bucket, objectPath, expiresIn = 3600) => {
  if (!objectPath) return null;
  if (objectPath.startsWith('http://') || objectPath.startsWith('https://')) {
    return objectPath;
  }
  if (!supabase) {
    return objectPath;
  }

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, expiresIn);

  if (error) {
    const err = new Error(`Failed to generate signed URL: ${error.message}`);
    err.statusCode = 502;
    throw err;
  }

  return data?.signedUrl || null;
};

export default { upload, createUpload, validateMagicBytes, uploadToSupabase, getSignedUrl };
