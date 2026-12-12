export type Coordonnees = { latitude: number; longitude: number };

/** Distance à vol d'oiseau en mètres (formule de haversine), comme l'API. */
export function distanceMetres(a: Coordonnees, b: Coordonnees): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Temps à pied estimé (environ 80 m par minute), à afficher comme une estimation. */
export function marcheMinutes(distanceM: number): number {
  return Math.max(1, Math.ceil(distanceM / 80));
}

export type ModeTrajet = 'voiture' | 'moto' | 'pied';

/**
 * Estimation de trajet sans moteur d'itinéraire (V1) : distance à vol d'oiseau
 * majorée pour suivre les rues, et vitesse urbaine moyenne. À remplacer par les
 * durées de l'app de navigation, qui reste la référence.
 */
export function estimerTrajet(distanceM: number, mode: ModeTrajet): { distanceM: number; minutes: number } {
  const facteur = mode === 'pied' ? 1.15 : 1.35;
  const route = distanceM * facteur;
  const metresParMinute = mode === 'pied' ? 80 : 200; // 12 km/h en ville, embouteillages compris
  const minutes = mode === 'pied' ? Math.round(route / metresParMinute) : Math.ceil(route / metresParMinute);
  return { distanceM: Math.round(route), minutes: Math.max(1, minutes) };
}

/** Position d'une pharmacie, ou null tant qu'elle est « à confirmer » (pas encore relevée). */
export function positionDe(p: { latitude: number | null; longitude: number | null }): Coordonnees | null {
  return p.latitude !== null && p.longitude !== null ? { latitude: p.latitude, longitude: p.longitude } : null;
}

/**
 * Position connue mais pas relevée sur place (OSM, import de l'Ordre, saisie au back-office) :
 * la distance à vol d'oiseau n'est qu'un ordre de grandeur, écrite « ≈ 1,2 km ».
 * Sans position du tout, c'est « Position à confirmer », pas une approximation.
 */
export function positionApproximative(p: { latitude: number | null; position_confirmee: boolean }): boolean {
  return p.latitude !== null && !p.position_confirmee;
}

/** Tri par distance croissante ; sans distance (position à confirmer), après les autres. */
export function comparerDistance(a: { distance_m: number | null }, b: { distance_m: number | null }): number {
  if (a.distance_m === null || b.distance_m === null) return (a.distance_m === null ? 1 : 0) - (b.distance_m === null ? 1 : 0);
  return a.distance_m - b.distance_m;
}
