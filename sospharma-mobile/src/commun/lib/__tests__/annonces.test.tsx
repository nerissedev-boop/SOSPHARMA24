import { onlineManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { BandeauHorsConnexion } from '../../ui/BandeauHorsConnexion';
import { useAnnonceHorsConnexion } from '../annonces';
import { rendre } from '../tests/rendu';

const MAINTENANT = Date.now();

/** La racine (Services) et deux onglets montés, chacun avec son bandeau et sa propre heure de mise à jour. */
function Racine() {
  useAnnonceHorsConnexion();
  return (
    <>
      <BandeauHorsConnexion misAJourLe={MAINTENANT - 60_000} fuseau="UTC" />
      <BandeauHorsConnexion misAJourLe={MAINTENANT - 3_600_000} fuseau="UTC" />
    </>
  );
}

describe('Annonce du passage hors connexion', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    jest.restoreAllMocks();
  });

  it('une seule annonce, au texte fixe, au passage en ligne → hors ligne ; rien au retour du réseau', async () => {
    const annonce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    onlineManager.setOnline(true);
    await rendre(<Racine />);
    expect(annonce).not.toHaveBeenCalled();

    await act(async () => onlineManager.setOnline(false));
    expect(screen.getAllByTestId('bandeau-hors-connexion')).toHaveLength(2);
    expect(annonce).toHaveBeenCalledTimes(1);
    expect(annonce).toHaveBeenCalledWith('Hors connexion. Les appels passent sans internet.', { queue: true });

    await act(async () => onlineManager.setOnline(true));
    expect(annonce).toHaveBeenCalledTimes(1);
  });
});
