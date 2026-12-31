import { registerPlugin } from '@capacitor/core';
import { MAX_RADIUS_METERS, type LatLon, type Restaurant } from '../types';
import { fromApplePlaces, type ApplePlace } from '../utils/appleTypes';

interface AppleMapsPlugin {
  search(options: LatLon & { radiusMeters: number }): Promise<{ places: ApplePlace[] }>;
  snapshot(options: { points: LatLon[]; width: number; height: number; zoom: number }): Promise<MapPicture>;
}

export interface MapPicture {
  image: string;
  /** Where each of the points is in the picture. */
  spots: Array<{ x: number; y: number }>;
}

/** Built into the iPhone app only (ios/App/App/AppleMapsPlugin.swift); the website can't use it. */
const AppleMaps = registerPlugin<AppleMapsPlugin>('AppleMaps');

/** Free and without a key, but no ratings or opening hours. */
export async function fetchNearbyRestaurantsFromApple(center: LatLon): Promise<Restaurant[]> {
  const { places } = await AppleMaps.search({ lat: center.lat, lon: center.lon, radiusMeters: MAX_RADIUS_METERS });
  return fromApplePlaces(places, center, MAX_RADIUS_METERS);
}

export const appleMapPicture = (points: LatLon[], width: number, height: number, zoom: number) =>
  AppleMaps.snapshot({ points: points.map(({ lat, lon }) => ({ lat, lon })), width, height, zoom });
