import { ArrowRight, GitBranch, Plus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import {
  createRoutingNode,
  isParameterPath,
  maxRoutingDepth,
  type RoutingMode,
  type RoutingNode,
  type RoutingTarget,
} from './routing'

const selectClass =
  'border-input bg-background focus-visible:ring-ring h-8 min-w-0 rounded-lg border px-2 text-sm focus-visible:ring-2 focus-visible:outline-none'

type BranchKey = number | 'default' | 'present' | 'absent'

type Branch = {
  key: BranchKey
  label: string
  target?: RoutingTarget
  values?: string[]
}

function updateTarget(
  node: RoutingNode,
  key: BranchKey,
  target: RoutingTarget
): RoutingNode {
  if (typeof key !== 'number') return { ...node, [key]: target }
  return {
    ...node,
    routes: node.routes?.map((route, i) =>
      i === key ? { ...route, target } : route
    ),
  }
}

function useRoutingBranchLabels() {
  const { t } = useTranslation()
  return (node: RoutingNode): Branch[] => {
    if (node.mode === 'presence') {
      return [
        { key: 'present', label: t('Has a value'), target: node.present },
        { key: 'absent', label: t('Has no value'), target: node.absent },
      ]
    }
    return [
      ...(node.routes ?? []).map((route, index) => ({
        key: index,
        label:
          route.values.filter((value) => value.trim()).join(' / ') ||
          t('New value branch'),
        target: route.target,
        values: route.values,
      })),
      {
        key: 'default',
        label: t('Other values or missing'),
        target: node.default,
      },
    ]
  }
}

function RoutingNavigation(props: {
  node: RoutingNode
  branchLabel?: string
  path: BranchKey[]
  selected: BranchKey[]
  onSelect: (path: BranchKey[]) => void
}) {
  const { t } = useTranslation()
  const branches = useRoutingBranchLabels()(props.node).filter(
    (item) => item.target?.node
  )
  const active =
    props.path.length === props.selected.length &&
    props.path.every((part, index) => part === props.selected[index])
  return (
    <li className='min-w-0'>
      <button
        type='button'
        aria-current={active ? 'step' : undefined}
        onClick={() => props.onSelect(props.path)}
        className={cn(
          'hover:bg-muted focus-visible:ring-ring flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm focus-visible:ring-2 focus-visible:outline-none',
          active && 'bg-primary/10 text-primary font-medium'
        )}
      >
        <GitBranch className='mt-0.5 size-4 shrink-0' aria-hidden='true' />
        <span className='min-w-0 break-words'>
          {props.branchLabel && (
            <span className='text-muted-foreground block text-xs'>
              {props.branchLabel}
            </span>
          )}
          {props.node.parameter || t('Request parameter')}
        </span>
      </button>
      {branches.length > 0 && (
        <ul className='ms-2 space-y-1 border-s ps-1.5'>
          {branches.map(
            (branch) =>
              branch.target?.node && (
                <RoutingNavigation
                  key={branch.key}
                  node={branch.target.node}
                  branchLabel={branch.label}
                  path={[...props.path, branch.key]}
                  selected={props.selected}
                  onSelect={props.onSelect}
                />
              )
          )}
        </ul>
      )}
    </li>
  )
}

export function RoutingTreeEditor(props: {
  tree: RoutingNode
  groupNames: string[]
  onChange: (tree: RoutingNode) => void
}) {
  const { t } = useTranslation()
  const getBranches = useRoutingBranchLabels()
  const [selected, setSelected] = useState<BranchKey[]>([])
  const path: { node: RoutingNode; via?: Branch }[] = [{ node: props.tree }]
  let node = props.tree
  for (const key of selected) {
    const via = getBranches(node).find((branch) => branch.key === key)
    if (!via?.target?.node) break
    node = via.target.node
    path.push({ node, via })
  }
  const activePath = selected.slice(0, path.length - 1)
  const changeNode = (replacement: RoutingNode) => {
    let tree = replacement
    for (let i = activePath.length - 1; i >= 0; i--) {
      tree = updateTarget(path[i].node, activePath[i], { node: tree })
    }
    setSelected(activePath)
    props.onChange(tree)
  }
  return (
    <section className='space-y-3 rounded-md border p-3'>
      <div>
        <h3 className='text-sm font-medium'>{t('Multi-level routing')}</h3>
        <p className='text-muted-foreground text-xs'>
          {t(
            'Choose a condition at each step, then send each branch to a pricing group or add another step.'
          )}
        </p>
      </div>
      <nav
        aria-label={t('Current routing path')}
        className='flex flex-wrap items-center gap-1 text-xs'
      >
        {path.map((item, index) => (
          <span
            key={activePath.slice(0, index).join('/')}
            className='inline-flex min-w-0 items-center gap-1'
          >
            {index > 0 && (
              <ArrowRight className='size-3 shrink-0' aria-hidden='true' />
            )}
            <Button
              type='button'
              size='xs'
              aria-current={index === path.length - 1 ? 'step' : undefined}
              variant={index === path.length - 1 ? 'secondary' : 'ghost'}
              className='h-auto min-h-6 break-all whitespace-normal'
              onClick={() => setSelected(activePath.slice(0, index))}
            >
              {item.via?.label ?? t('First step')}
            </Button>
          </span>
        ))}
      </nav>
      <div className='grid min-w-0 gap-3 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,3fr)]'>
        <nav
          aria-label={t('Routing steps')}
          className='hidden rounded-md border p-1 lg:block'
        >
          <ul className='space-y-1'>
            <RoutingNavigation
              node={props.tree}
              path={[]}
              selected={activePath}
              onSelect={setSelected}
            />
          </ul>
        </nav>
        <RoutingStepEditor
          key={activePath.join('/')}
          node={node}
          depth={path.length}
          groupNames={props.groupNames}
          onChange={changeNode}
          onEditBranch={(key) => setSelected([...activePath, key])}
        />
      </div>
    </section>
  )
}

function RoutingStepEditor(props: {
  node: RoutingNode
  depth: number
  groupNames: string[]
  onChange: (node: RoutingNode) => void
  onEditBranch: (key: BranchKey) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [confirm, setConfirm] = useState<{
    node: RoutingNode
    labels: string[]
  } | null>(null)
  const [undo, setUndo] = useState<RoutingNode | null>(null)
  const node = props.node
  const branches = useRoutingBranchLabels()(node)
  const group = props.groupNames[0] ?? ''
  const leaf = { group }
  const { onChange } = props
  const changeMode = (mode: RoutingMode) => {
    if (mode === node.mode) return
    const base = {
      mode,
      parameter: node.parameter,
      legacy_source: node.legacy_source,
    }
    const replacement: RoutingNode =
      mode === 'presence'
        ? { ...base, present: leaf, absent: node.default ?? leaf }
        : { ...base, routes: [], default: node.absent ?? leaf }
    const removed = branches.filter(
      (branch) => branch.key !== 'default' && branch.key !== 'absent'
    )
    if (removed.length) {
      setConfirm({
        node: replacement,
        labels: removed.map((branch) => branch.label),
      })
    } else {
      setUndo(node)
      onChange(replacement)
    }
  }
  const changeValues = (key: number, values: string[]) => {
    onChange({
      ...node,
      routes: node.routes?.map((route, i) =>
        i === key ? { ...route, values } : route
      ),
    })
  }
  const changeTarget = (branch: Branch, target: RoutingTarget) => {
    const next = updateTarget(node, branch.key, target)
    if (branch.target?.node) {
      setConfirm({ node: next, labels: [branch.label] })
      return
    }
    onChange(next)
  }
  const removeBranch = (key: number, branch: Branch) => {
    const next = { ...node, routes: node.routes?.filter((_, i) => i !== key) }
    if (branch.target?.node) {
      setConfirm({ node: next, labels: [branch.label] })
      return
    }
    onChange(next)
  }

  const allValues = (node.routes ?? []).flatMap((route) =>
    route.values.map((value) => value.trim())
  )
  return (
    <div className='min-w-0 space-y-3 rounded-md border p-3'>
      <h4 className='text-sm font-medium'>
        {t('Step {{count}}', { count: props.depth })}
      </h4>
      <div className='grid gap-2 sm:grid-cols-2'>
        <label className='space-y-1 text-sm'>
          <span>{t('Request parameter')}</span>
          <Input
            value={node.parameter}
            list={id}
            aria-invalid={
              node.legacy_source && node.mode === 'value'
                ? !node.parameter.trim()
                : !isParameterPath(node.parameter)
            }
            placeholder='resolution'
            onChange={(event) =>
              onChange({ ...node, parameter: event.target.value })
            }
          />
          <datalist id={id}>
            {[
              'model',
              'resolution',
              'duration',
              'ratio',
              'generate_audio',
              'watermark',
              'content[].image_url.url',
              'content[].video_url.url',
            ].map((parameter) => (
              <option key={parameter} value={parameter} />
            ))}
          </datalist>
        </label>
        <label className='grid content-start gap-1 text-sm'>
          <span>{t('Match method')}</span>
          <select
            className={selectClass}
            value={node.mode}
            onChange={(event) => changeMode(event.target.value as RoutingMode)}
          >
            <option value='value'>{t('Match parameter values')}</option>
            <option value='presence'>
              {t('Check if the parameter has a value')}
            </option>
          </select>
        </label>
      </div>
      {node.legacy_source && (
        <div className='flex flex-wrap items-center gap-2'>
          <p className='text-muted-foreground text-xs'>
            {t(
              'This step keeps the original parameter lookup for compatibility.'
            )}
          </p>
          <Button
            type='button'
            size='xs'
            variant='outline'
            onClick={() => {
              setUndo(node)
              onChange({ ...node, legacy_source: undefined })
            }}
          >
            {t('Read the original request fields')}
          </Button>
        </div>
      )}
      {!node.legacy_source && (
        <p className='text-muted-foreground text-xs'>
          {t(
            'Use paths from the original JSON body, such as content[].image_url.url.'
          )}
        </p>
      )}
      {node.mode === 'presence' && (
        <p className='text-muted-foreground text-xs'>
          {t(
            'Missing, null, blank and empty values go to the “Has no value” branch. False and zero still count as values.'
          )}
        </p>
      )}
      {branches.map((branch) => (
        <RoutingBranchEditor
          key={branch.key}
          branch={branch}
          allValues={allValues}
          groupNames={props.groupNames}
          canAddStep={props.depth < maxRoutingDepth}
          onChangeTarget={(target) => changeTarget(branch, target)}
          onChangeValues={(values) => {
            if (typeof branch.key === 'number') changeValues(branch.key, values)
          }}
          onRemove={() => {
            if (typeof branch.key === 'number') removeBranch(branch.key, branch)
          }}
          onEdit={() => props.onEditBranch(branch.key)}
        />
      ))}
      <div className='flex flex-wrap gap-2'>
        {node.mode === 'value' && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={() =>
              onChange({
                ...node,
                routes: [
                  ...(node.routes ?? []),
                  { values: [''], target: leaf },
                ],
              })
            }
          >
            <Plus className='size-4' />
            {t('Add value branch')}
          </Button>
        )}
        {undo && (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            onClick={() => {
              onChange(undo)
              setUndo(null)
            }}
          >
            {t('Undo last branch change')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        title={t('Replace configured branches?')}
        desc={
          confirm ? (
            <div className='space-y-2'>
              <p>
                {t(
                  'The following branches and their steps will be removed from this draft.'
                )}
              </p>
              <ul className='list-disc ps-5'>
                {[...new Set(confirm.labels)].map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            </div>
          ) : (
            ''
          )
        }
        confirmText={t('Apply change')}
        handleConfirm={() => {
          if (!confirm) return
          setUndo(node)
          onChange(confirm.node)
          setConfirm(null)
        }}
      />
    </div>
  )
}

function RoutingBranchEditor(props: {
  branch: Branch
  allValues: string[]
  groupNames: string[]
  canAddStep: boolean
  onChangeTarget: (target: RoutingTarget) => void
  onChangeValues: (values: string[]) => void
  onRemove: () => void
  onEdit: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { branch } = props
  const currentGroup = branch.target?.group ?? ''
  const child = branch.target?.node
  return (
    <div className='min-w-0 space-y-2 rounded-md border p-2'>
      {branch.values ? (
        <div className='grid gap-1'>
          <div className='flex items-center justify-between gap-1'>
            <span className='text-xs font-medium'>{t('Parameter value')}</span>
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              aria-label={t('Delete routing branch')}
              onClick={props.onRemove}
            >
              <Trash2 className='size-4' />
            </Button>
          </div>
          {branch.values.map((value, index) => (
            <div
              // A value is editable and can be empty or duplicated, so it cannot be its input's key.
              // oxlint-disable-next-line react/no-array-index-key
              key={`${id}-value-${index}`}
              className='flex items-center gap-1'
            >
              <Input
                aria-label={t('Parameter value')}
                aria-invalid={
                  !value.trim() ||
                  props.allValues.filter((item) => item === value.trim())
                    .length > 1
                }
                value={value}
                placeholder='720p'
                onChange={(event) =>
                  props.onChangeValues(
                    (branch.values ?? []).map((item, i) =>
                      i === index ? event.target.value : item
                    )
                  )
                }
              />
              {branch.values && branch.values.length > 1 && (
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  aria-label={t('Remove match value')}
                  onClick={() =>
                    props.onChangeValues(
                      (branch.values ?? []).filter((_, i) => i !== index)
                    )
                  }
                >
                  <Trash2 className='size-4' />
                </Button>
              )}
            </div>
          ))}
          <Button
            type='button'
            variant='ghost'
            size='xs'
            className='justify-self-start'
            onClick={() => props.onChangeValues([...(branch.values ?? []), ''])}
          >
            {t('Add another value to this branch')}
          </Button>
        </div>
      ) : (
        <p className='text-xs font-medium'>{branch.label}</p>
      )}
      <div className='flex min-w-0 flex-wrap items-end gap-2'>
        <label className='grid min-w-0 flex-1 gap-1 text-xs'>
          <span>{t('Branch destination')}</span>
          <select
            className={selectClass}
            value={child ? 'node' : 'group'}
            onChange={(event) => {
              const group = props.groupNames[0] ?? ''
              props.onChangeTarget(
                event.target.value === 'node'
                  ? { node: createRoutingNode(currentGroup || group, '') }
                  : { group }
              )
            }}
          >
            <option value='group'>{t('Pricing group')}</option>
            <option value='node' disabled={!props.canAddStep}>
              {t('Continue to another step')}
            </option>
          </select>
        </label>
        {child ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={props.onEdit}
            className='h-auto min-h-8 min-w-0 justify-start whitespace-normal'
          >
            <span className='break-all'>
              {t('Edit next step')}
              {child.parameter && ` · ${child.parameter}`}
            </span>
            <ArrowRight className='size-4' aria-hidden='true' />
          </Button>
        ) : (
          <label className='grid min-w-0 flex-1 gap-1 text-xs'>
            <span>{t('Pricing group')}</span>
            <select
              className={selectClass}
              aria-invalid={!props.groupNames.includes(currentGroup)}
              value={currentGroup}
              onChange={(event) =>
                props.onChangeTarget({ group: event.target.value })
              }
            >
              {!props.groupNames.includes(currentGroup) && (
                <option value={currentGroup}>
                  {currentGroup || t('Select a pricing group')}
                </option>
              )}
              {props.groupNames.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}
