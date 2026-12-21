const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const validateUuidParam = (req, res, next, val) => {
  if (!UUID_REGEX.test(String(val))) {
    return res.status(400).json({ success: false, message: 'Invalid id' });
  }
  next();
};

const UUID_PARAM_NAMES = ['id', 'itemId', 'woId', 'soId', 'empId', 'work_order_id'];

/**
 * Register router.param UUID validation for all standard ID parameter names
 * @param {import('express').Router} router
 */
export const registerUuidParams = (router) => {
  for (const paramName of UUID_PARAM_NAMES) {
    router.param(paramName, validateUuidParam);
  }
};

export default { validateUuidParam, registerUuidParams };
