/**
 * Parse pagination query parameters safely
 * @param {import('express').Request} req
 * @param {{ defaultLimit?: number, maxLimit?: number }} options
 * @returns {{ page: number, limit: number, offset: number }}
 */
export const parsePagination = (req, { defaultLimit = 25, maxLimit = 100 } = {}) => {
  const rawPage = parseInt(req.query?.page, 10);
  const rawLimit = parseInt(req.query?.limit, 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1
    ? Math.min(rawLimit, maxLimit)
    : defaultLimit;
  const offset = (page - 1) * limit;

  return { page, limit, offset };
};

export default { parsePagination };
