/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'

import {
  groupCategoriesQueryKey,
  type GroupCategory,
  useGroupCategories,
} from './group-categories-api'

type CategoryDraft = {
  name: string
  order: string
  description: string
}

type CategoryDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  category?: GroupCategory
}

function GroupCategoryDialog(props: CategoryDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<CategoryDraft>(() =>
    props.category
      ? {
          name: props.category.name,
          order: String(props.category.order),
          description: props.category.description,
        }
      : { name: '', order: '0', description: '' }
  )
  useEffect(() => {
    if (!props.open) return
    setDraft(
      props.category
        ? {
            name: props.category.name,
            order: String(props.category.order),
            description: props.category.description,
          }
        : { name: '', order: '0', description: '' }
    )
  }, [props.open, props.category])

  const save = useMutation({
    mutationFn: async (values: CategoryDraft) => {
      const path = props.category
        ? `/api/group/categories/${props.category.id}`
        : '/api/group/categories'
      const response = props.category
        ? await api.put<{ success: boolean; message?: string }>(
            path,
            {
              name: values.name.trim(),
              order: Number(values.order),
              description: values.description.trim(),
            },
            { skipBusinessError: true }
          )
        : await api.post<{ success: boolean; message?: string }>(
            path,
            {
              name: values.name.trim(),
              order: Number(values.order),
              description: values.description.trim(),
            },
            { skipBusinessError: true }
          )
      if (!response.data.success) {
        throw new Error(
          response.data.message || t('Failed to save group category')
        )
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupCategoriesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
      ])
      toast.success(t('Group category saved'))
      props.onOpenChange(false)
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })

  const nameValid = draft.name.trim().length > 0
  const orderNumber = Number(draft.order)
  const orderValid =
    draft.order.trim() !== '' &&
    Number.isInteger(orderNumber) &&
    orderNumber >= 0

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!save.isPending) props.onOpenChange(open)
      }}
    >
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>
            {props.category
              ? t('Edit group category')
              : t('Add group category')}
          </DialogTitle>
          <DialogDescription>
            {t('Categories organize selectable groups on the API keys page.')}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-3'>
          <label className='grid gap-1.5 text-sm'>
            <span>{t('Category name')}</span>
            <Input
              autoFocus
              aria-invalid={!nameValid}
              maxLength={100}
              value={draft.name}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
            />
          </label>
          <label className='grid gap-1.5 text-sm'>
            <span>{t('Display order')}</span>
            <Input
              type='number'
              min={0}
              step={1}
              aria-invalid={!orderValid}
              value={draft.order}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  order: event.target.value,
                }))
              }
            />
            <span className='text-muted-foreground text-xs'>
              {t('Lower numbers appear first.')}
            </span>
          </label>
          <label className='grid gap-1.5 text-sm'>
            <span>{t('Description')}</span>
            <Textarea
              rows={3}
              maxLength={500}
              value={draft.description}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
            />
          </label>
        </div>
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
            disabled={save.isPending}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='button'
            onClick={() => save.mutate(draft)}
            disabled={!nameValid || !orderValid || save.isPending}
          >
            {save.isPending ? t('Saving...') : t('Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function GroupCategoriesManager() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const categories = useGroupCategories()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<GroupCategory | undefined>()
  const [deleting, setDeleting] = useState<GroupCategory | null>(null)
  const remove = useMutation({
    mutationFn: async (category: GroupCategory) => {
      const response = await api.delete<{ success: boolean; message?: string }>(
        `/api/group/categories/${category.id}`,
        { skipBusinessError: true }
      )
      if (!response.data.success) {
        throw new Error(
          response.data.message || t('Failed to delete group category')
        )
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupCategoriesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
      ])
      toast.success(t('Group category deleted'))
      setDeleting(null)
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })
  const sortedCategories = [...(categories.data?.data?.categories ?? [])].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name)
  )
  const assignedCount = (categoryId: number) =>
    (categories.data?.data?.groups ?? []).filter(
      (group) => group.category_id === categoryId
    ).length

  return (
    <Card className='before:border-border/90 relative shadow-sm ring-0 before:pointer-events-none before:absolute before:inset-0 before:rounded-xl before:border'>
      <CardHeader className='bg-muted/20 border-b'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div>
            <CardTitle>{t('Group categories')}</CardTitle>
            <CardDescription>
              {t('Define shared categories for pricing and smart groups.')}
            </CardDescription>
          </div>
          <Button
            type='button'
            size='sm'
            onClick={() => {
              setEditing(undefined)
              setDialogOpen(true)
            }}
          >
            <Plus className='mr-2 size-4' />
            {t('Add category')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className='space-y-3'>
        {categories.isLoading && (
          <p className='text-muted-foreground text-sm'>{t('Loading...')}</p>
        )}
        {categories.isError && (
          <p className='text-destructive text-sm'>
            {t('Failed to load group categories')}
          </p>
        )}
        {!categories.isLoading &&
          !categories.isError &&
          sortedCategories.length === 0 && (
            <p className='text-muted-foreground text-sm'>
              {t('No group categories yet. Add a category to organize groups.')}
            </p>
          )}
        {sortedCategories.length > 0 && (
          <div className='overflow-x-auto rounded-md border'>
            <table className='w-full min-w-[38rem] text-sm'>
              <thead className='bg-muted/40 text-left'>
                <tr>
                  <th scope='col' className='px-3 py-2 font-medium'>
                    {t('Category name')}
                  </th>
                  <th scope='col' className='w-24 px-3 py-2 font-medium'>
                    {t('Display order')}
                  </th>
                  <th scope='col' className='px-3 py-2 font-medium'>
                    {t('Description')}
                  </th>
                  <th scope='col' className='w-32 px-3 py-2 font-medium'>
                    {t('Groups')}
                  </th>
                  <th
                    scope='col'
                    className='w-24 px-3 py-2 text-right font-medium'
                  >
                    {t('Actions')}
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y'>
                {sortedCategories.map((category) => (
                  <tr key={category.id}>
                    <th scope='row' className='px-3 py-2 text-left font-medium'>
                      {category.name}
                    </th>
                    <td className='px-3 py-2 tabular-nums'>{category.order}</td>
                    <td className='text-muted-foreground px-3 py-2'>
                      {category.description || '—'}
                    </td>
                    <td className='px-3 py-2'>
                      {t('{{count}} groups', {
                        count: assignedCount(category.id),
                      })}
                    </td>
                    <td className='px-3 py-2'>
                      <div className='flex justify-end gap-1'>
                        <Button
                          type='button'
                          size='icon'
                          variant='ghost'
                          aria-label={t('Edit {{name}}', {
                            name: category.name,
                          })}
                          onClick={() => {
                            setEditing(category)
                            setDialogOpen(true)
                          }}
                        >
                          <Pencil className='size-4' />
                        </Button>
                        <Button
                          type='button'
                          size='icon'
                          variant='ghost'
                          aria-label={t('Delete {{name}}', {
                            name: category.name,
                          })}
                          onClick={() => setDeleting(category)}
                        >
                          <Trash2 className='text-destructive size-4' />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      <GroupCategoryDialog
        key={editing?.id ?? 'new'}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        category={editing}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null)
        }}
        title={t('Delete group category')}
        desc={
          <p>
            {t(
              'Groups assigned to this category will become uncategorized. This will not delete the groups.'
            )}
          </p>
        }
        destructive
        confirmText={t('Delete')}
        isLoading={remove.isPending}
        handleConfirm={() => {
          if (deleting) remove.mutate(deleting)
        }}
      />
    </Card>
  )
}
