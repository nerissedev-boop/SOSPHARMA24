import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { useSession } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';
import { jetonsJour } from '@/commun/theme';

import Itineraire from '../ecrans/Itineraire';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));
// Le fond de carte (MapLibre) n'existe pas sous Jest : de simples vues gardent les étiquettes posées dessus.
jest.mock('@/commun/ui/carte', () => {
  const { View } = jest.requireActual('react-native');
  const Vue = ({ children }: { children?: unknown }) => <View>{children}</View>;
  return { CarteBase: Vue, Repere: Vue, Trace: () => null, PointPosition: () => null };
});

beforeEach(() => {
  useSession.setState({ position: { latitude: 5.36, longitude: -3.98 } });
});

describe('Itinéraire', () => {
  it('position approximative (démo : Pharmacie de la Paix) : ligne ocre, « ≈ » sur chaque estimation, « environ » à l’oral', async () => {
    mockParams = { id: 'ph_0142' };
    await rendre(<Itineraire />);
    const ligne = await screen.findByTestId('itineraire-position-approximative');
    expect(ligne).toHaveTextContent('Position approximative. Appelez pour connaître le chemin.');
    expect(StyleSheet.flatten(ligne.props.style).color).toBe(jetonsJour.ocreTexte);
    expect(screen.getAllByText(/^≈\s\d+ min$/).length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText(/^≈\s\d+,\d km$/).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole('radio', { name: /^À pied, environ \d+ minutes, environ \d+,\d km$/ })).toBeTruthy();
  });

  it('position relevée sur place (démo : Pharmacie du Centre) : estimations sans « ≈ », pas de ligne ocre', async () => {
    mockParams = { id: 'ph_0101' };
    await rendre(<Itineraire />);
    expect(await screen.findByTestId('ecran-itineraire')).toBeTruthy();
    expect(screen.queryByTestId('itineraire-position-approximative')).toBeNull();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.getByRole('radio', { name: /^À pied, environ \d+ minutes, \d+,\d km$/ })).toBeTruthy();
  });
});
