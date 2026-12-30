import { termCollection } from './terms'

export const Genres = termCollection({
  slug: 'genres',
  singular: 'Genre',
  plural: 'Genre', // singular on purpose, like the metadata element it holds
  authorityLabel: 'Getty AAT URI',
})
