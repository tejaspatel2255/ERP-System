import express from 'express';
import { body } from 'express-validator';
import { verifyToken } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import {
  getUsers,
  getUserById,
  createUser,
  updateUser,
  deactivateUser,
  getUserActivity,
  assignUserRoles,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  setRolePermissions,
  getActivityLogs,
  getPendingUsers,
  approveUser,
  rejectUser
} from '../controllers/userController.js';

import { registerUuidParams } from '../middleware/validateUuid.js';

const router = express.Router();
registerUuidParams(router);

// Input Validations
const createUserValidation = [
  body('name').trim().notEmpty().withMessage('Name is required.'),
  body('email').isEmail().withMessage('Valid email is required.').normalizeEmail(),
  body('password').isLength({ min: 10 }).withMessage('Password must be at least 10 characters.'),
  body('department_id').isUUID('all').withMessage('Valid department ID is required.')
];

const updateUserValidation = [
  body('name').trim().notEmpty().withMessage('Name is required.'),
  body('email').isEmail().withMessage('Valid email is required.').normalizeEmail(),
  body('department_id').isUUID('all').withMessage('Valid department ID is required.'),
  body('is_active').isBoolean().withMessage('is_active must be a boolean.')
];

const createDeptValidation = [
  body('name').trim().notEmpty().withMessage('Department name is required.')
];

const createRoleValidation = [
  body('name').trim().notEmpty().withMessage('Role name is required.')
];

// All routes here require a valid JWT token
router.use(verifyToken);

// User Routes
router.get('/users/pending', requirePermission('auth', 'view'), getPendingUsers);
router.patch('/users/:id/approve', requirePermission('roles', 'edit'), approveUser);
router.delete('/users/:id/reject', requirePermission('auth', 'edit'), rejectUser);

router.get('/users', requirePermission('auth', 'view'), getUsers);
router.post('/users', requirePermission('auth', 'create'), createUserValidation, createUser);
router.get('/users/:id', requirePermission('auth', 'view'), getUserById);
router.put('/users/:id', requirePermission('auth', 'edit'), updateUserValidation, updateUser);
router.delete('/users/:id', requirePermission('auth', 'delete'), deactivateUser);
router.get('/users/:id/activity', requirePermission('auth', 'view'), getUserActivity);
router.post('/users/:id/roles', requirePermission('roles', 'edit'), assignUserRoles);

// Department Routes
router.get('/departments', requirePermission('auth', 'view'), getDepartments);
router.post('/departments', requirePermission('auth', 'create'), createDeptValidation, createDepartment);
router.put('/departments/:id', requirePermission('auth', 'edit'), updateDepartment);
router.delete('/departments/:id', requirePermission('auth', 'delete'), deleteDepartment);

// Role & Permission Routes
router.get('/roles', requirePermission('roles', 'view'), getRoles);
router.post('/roles', requirePermission('roles', 'create'), createRoleValidation, createRole);
router.put('/roles/:id', requirePermission('roles', 'edit'), updateRole);
router.delete('/roles/:id', requirePermission('roles', 'delete'), deleteRole);
router.put('/roles/:id/permissions', requirePermission('roles', 'edit'), setRolePermissions);

// Activity Logs Routes
router.get('/activity-logs', requirePermission('auth', 'view'), getActivityLogs);

export default router;
