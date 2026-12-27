import { horairesModifies } from '../horaires';

const plage = (jour: number, ouverture: string, fermeture: string) => ({ jour, ouverture, fermeture });

describe('horairesModifies', () => {
  const connus = [plage(1, '08:00', '12:00'), plage(1, '14:00', '19:00'), plage(6, '08:00', '13:00')];
  // Ce que l'éditeur renvoie sans rien toucher : une seule plage par jour.
  const affiches = [plage(1, '08:00', '12:00'), plage(6, '08:00', '13:00')];

  it('rien de changé : rien à envoyer, même sans horaires connus', () => {
    expect(horairesModifies(connus, affiches)).toBeNull();
    expect(horairesModifies([], [])).toBeNull();
  });

  it('un jour changé : les autres gardent toutes leurs plages', () => {
    expect(horairesModifies(connus, [plage(1, '08:00', '12:00'), plage(6, '08:00', '18:00')])).toEqual([
      plage(1, '08:00', '12:00'),
      plage(1, '14:00', '19:00'),
      plage(6, '08:00', '18:00'),
    ]);
  });

  it('un jour décoché disparaît ; tout décoché donne une liste vide', () => {
    expect(horairesModifies(connus, [plage(6, '08:00', '13:00')])).toEqual([plage(6, '08:00', '13:00')]);
    expect(horairesModifies(connus, [])).toEqual([]);
  });
});
