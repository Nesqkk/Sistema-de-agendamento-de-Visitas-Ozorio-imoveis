import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, config } from '../config.js';

const travelRules = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'src', 'data', 'travel-rules.json'), 'utf8')
);

function haversineKm(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

function groupForNeighborhood(name) {
  const normalized = String(name || '').trim().toLowerCase();
  for (const [group, neighborhoods] of Object.entries(travelRules.neighborhoodGroups || {})) {
    if (neighborhoods.some((n) => n.toLowerCase() === normalized)) return group;
  }
  return null;
}

export function estimateTravelMinutes(fromProperty, toProperty) {
  if (!fromProperty || !toProperty) return config.logistics.defaultTravelMinutes;

  const hasCoordinates = ({ latitude, longitude }) =>
    [latitude, longitude].every((value) => value != null && String(value).trim() !== '' &&
      Number.isFinite(Number(value))) &&
    Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;

  if (hasCoordinates(fromProperty) && hasCoordinates(toProperty)) {
    const km = haversineKm(
      { latitude: Number(fromProperty.latitude), longitude: Number(fromProperty.longitude) },
      { latitude: Number(toProperty.latitude), longitude: Number(toProperty.longitude) }
    );
    // Aproximação urbana conservadora: 25 km/h + margem mínima operacional.
    return Math.max(5, Math.ceil((km / 25) * 60));
  }

  const a = String(fromProperty.neighborhood || '').trim();
  const b = String(toProperty.neighborhood || '').trim();
  if (a && b && a.toLowerCase() === b.toLowerCase()) return travelRules.sameNeighborhoodMinutes || 5;

  const groupA = groupForNeighborhood(a);
  const groupB = groupForNeighborhood(b);
  if (groupA && groupB && groupA === groupB) return travelRules.sameGroupMinutes || 10;
  if (groupA && groupB && groupA !== groupB) return travelRules.differentGroupMinutes || 20;

  return travelRules.defaultMinutes || config.logistics.defaultTravelMinutes;
}

function propertyExtraMinutes(property) {
  const override = travelRules.propertyOverrides?.[String(property?.code || '')];
  const fromFile = Number(override?.additionalMinutes || 0);
  const fromDatabase = Number(property?.extra_transition_minutes || 0);
  return Math.max(0, Number.isFinite(fromFile) ? fromFile : 0) +
    Math.max(0, Number.isFinite(fromDatabase) ? fromDatabase : 0);
}

export function requiredTransitionMinutes(fromProperty, toProperty) {
  return estimateTravelMinutes(fromProperty, toProperty) +
    config.logistics.keyHandoffMinutes +
    propertyExtraMinutes(fromProperty) +
    propertyExtraMinutes(toProperty);
}
