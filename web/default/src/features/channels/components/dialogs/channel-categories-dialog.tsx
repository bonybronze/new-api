import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import {
  deleteChannelCategory,
  getChannelCategories,
  saveChannelCategory,
} from '../../api'
import { channelsQueryKeys } from '../../lib'

export function ChannelCategoriesDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [sort, setSort] = useState(0)
  const query = useQuery({
    queryKey: ['channel-categories'],
    queryFn: getChannelCategories,
    enabled: open,
  })
  const refresh = () => {
    client.invalidateQueries({ queryKey: ['channel-categories'] })
    client.invalidateQueries({ queryKey: channelsQueryKeys.lists() })
  }
  const save = useMutation({
    mutationFn: saveChannelCategory,
    onSuccess: () => {
      setName('')
      setEditing(null)
      refresh()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const remove = useMutation({
    mutationFn: deleteChannelCategory,
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('Manage channel categories')}
      description={t(
        'Categories organize channels in this page only; they do not affect routing or billing.'
      )}
      contentClassName='sm:max-w-lg'
    >
      <div className='space-y-3'>
        <form
          className='flex gap-2'
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim())
              save.mutate({
                id: editing ?? undefined,
                name: name.trim(),
                sort,
              })
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('Category name')}
            maxLength={64}
          />
          <Input
            type='number'
            className='w-20'
            value={sort}
            onChange={(e) => setSort(Number(e.target.value) || 0)}
            aria-label={t('Sort order')}
          />
          <Button type='submit' disabled={!name.trim() || save.isPending}>
            <Plus className='size-4' />
            {editing ? t('Save') : t('Add')}
          </Button>
        </form>
        <div className='max-h-80 divide-y overflow-y-auto rounded-md border'>
          {(query.data?.data ?? []).map((category) => (
            <div
              key={category.id}
              className='flex items-center gap-2 px-3 py-2'
            >
              <span className='min-w-0 flex-1 truncate'>{category.name}</span>
              <span className='text-muted-foreground text-xs'>
                {category.channel_count}
              </span>
              <Button
                size='icon'
                variant='ghost'
                onClick={() => {
                  setEditing(category.id)
                  setName(category.name)
                  setSort(category.sort)
                }}
                aria-label={t('Edit')}
              >
                <Pencil className='size-4' />
              </Button>
              <Button
                size='icon'
                variant='ghost'
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        'Delete category? Its channels will become uncategorized.'
                      )
                    )
                  )
                    remove.mutate(category.id)
                }}
                aria-label={t('Delete')}
              >
                <Trash2 className='size-4' />
              </Button>
            </div>
          ))}
          {!query.isLoading && (query.data?.data?.length ?? 0) === 0 && (
            <p className='text-muted-foreground p-4 text-center text-sm'>
              {t('No categories yet')}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  )
}
