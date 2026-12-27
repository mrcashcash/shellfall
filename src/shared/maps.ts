import type { MapId } from './types'

export const MAPS: MapId[] = ['hills', 'islands', 'canyon', 'plains', 'peaks']

export const MAP_NAMES: Record<MapId, string> = {
  hills: 'Rolling hills',
  islands: 'Islands',
  canyon: 'Canyon',
  plains: 'Open plains',
  peaks: 'High peaks',
}

export const MAP_DESCRIPTIONS: Record<MapId, string> = {
  hills: 'Rounded hills and shallow valleys offer cover and several routes between firing positions.',
  islands: 'Water separates the islands. Shots can cross the gaps, and tanks need dry ground to drive.',
  canyon: 'A winding trench cuts between high plateaus. From the floor, shots often need a steep arc to clear the walls.',
  plains: 'Low, gentle slopes leave long sightlines and plenty of room to move.',
  peaks: 'Steep ridges and tall summits break up sightlines. High ground gives tanks a clearer shot across the valleys.',
}
