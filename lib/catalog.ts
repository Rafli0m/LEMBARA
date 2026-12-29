export type CatalogSource = 'budi' | 'sibi' | 'archive' | 'openstax' | 'wikimedia'

export type CatalogCategory =
  | 'Populer'
  | 'Sastra & Novel'
  | 'Petualangan'
  | 'Misteri'
  | 'Filsafat'
  | 'Sains & Teknologi'
  | 'Sejarah'
  | 'Fiksi Ilmiah'

export type CatalogBook = {
  catalogId: string
  source: CatalogSource
  sourceKey: string
  title: string
  author: string
  language: 'id' | 'en' | 'other'
  format: 'pdf'
  categories: CatalogCategory[]
  description: string
  coverUrl: string | null
  sourceLabel: string
  accent?: string
  year?: number
  pages?: number
  externalUrl?: string
}

export type CatalogShelf = {
  id: string
  title: string
  subtitle?: string
  ranked?: boolean
  seeAll: {
    source?: 'all' | CatalogSource
    category?: CatalogCategory
    lang?: 'all' | 'id' | 'en'
  }
  items: CatalogBook[]
}

export const CATALOG_CATEGORIES: CatalogCategory[] = [
  'Populer',
  'Sastra & Novel',
  'Petualangan',
  'Misteri',
  'Filsafat',
  'Sains & Teknologi',
  'Sejarah',
  'Fiksi Ilmiah',
]
