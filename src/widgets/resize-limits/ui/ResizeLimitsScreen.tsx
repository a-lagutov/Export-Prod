import type { GifDelayOverrides } from '../../../shared/ui/GifDelayField'
import { Muted } from '@create-figma-plugin/ui'
import { useI18n } from '../../../shared/i18n/useI18n'
import { ResizeLimitsHeader } from './components/ResizeLimitsHeader'
import { TreeNodeView } from './components/TreeNodeView'
import { TableHeader } from './components/TableHeader'
import { TableRow } from './components/TableRow'
import { filterTree, filterFlatRows, flattenToRows } from '../../../entities/frame/model/tree'
import { useMemo } from 'preact/hooks'
import type { TreeNode } from '../../../entities/frame/model/types'

/**
 * Sub-screen for viewing and editing per-frame size limits.
 * Supports two views toggled in the header: tree (collapsible hierarchy) and table (flat list).
 * Search is applied to both views via the fixed header input.
 * @param root0
 * @param root0.tree
 * @param root0.gifDelays Per-GIF delay overrides.
 * @param root0.frameSizes
 * @param root0.onFrameSizeChange
 * @param root0.search
 * @param root0.onSearch
 * @param root0.resizeLimitsView
 * @param root0.setResizeLimitsView
 * @param root0.onBack
 */
export function ResizeLimitsScreen({
  tree,
  frameSizes,
  gifDelays,
  onFrameSizeChange,
  search,
  onSearch,
  resizeLimitsView,
  setResizeLimitsView,
  onBack,
}: {
  tree: TreeNode[]
  frameSizes: Record<string, string>
  gifDelays: GifDelayOverrides
  onFrameSizeChange: (key: string, val: string) => void
  search: string
  onSearch: (v: string) => void
  resizeLimitsView: 'tree' | 'table'
  setResizeLimitsView: (v: 'tree' | 'table') => void
  onBack: () => void
}) {
  const { strings } = useI18n()
  const hasGif = tree.some((node) => node.name.toLowerCase() === 'gif')
  const filteredTree = useMemo(() => filterTree(tree, search), [tree, search])
  const flatRows = useMemo(() => flattenToRows(tree), [tree])
  const filteredFlatRows = useMemo(() => filterFlatRows(flatRows, search), [flatRows, search])

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 12,
      }}
    >
      {/* Back header */}
      <ResizeLimitsHeader
        view={resizeLimitsView}
        onViewChange={setResizeLimitsView}
        search={search}
        onSearch={onSearch}
        onBack={onBack}
      />

      {/* Tree / Table */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          minHeight: 0,
          padding: resizeLimitsView === 'tree' ? '0 12px 12px' : '0 0 12px',
        }}
      >
        {resizeLimitsView === 'tree' ? (
          filteredTree.length > 0 ? (
            filteredTree.map((node, i) => (
              <TreeNodeView
                key={i}
                node={node}
                formatTag=""
                frameSizes={frameSizes}
                gifDelays={gifDelays}
                onFrameSizeChange={onFrameSizeChange}
                defaultExpanded={true}
              />
            ))
          ) : (
            <div style={{ padding: 12, textAlign: 'center' }}>
              <Muted>{strings.limits.noResults}</Muted>
            </div>
          )
        ) : filteredFlatRows.length > 0 ? (
          <>
            <TableHeader hasGif={hasGif} />
            {filteredFlatRows.map((row, i) => (
              <TableRow
                key={i}
                row={row}
                hasGif={hasGif}
                frameSizes={frameSizes}
                gifDelays={gifDelays}
                onFrameSizeChange={onFrameSizeChange}
              />
            ))}
          </>
        ) : (
          <div style={{ padding: 12, textAlign: 'center' }}>
            <Muted>{strings.limits.noResults}</Muted>
          </div>
        )}
      </div>
    </div>
  )
}
