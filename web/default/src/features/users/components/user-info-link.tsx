import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { UserInfoDialog } from '@/features/usage-logs/components/dialogs/user-info-dialog'

export function UserInfoLink(props: {
  userId: number
  children: ReactNode
  title?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (props.userId <= 0) return props.children
  return (
    <>
      <button
        type='button'
        className='cursor-pointer text-left text-blue-600 underline-offset-4 hover:underline dark:text-blue-400'
        title={props.title || t('User Information')}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
      >
        {props.children}
      </button>
      {open && (
        <UserInfoDialog
          key={props.userId}
          userId={props.userId}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  )
}
