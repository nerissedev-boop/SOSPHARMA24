import { communeEtVille } from '../format';

describe('communeEtVille', () => {
  it('« Cocody, Abidjan »', () => {
    expect(communeEtVille('Cocody', 'Abidjan')).toBe('Cocody, Abidjan');
  });

  it('commune du nom de sa ville (villes de l’intérieur) : une seule fois, même sans accent ni casse', () => {
    expect(communeEtVille('Bouaké', 'Bouaké')).toBe('Bouaké');
    expect(communeEtVille('Bouake', 'BOUAKÉ')).toBe('Bouake');
  });

  it('l’un des deux absent : l’autre seul', () => {
    expect(communeEtVille('', 'Abidjan')).toBe('Abidjan');
    expect(communeEtVille('Cocody', '')).toBe('Cocody');
  });
});
