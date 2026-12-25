export interface TreeNode {
  name: string
  type: 'format' | 'channel' | 'platform' | 'creative' | 'frame'
  children?: TreeNode[]
  size?: string
  gifFrameCount?: number
}

export interface ExportItem {
  path: string
  format: 'jpg' | 'png' | 'webp' | 'gif'
  nodeIds: string[]
  platformName: string
  channelName?: string
  width: number
  height: number
}

/** Format and platform selection used to plan a ZIP export. */
export type ExportTarget = Pick<ExportItem, 'format' | 'channelName' | 'platformName'>

/**
 * Identifies a platform within its format and channel, or a legacy format-wide target.
 * @param root0
 * @param root0.format
 * @param root0.channelName
 * @param root0.platformName
 */
export function exportTargetKey({ format, channelName, platformName }: ExportTarget): string {
  return channelName === undefined
    ? `${format}/${platformName}`
    : JSON.stringify([format, channelName, platformName])
}

/**
 * Identifies a channel within its format.
 * @param format
 * @param channelName
 */
export function channelLimitKey(format: string, channelName: string): string {
  return JSON.stringify([format, channelName])
}

/**
 * Resolves the channel from scan metadata or from an older export path.
 * @param root0
 * @param root0.channelName
 * @param root0.path
 */
export function exportItemChannel({
  channelName,
  path,
}: {
  channelName?: string
  path: string
}): string {
  return channelName ?? path.split('/')[1] ?? ''
}

export interface SectionPlatform {
  name: string
  creatives: string[]
}

export interface SectionChannel {
  name: string
  platforms: SectionPlatform[]
}

export interface SectionFormat {
  name: string
  channels: SectionChannel[]
}
