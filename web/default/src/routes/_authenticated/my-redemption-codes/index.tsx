import { createFileRoute } from '@tanstack/react-router'

import { MyRedemptionCodes } from '@/features/redemption-codes/my-redemption-codes'

export const Route = createFileRoute('/_authenticated/my-redemption-codes/')({
  component: MyRedemptionCodes,
})
