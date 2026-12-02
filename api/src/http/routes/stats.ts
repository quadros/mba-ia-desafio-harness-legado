import { Router } from 'express'
import { asyncHandler } from '../errors'
import { requireAuth, requireRole } from '../middlewares/auth'
import { statsService } from '../../services/container'

const router = Router()

router.get(
  '/',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    res.json(await statsService.summary())
  }),
)

export default router
