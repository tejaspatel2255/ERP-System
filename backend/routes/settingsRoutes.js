import express from 'express';
import { verifyToken } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { getSettings, getPublicSettings, updateSettings } from '../controllers/settingsController.js';
import { registerUuidParams } from '../middleware/validateUuid.js';

const router = express.Router();
registerUuidParams(router);

router.use(verifyToken);
router.get('/public', getPublicSettings);
router.get('/', requirePermission('settings', 'view'), getSettings);
router.put('/', requirePermission('settings', 'edit'), updateSettings);

export default router;
