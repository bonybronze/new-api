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
import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export type GroupCategory = {
  id: number
  name: string
  order: number
  description: string
}

export type CategorizedGroup = {
  id: string
  name: string
  type: 'pricing' | 'smart' | 'auto'
  category_id?: number
}

export type GroupCategoriesResponse = {
  success: boolean
  message?: string
  data?: {
    categories: GroupCategory[]
    groups: CategorizedGroup[]
  }
}

export const groupCategoriesQueryKey = ['group-categories'] as const

export function useGroupCategories() {
  return useQuery({
    queryKey: groupCategoriesQueryKey,
    queryFn: async () =>
      (await api.get<GroupCategoriesResponse>('/api/group/categories')).data,
    staleTime: 30_000,
  })
}

export async function assignGroupCategory(
  groupId: string,
  categoryId: number | null
) {
  return api.put<{ success: boolean; message?: string }>(
    '/api/group/category-assignment',
    { group_id: groupId, category_id: categoryId },
    { skipBusinessError: true }
  )
}
