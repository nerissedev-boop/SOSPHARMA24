import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { definirJetonAppareil, definirTransport, reinitialiserDemoAgent, type Transport } from '@/commun/api';
import { transportDemo } from '@/commun/api/demo/adaptateur';
import { useDialogues } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';

import MettreAJour from '../ecrans/MettreAJour';

const mockRouteur = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
let mockId = '';
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: mockId }),
}));
jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///photo.jpg', width: 3000, height: 2000 }] })),
}));

/** Démo : à 0,7 km du téléphone, position approximative (2 km admis). */
const APPROXIMATIVE = 'ph_0142';
/** Démo : à 0,4 km, relevée sur place (200 m admis). */
const CONFIRMEE = 'ph_0101';

let envois: Record<string, unknown>[];
let coupure: boolean;
const transport: Transport = async (url, init) => {
  if (url.endsWith('/propositions') && init.method === 'POST') {
    envois.push(JSON.parse(init.body as string));
    if (coupure) throw new TypeError('Network request failed');
  }
  return transportDemo(url, init);
};

const boutonEnvoyer = () => screen.getByTestId('bouton-envoyer-mise-a-jour');

async function photographier(id: string) {
  mockId = id;
  await rendre(<MettreAJour />);
  await screen.findByTestId('champ-adresse');
  await fireEvent.press(screen.getByTestId('bouton-prendre-facade'));
  await waitFor(() => expect(boutonEnvoyer()).toBeEnabled(), { timeout: 5000 });
}

describe('Mettre à jour une fiche (usager)', () => {
  beforeAll(() => definirTransport(transport));
  afterAll(() => definirTransport(transportDemo));
  beforeEach(() => {
    jest.clearAllMocks();
    reinitialiserDemoAgent();
    definirJetonAppareil('dev_demo_test');
    useDialogues.setState({ courant: null, ouvert: false });
    envois = [];
    coupure = false;
  });

  it('la façade seule : ni adresse ni horaires, même si l’éditeur a été ouvert et refermé', async () => {
    mockId = APPROXIMATIVE;
    await rendre(<MettreAJour />);
    await screen.findByTestId('champ-adresse');
    expect(boutonEnvoyer()).toBeDisabled();

    await fireEvent.press(screen.getByTestId('bouton-prendre-facade'));
    await fireEvent.press(screen.getByTestId('ligne-horaires'));
    await fireEvent.press(screen.getByTestId('bouton-valider-horaires'));
    await waitFor(() => expect(boutonEnvoyer()).toBeEnabled(), { timeout: 5000 });
    await fireEvent.press(boutonEnvoyer());

    await waitFor(() => expect(mockRouteur.replace).toHaveBeenCalled());
    expect(mockRouteur.replace).toHaveBeenCalledWith({ pathname: '/proposition/envoyee', params: { nom: 'Pharmacie de la Paix', type: 'mise_a_jour' } });
    expect(Object.keys(envois[0]!).sort()).toEqual(
      ['gps_latitude', 'gps_longitude', 'identifiant', 'latitude', 'longitude', 'pharmacie', 'precision_m', 'releve_le'].sort(),
    );
    expect(envois[0]).toMatchObject({ pharmacie: APPROXIMATIVE, latitude: 5.36, gps_latitude: 5.36, precision_m: 8 });
  });

  it('envoie l’adresse et les horaires corrigés', async () => {
    await photographier(APPROXIMATIVE);
    await fireEvent.changeText(screen.getByTestId('champ-adresse'), ' Face au nouveau marché ');
    await fireEvent.press(screen.getByTestId('ligne-horaires'));
    await fireEvent.changeText(screen.getByLabelText('Fermeture le lun.'), '18:30');
    await fireEvent.press(screen.getByTestId('bouton-valider-horaires'));
    await fireEvent.press(boutonEnvoyer());

    await waitFor(() => expect(envois).toHaveLength(1));
    expect(envois[0]!.adresse).toBe('Face au nouveau marché');
    expect(envois[0]!.horaires).toContainEqual(expect.objectContaining({ jour: 1, fermeture: '18:30' }));
  });

  it('photo trop loin (422) : le message de l’API sous la photo, effacé quand on la reprend', async () => {
    await photographier(CONFIRMEE);
    await fireEvent.press(boutonEnvoyer());
    expect(await screen.findByTestId('erreur-photo')).toHaveTextContent(/prise à \d+ m de cette pharmacie\. Reprenez-la devant la façade/);
    expect(mockRouteur.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('bouton-prendre-facade'));
    expect(screen.queryByTestId('erreur-photo')).toBeNull();
  });

  it('déjà en vérification (409) : le dit et mène à « Mes propositions »', async () => {
    await photographier(APPROXIMATIVE);
    await fireEvent.press(boutonEnvoyer());
    await waitFor(() => expect(mockRouteur.replace).toHaveBeenCalledTimes(1));

    // Nouvelle photo de la même fiche, sur l'écran resté monté dans le test.
    await fireEvent.press(screen.getByTestId('bouton-prendre-facade'));
    await waitFor(() => expect(boutonEnvoyer()).toBeEnabled(), { timeout: 5000 });
    await fireEvent.press(boutonEnvoyer());
    await waitFor(() => expect(useDialogues.getState().courant?.titre).toBe('Déjà en vérification'));
    const dialogue = useDialogues.getState().courant!;
    expect(dialogue.message).toBe('Votre mise à jour de cette fiche est déjà en vérification.');
    dialogue.boutons.find((b) => b.text === 'Voir mes propositions')!.onPress!();
    expect(mockRouteur.push).toHaveBeenCalledWith('/propositions');
  });

  it('réseau coupé : le dit, garde la photo, et le nouvel envoi porte le même identifiant', async () => {
    await photographier(APPROXIMATIVE);
    coupure = true;
    await fireEvent.press(boutonEnvoyer());
    expect(await screen.findByText('Pas de connexion internet. Gardez cet écran ouvert et réessayez.')).toBeTruthy();

    coupure = false;
    await fireEvent.press(boutonEnvoyer());
    await waitFor(() => expect(mockRouteur.replace).toHaveBeenCalled());
    expect(envois[1]).toEqual(envois[0]);
  });
});
