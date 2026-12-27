import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import {
  amount,
  useOrganizationAction,
  type Organization,
} from '../organizations'

export function OrganizationEditor(props: {
  org?: Organization
  onCreated?: (id: number) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const save = useOrganizationAction()
  const title = props.org ? t('Rename organization') : t('New organization')
  return (
    <>
      <Button
        type='button'
        variant={props.org ? 'ghost' : 'outline'}
        size='sm'
        onClick={() => {
          setName(props.org?.name ?? '')
          setOpen(true)
        }}
      >
        {props.org ? t('Rename') : title}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        contentHeight='auto'
        description={t(
          'For reporting only. Anyone with the code can redeem it.'
        )}
      >
        <form
          className='flex gap-2'
          onSubmit={(event) => {
            event.stopPropagation()
            event.preventDefault()
            if (!name.trim() || save.isPending) return
            save.mutate(
              { type: 'save', name, id: props.org?.id },
              {
                onSuccess: (org) => {
                  if (org) props.onCreated?.(org.id)
                  setOpen(false)
                },
              }
            )
          }}
        >
          <Input
            autoFocus
            required
            maxLength={80}
            placeholder={t('Organization name')}
            aria-label={t('Organization name')}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            disabled={
              save.isPending || !name.trim() || name.trim() === props.org?.name
            }
            type='submit'
          >
            {t('Save')}
          </Button>
        </form>
      </Dialog>
    </>
  )
}

export function RevokeCodes(props: {
  id: number
  count: number
  quota: number
  ids?: number[]
  name: string
  onSuccess?: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const revoke = useOrganizationAction()
  const title = props.ids ? t('Void selected') : t('Void unused codes')
  return (
    <>
      <Button
        size='sm'
        variant='outline'
        className='text-destructive'
        disabled={!props.count}
        onClick={() => setOpen(true)}
      >
        {title}
      </Button>
      <ConfirmDialog
        destructive
        open={open}
        onOpenChange={setOpen}
        title={title}
        confirmText={t('Confirm')}
        isLoading={revoke.isPending}
        desc={t(
          'Void {{count}} unredeemed codes for {{name}} ({{amount}})? Redeemed credit will not change.',
          { count: props.count, name: props.name, amount: amount(props.quota) }
        )}
        handleConfirm={() =>
          revoke.mutate(
            {
              type: 'revoke',
              id: props.id,
              count: props.count,
              amount: props.quota,
              ids: props.ids,
            },
            {
              onSuccess: () => {
                setOpen(false)
                props.onSuccess?.()
              },
            }
          )
        }
      />
    </>
  )
}
