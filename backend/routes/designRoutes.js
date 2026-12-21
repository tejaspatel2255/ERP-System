import express from 'express';
import { verifyToken } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { createUpload } from '../middleware/upload.js';
import {
  getDesignFiles,
  uploadDesignFile,
  getDesignFileById,
  uploadNewVersion,
  getDesignTasks,
  createDesignTask,
  updateDesignTask,
  updateDesignTaskStatus,
  getPendingReviews,
  submitReview
} from '../controllers/designController.js';

import { registerUuidParams } from '../middleware/validateUuid.js';

const router = express.Router();
registerUuidParams(router);

const uploadDesign = createUpload({ maxSizeMB: 20, allowDwg: true });

router.use(verifyToken);

const requireDesignReviewPermission = (req, res, next) => {
  const { roles = [], permissions = [] } = req.user || {};

  if (roles.includes('Admin')) {
    return next();
  }

  const canReview = permissions.some(
    (perm) =>
      perm.module_name === 'design' &&
      perm.action === 'review'
  );

  if (!canReview) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden. You do not have permission to review design files.'
    });
  }

  return next();
};

// Files
router.get('/files', requirePermission('design', 'view'), getDesignFiles);
router.post('/files', requirePermission('design', 'create'), uploadDesign.single('file'), uploadDesignFile);
router.get('/files/:id', requirePermission('design', 'view'), getDesignFileById);
router.post('/files/:id/versions', requirePermission('design', 'create'), uploadDesign.single('file'), uploadNewVersion);

// Tasks
router.get('/tasks', requirePermission('design', 'view'), getDesignTasks);
router.post('/tasks', requirePermission('design', 'create'), createDesignTask);
router.put('/tasks/:id', requirePermission('design', 'edit'), updateDesignTask);
router.patch('/tasks/:id/status', requirePermission('design', 'edit'), updateDesignTaskStatus);

// Reviews
router.get('/reviews', requirePermission('design', 'view'), getPendingReviews);
router.post('/files/:id/reviews', requireDesignReviewPermission, submitReview);

export default router;
