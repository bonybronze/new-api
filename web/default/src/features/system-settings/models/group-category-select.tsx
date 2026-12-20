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
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  assignGroupCategory,
  groupCategoriesQueryKey,
  useGroupCategories,
} from './group-categories-api'

export function GroupCategorySelect(props: {
  groupId?: string
  groupName: string
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const query = useGroupCategories()
  const group = query.data?.data?.groups.find(
    (item) => item.id === props.groupId
  )
  let title: string | undefined
  if (!props.groupId) {
    title = t('Save this group before choosing a category.')
  } else if (query.isError || !query.data?.success) {
    title = t('Failed to load group categories')
  }
  const categories = [...(query.data?.data?.categories ?? [])].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name)
  )
  const assign = useMutation({
    mutationFn: (categoryId: number | null) =>
      assignGroupCategory(props.groupId || '', categoryId),
    onSuccess: async (response) => {
      if (!response.data.success) {
        toast.error(
          t(response.data.message || 'Failed to assign group category')
        )
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupCategoriesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
      ])
      toast.success(t('Group category updated'))
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })

  return (
    <select
      aria-label={t('Category for {{group}}', { group: props.groupName })}
      className='border-input bg-background focus-visible:ring-ring h-8 w-full min-w-0 rounded-lg border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
      value={group?.category_id ?? ''}
      disabled={
        !props.groupId ||
        !group ||
        query.isLoading ||
        query.isError ||
        !query.data?.success ||
        assign.isPending
      }
      title={title}
      onChange={(event) =>
        assign.mutate(event.target.value ? Number(event.target.value) : null)
      }
    >
      <option value=''>{t('Uncategorized')}</option>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </select>
  )
}
