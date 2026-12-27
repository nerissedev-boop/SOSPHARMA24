import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { definirJetonAppareil, definirTransport, reinitialiserDemoAgent, type Transport } from '@/commun/api';
import { transportDemo } from '@/commun/api/demo/adaptateur';
import { rendre } from '@/commun/lib/tests/rendu';

import Proposer from '../ecrans/Proposer';

const mockRouteur = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useIsFocused: () => true,
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///photo.jpg', width: 3000, height: 2000 }] })),
}));
// Sans carte (comme sur le web) : le repère est la position de la photo.
jest.mock('@/commun/ui/carte', () => ({ carteDisponible: false, CarteBase: () => null, PointPosition: () => null, Repere: () => null }));

let envoi: Record<string, unknown> | null;
const transport: Transport = async (url, init) => {
  if (url.endsWith('/propositions') && init.method === 'POST') envoi = JSON.parse(init.body as string);
  return transportDemo(url, init);
};

describe('Proposer une pharmacie', () => {
  beforeAll(() => definirTransport(transport));
  afterAll(() => definirTransport(transportDemo));
  beforeEach(() => {
    jest.clearAllMocks();
    reinitialiserDemoAgent();
    definirJetonAppareil('dev_demo_test');
    envoi = null;
  });

  it('attend la position de la photo, puis envoie le nom, sans téléphone ni aucun champ de mise à jour', async () => {
    await rendre(<Proposer />);
    await fireEvent.changeText(screen.getByTestId('champ-nom'), 'Pharmacie du Repère');
    expect(screen.getByText('Il manque : la photo de la façade.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('bouton-prendre-facade'));
    await waitFor(() => expect(screen.getByTestId('bouton-envoyer-proposition')).toBeEnabled(), { timeout: 5000 });
    await fireEvent.press(screen.getByTestId('bouton-envoyer-proposition'));
    await waitFor(() => expect(screen.getByTestId('bouton-confirmer-envoi')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('bouton-confirmer-envoi'));

    await waitFor(() => expect(mockRouteur.replace).toHaveBeenCalledWith({ pathname: '/proposition/envoyee', params: { nom: 'Pharmacie du Repère' } }));
    expect(envoi).toMatchObject({ nom: 'Pharmacie du Repère', latitude: 5.36, gps_latitude: 5.36, precision_m: 8 });
    for (const champ of ['telephone', 'pharmacie', 'adresse', 'horaires']) expect(envoi).not.toHaveProperty(champ);
  });
});
