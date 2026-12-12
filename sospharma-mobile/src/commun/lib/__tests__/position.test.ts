import { approximatif, distanceKm, environ } from '../format';
import { comparerDistance, positionApproximative, positionDe } from '../geo';

describe('Pharmacies sans position (31 oct.)', () => {
  it('positionDe : null tant que la position est à confirmer', () => {
    expect(positionDe({ latitude: null, longitude: null })).toBeNull();
    expect(positionDe({ latitude: 5.36, longitude: -3.98 })).toEqual({ latitude: 5.36, longitude: -3.98 });
  });

  it('comparerDistance : les pharmacies sans distance passent après les autres', () => {
    const liste = [{ id: 'a', distance_m: null }, { id: 'b', distance_m: 900 }, { id: 'c', distance_m: 300 }, { id: 'd', distance_m: null }];
    expect([...liste].sort(comparerDistance).map((p) => p.id)).toEqual(['c', 'b', 'a', 'd']);
  });
});

describe('Positions approximatives (12 déc.)', () => {
  it('approximative : coordonnées connues mais pas relevées sur place ; sans coordonnées, « à confirmer »', () => {
    expect(positionApproximative({ latitude: 5.36, position_confirmee: false })).toBe(true);
    expect(positionApproximative({ latitude: 5.36, position_confirmee: true })).toBe(false);
    expect(positionApproximative({ latitude: null, position_confirmee: false })).toBe(false);
  });

  it('« ≈ » collé au nombre par une espace insécable, « environ » pour le lecteur d’écran', () => {
    expect(distanceKm(1180, true)).toBe('≈\u00A01,2 km');
    expect(distanceKm(1180)).toBe('1,2 km');
    expect(distanceKm(null, true)).toBe('');
    expect(approximatif('12 min', true)).toBe('≈\u00A012 min');
    expect(environ('1,2 km', true)).toBe('environ 1,2 km');
    expect(environ('1,2 km', false)).toBe('1,2 km');
    expect(environ('', true)).toBe('');
  });
});
