import type { ExportItem, SectionFormat, TreeNode } from '../../../src/entities/frame/model/types'

export const SECTION_FIXTURE: SectionFormat[] = [
  {
    name: 'JPG',
    channels: [
      {
        name: 'Social',
        platforms: [
          { name: 'VK', creatives: ['001-Spring', '002-Summer'] },
          { name: 'TG Ads', creatives: ['003-Winter'] },
        ],
      },
      { name: 'Email', platforms: [{ name: 'CRM', creatives: ['004-Autumn'] }] },
    ],
  },
  {
    name: 'GIF',
    channels: [{ name: 'Display', platforms: [{ name: 'Web', creatives: ['005-Motion'] }] }],
  },
]

export const ITEMS_FIXTURE: ExportItem[] = [
  {
    path: 'JPG/Social/VK/001-Spring/100x200.jpg',
    format: 'jpg',
    nodeIds: ['first'],
    platformName: 'VK',
    width: 100,
    height: 200,
  },
  {
    path: 'JPG/Social/TG Ads/003-Winter/300x400.jpg',
    format: 'jpg',
    nodeIds: ['second'],
    platformName: 'TG Ads',
    width: 300,
    height: 400,
  },
  {
    path: 'JPG/Social/Default/006-Midyear/500x600.jpg',
    format: 'jpg',
    nodeIds: ['fifth'],
    platformName: 'Default',
    width: 500,
    height: 600,
  },
  {
    path: 'GIF/Display/Web/005-Motion/800x600.gif',
    format: 'gif',
    nodeIds: ['third', 'fourth'],
    platformName: 'Web',
    width: 800,
    height: 600,
  },
]

export const TREE_FIXTURE: TreeNode[] = [
  {
    name: 'JPG',
    type: 'format',
    children: [
      {
        name: 'Social',
        type: 'channel',
        children: [
          {
            name: 'VK',
            type: 'platform',
            children: [
              {
                name: '001-Spring',
                type: 'creative',
                children: [{ name: '100x200.jpg', type: 'frame' }],
              },
            ],
          },
          {
            name: 'TG Ads',
            type: 'platform',
            children: [
              {
                name: '003-Winter',
                type: 'creative',
                children: [{ name: '300x400.jpg', type: 'frame' }],
              },
            ],
          },
          {
            name: 'Default',
            type: 'platform',
            children: [
              {
                name: '006-Midyear',
                type: 'creative',
                children: [{ name: '500x600.jpg', type: 'frame' }],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    name: 'GIF',
    type: 'format',
    children: [
      {
        name: 'Display',
        type: 'channel',
        children: [
          {
            name: 'Web',
            type: 'platform',
            children: [
              {
                name: '005-Motion',
                type: 'creative',
                children: [{ name: '800x600.gif', type: 'frame', size: '800×600 (2 frames)' }],
              },
            ],
          },
        ],
      },
    ],
  },
]
