const rbac = require('./rbac');

module.exports = {
  getMembership: rbac.getMembership,
  requireAdminMembership: rbac.requireAdminMembership,
  authDisabled: rbac.authDisabled,
  // Legacy patient access helper removed in favor of rbac.requirePatientAccess; keep a compatible shape if imported elsewhere.
  requirePatientAccess: () => async (req, res, next) => {
    try {
      const patientId = req.params.id || req.params.patientId;
      const access = await rbac.requirePatientAccess(req, patientId, 'clinical:read');
      if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
      next();
    } catch (err) { next(err); }
  },
};
