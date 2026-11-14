const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');

/**
 * Scaffold encounter routes aligned to future M4 schema/contracts.
 * Encounters table is not part of M2 migration yet; endpoints return not_implemented/placeholder-safe responses
 * with consistent auth/scope/audit behavior until FHR-036/037.
 */
router.use(authContext({ required: false }));

router.get('/patient/:patientId', requireFamilyScope, audit('encounter.list', 'encounter'), async (req, res) => {
  res.status(501).json({
    error: { code: 'not_implemented', message: 'Encounter storage/API not implemented yet (planned FHR-036/037)' },
    meta: { familyId: req.familyId, patientId: req.params.patientId }
  });
});

router.get('/:id', requireFamilyScope, audit('encounter.read', 'encounter'), async (req, res) => {
  res.status(501).json({
    error: { code: 'not_implemented', message: 'Encounter storage/API not implemented yet (planned FHR-036/037)' },
    meta: { familyId: req.familyId, encounterId: req.params.id }
  });
});

router.post('/', requireFamilyScope, audit('encounter.create', 'encounter'), async (req, res) => {
  res.status(501).json({
    error: { code: 'not_implemented', message: 'Encounter storage/API not implemented yet (planned FHR-036/037)' },
    meta: { familyId: req.familyId }
  });
});

module.exports = router;
