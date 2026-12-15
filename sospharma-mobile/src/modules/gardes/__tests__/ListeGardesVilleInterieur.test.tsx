import { fireEvent, screen, within } from '@testing-library/react-native';
import { Share } from 'react-native';

import { usePreferences, useSession } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';

import ListeGardes from '../ecrans/ListeGardes';

const mockRouteur = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useLocalSearchParams: () => ({}),
}));

/** Démo : Yamoussoukro, une seule commune du même nom, deux gardes dont une publiée sans position. */
describe('Garde dans une ville de l’intérieur', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSession.setState({ position: { latitude: 5.36, longitude: -3.98 } });
    usePreferences.setState({
      zone: { zoneId: 'yam-yamoussoukro', nom: 'Yamoussoukro', villeId: 'yam', villeNom: 'Yamoussoukro', latitude: 6.82, longitude: -5.28, source: 'manuelle' },
    });
  });

  afterAll(() => usePreferences.setState({ zone: null }));

  it('la pharmacie située en tête, celle sans position après, sans distance', async () => {
    await rendre(<ListeGardes />);
    const carte = within(await screen.findByTestId('bloc-garde-plus-proche'));
    expect(carte.getByText('[Fictive] Pharmacie des Lacs')).toBeTruthy();
    // Distances depuis le centre de la commune choisie, pas depuis Abidjan.
    expect(screen.getByTestId('bloc-garde-plus-proche-details')).toHaveTextContent(/^0,\d km/);
    const sansPosition = within(screen.getByTestId('garde-ph_0402'));
    expect(sansPosition.getByTestId('garde-ph_0402-position')).toBeTruthy();
    expect(sansPosition.queryByText(/km/)).toBeNull();
    // Les gardes d'Abidjan ne s'invitent pas dans la liste.
    expect(screen.queryByText('Pharmacie de la Paix')).toBeNull();
  });

  it('le partage nomme la ville une seule fois', async () => {
    const partage = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await rendre(<ListeGardes />);
    await screen.findByTestId('bloc-garde-plus-proche');
    await fireEvent.press(screen.getByRole('button', { name: 'Partager la liste des pharmacies de garde' }));
    const message = (partage.mock.calls[0]?.[0] as { message: string }).message;
    expect(message).toMatch(/^Pharmacies de garde · Yamoussoukro\n/);
    expect(message).not.toMatch(/Yamoussoukro, Yamoussoukro/);
    partage.mockRestore();
  });
});
